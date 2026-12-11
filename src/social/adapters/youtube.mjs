import dns from 'node:dns';
import fs from 'node:fs';
import { openAsBlob } from 'node:fs';
import path from 'node:path';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch { /* ignore */ }

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_UPLOAD_API = 'https://www.googleapis.com/upload/youtube/v3';
const YOUTUBE_DATA_API = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_ANALYTICS_API = 'https://youtubeanalytics.googleapis.com/v2/reports';

export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly'
];

export function getYouTubeConfig(overrides = {}, env = process.env) {
  const clientId = String(overrides.clientId ?? env.YOUTUBE_CLIENT_ID ?? '').trim();
  const clientSecret = String(overrides.clientSecret ?? env.YOUTUBE_CLIENT_SECRET ?? '').trim();
  const refreshToken = String(overrides.refreshToken ?? env.YOUTUBE_REFRESH_TOKEN ?? '').trim();
  const accessToken = String(overrides.accessToken ?? env.YOUTUBE_ACCESS_TOKEN ?? '').trim();
  const channelId = String(overrides.channelId ?? env.YOUTUBE_CHANNEL_ID ?? '').trim();

  return {
    clientId,
    clientSecret,
    refreshToken,
    accessToken,
    channelId,
    configured: Boolean(accessToken || (clientId && clientSecret && refreshToken))
  };
}

export async function getYouTubeAccessToken(overrides = {}, { fetchImpl = fetch, env = process.env } = {}) {
  const cfg = getYouTubeConfig(overrides, env);
  if (cfg.accessToken) return cfg.accessToken;
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    throw new Error('Thiếu cấu hình YouTube OAuth trong .env (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN). Chạy `node src/cli.mjs social-auth youtube` để cấp quyền.');
  }

  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: cfg.refreshToken,
    grant_type: 'refresh_token'
  });

  const res = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    const msg = data?.error_description || data?.error || `HTTP ${res.status}`;
    throw new Error(`Làm mới YouTube access token thất bại: ${msg}`);
  }
  return data.access_token;
}

async function waitForYouTubeProcessing(videoId, accessToken, {
  fetchImpl = fetch,
  maxWaitMs = 90000,
  pollIntervalMs = 3000
} = {}) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() <= deadline) {
    const url = `${YOUTUBE_DATA_API}/videos?part=processingDetails,status&id=${encodeURIComponent(videoId)}`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const data = await res.json().catch(() => null);
    const item = data?.items?.[0];
    const status = item?.processingDetails?.processingStatus;
    if (status === 'succeeded') {
      return { ready: true, processingStatus: status };
    }
    if (status === 'failed' || status === 'terminated') {
      return { ready: false, processingStatus: status };
    }
    if (Date.now() + pollIntervalMs > deadline) break;
    await new Promise(r => setTimeout(r, pollIntervalMs));
  }
  return { ready: false, processingStatus: 'timeout' };
}

export async function setYouTubeThumbnail(videoId, thumbnailPath, accessToken, { fetchImpl = fetch } = {}) {
  if (!thumbnailPath || !fs.existsSync(thumbnailPath)) {
    return { uploaded: false, reason: 'missing-thumbnail-file' };
  }
  const ext = path.extname(thumbnailPath).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  const bytes = fs.readFileSync(thumbnailPath);

  const url = `${YOUTUBE_UPLOAD_API}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': mime,
      'Content-Length': String(bytes.length)
    },
    body: bytes
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    return { uploaded: false, reason: msg };
  }
  return { uploaded: true, items: data?.items || [] };
}

/**
 * Tải video lên YouTube qua Resumable Upload API.
 * Mặc định privacyStatus="private" (chế độ an toàn chờ duyệt) trừ khi truyền mode="public" hoặc scheduleAt.
 */
export async function publishYouTubeVideo(payload, options = {}, { fetchImpl = fetch, env = process.env } = {}) {
  const { videoPath, thumbnailPath, title, description, tags = [], categoryId = '27', defaultLanguage = 'vi' } = payload;
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`Không tìm thấy file video YouTube: ${videoPath}`);
  }

  const mode = String(options.mode || 'draft').toLowerCase();
  const scheduleAt = options.scheduleAt ? new Date(options.scheduleAt).toISOString() : null;
  let privacyStatus = 'private';
  if (mode === 'unlisted') privacyStatus = 'unlisted';
  else if (mode === 'public') privacyStatus = 'public';
  else if (mode === 'schedule' && scheduleAt) privacyStatus = 'private'; // YouTube yêu cầu private + publishAt

  if (options.dryRun) {
    return {
      status: 'dry-run',
      platform: 'youtube',
      privacyStatus,
      publishAt: scheduleAt,
      title,
      tagsCount: tags.length,
      videoBytes: fs.statSync(videoPath).size,
      willSetThumbnail: Boolean(thumbnailPath && fs.existsSync(thumbnailPath))
    };
  }

  const accessToken = await getYouTubeAccessToken(options, { fetchImpl, env });
  const stat = fs.statSync(videoPath);

  const metadata = {
    snippet: {
      title,
      description,
      tags,
      categoryId,
      defaultLanguage,
      defaultAudioLanguage: defaultLanguage
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
      ...(scheduleAt ? { publishAt: scheduleAt } : {})
    }
  };

  // Bước 1: Khởi tạo phiên Resumable Upload
  const initRes = await fetchImpl(`${YOUTUBE_UPLOAD_API}/videos?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(stat.size),
      'X-Upload-Content-Type': 'video/mp4'
    },
    body: JSON.stringify(metadata)
  });

  if (!initRes.ok) {
    const errData = await initRes.json().catch(() => null);
    throw new Error(`Khởi tạo YouTube upload thất bại: ${errData?.error?.message || `HTTP ${initRes.status}`}`);
  }

  const uploadUrl = initRes.headers?.get?.('location') || initRes.headers?.location;
  if (!uploadUrl) {
    throw new Error('YouTube API không trả về Location header cho phiên resumable upload.');
  }

  // Bước 2: Upload binary MP4
  const blob = await openAsBlob(videoPath, { type: 'video/mp4' });
  const uploadRes = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'video/mp4',
      'Content-Length': String(stat.size)
    },
    body: blob
  });
  const uploaded = await uploadRes.json().catch(() => null);
  if (!uploadRes.ok || !uploaded?.id) {
    throw new Error(`Upload binary YouTube thất bại: ${uploaded?.error?.message || `HTTP ${uploadRes.status}`}`);
  }

  const videoId = uploaded.id;

  // Bước 3: BẮT BUỘC chờ YouTube xử lý xong (processingStatus === "succeeded") rồi mới gọi thumbnails.set
  // (Tránh lỗi YouTube âm thầm bỏ qua thumbnail tùy chỉnh của Shorts/vertical video)
  let thumbnailResult = { uploaded: false, reason: 'skipped' };
  if (thumbnailPath && fs.existsSync(thumbnailPath) && options.setThumbnail !== false) {
    const proc = await waitForYouTubeProcessing(videoId, accessToken, {
      fetchImpl,
      maxWaitMs: options.processingWaitMs ?? 90000,
      pollIntervalMs: options.pollIntervalMs ?? 3000
    });
    if (proc.ready) {
      thumbnailResult = await setYouTubeThumbnail(videoId, thumbnailPath, accessToken, { fetchImpl });
    } else {
      thumbnailResult = {
        uploaded: false,
        reason: `Chưa hoàn tất xử lý video (${proc.processingStatus}); có thể gọi setThumbnail lại sau 1 phút.`
      };
    }
  }

  return {
    status: 'ok',
    platform: 'youtube',
    postId: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    studioUrl: `https://studio.youtube.com/video/${videoId}/edit`,
    privacyStatus,
    publishAt: scheduleAt,
    publishedAt: uploaded?.snippet?.publishedAt || new Date().toISOString(),
    thumbnailResult
  };
}

/**
 * Kéo số liệu YouTube Data API v3 + YouTube Analytics API + bình luận mới nhất cho 1 videoId.
 */
export async function fetchYouTubeMetrics(videoId, options = {}, { fetchImpl = fetch, env = process.env } = {}) {
  if (!videoId) throw new Error('Thiếu videoId YouTube');
  const accessToken = await getYouTubeAccessToken(options, { fetchImpl, env });
  const headers = { Authorization: `Bearer ${accessToken}` };

  // 1. Data API v3: thống kê tức thời & metadata
  const vidRes = await fetchImpl(
    `${YOUTUBE_DATA_API}/videos?part=snippet,statistics,contentDetails&id=${encodeURIComponent(videoId)}`,
    { headers }
  );
  const vidData = await vidRes.json().catch(() => null);
  if (!vidRes.ok) {
    throw new Error(`YouTube videos.list thất bại: ${vidData?.error?.message || `HTTP ${vidRes.status}`}`);
  }
  const item = vidData?.items?.[0];
  if (!item) {
    throw new Error(`Không tìm thấy video YouTube ID=${videoId}`);
  }

  const stats = item.statistics || {};
  const publishedAt = item.snippet?.publishedAt || null;
  const startDate = publishedAt ? publishedAt.slice(0, 10) : '2025-01-01';
  const endDate = new Date().toISOString().slice(0, 10);

  // 2. YouTube Analytics API: watch time, avgViewDuration, avgViewPercentage, shares, subscribersGained
  let analyticsMetrics = {};
  let trafficSources = undefined;
  try {
    const qs = new URLSearchParams({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained',
      filters: `video==${videoId}`
    });
    const anRes = await fetchImpl(`${YOUTUBE_ANALYTICS_API}?${qs.toString()}`, { headers });
    const anData = await anRes.json().catch(() => null);
    if (anRes.ok && Array.isArray(anData?.rows) && anData.rows.length > 0) {
      const colNames = (anData.columnHeaders || []).map(c => c.name);
      const row = anData.rows[0];
      colNames.forEach((name, idx) => {
        analyticsMetrics[name] = row[idx];
      });
    }

    // Phân bổ nguồn traffic (Shorts feed / Browse / Search / External)
    const srcQs = new URLSearchParams({
      ids: 'channel==MINE',
      startDate,
      endDate,
      dimensions: 'insightTrafficSourceType',
      metrics: 'views,estimatedMinutesWatched',
      filters: `video==${videoId}`,
      sort: '-views'
    });
    const srcRes = await fetchImpl(`${YOUTUBE_ANALYTICS_API}?${srcQs.toString()}`, { headers });
    const srcData = await srcRes.json().catch(() => null);
    if (srcRes.ok && Array.isArray(srcData?.rows)) {
      trafficSources = srcData.rows.map(r => ({
        source: r[0],
        views: Number(r[1] || 0),
        minutesWatched: Number(r[2] || 0)
      }));
    }
  } catch { /* fallback to Data API stats */ }

  // 3. Bình luận mới nhất để AI đọc nhu cầu & phản biện của khán giả
  const topComments = [];
  try {
    const cRes = await fetchImpl(
      `${YOUTUBE_DATA_API}/commentThreads?part=snippet&videoId=${encodeURIComponent(videoId)}&maxResults=20&order=relevance`,
      { headers }
    );
    const cData = await cRes.json().catch(() => null);
    if (cRes.ok && Array.isArray(cData?.items)) {
      for (const thread of cData.items) {
        const s = thread?.snippet?.topLevelComment?.snippet;
        if (!s) continue;
        topComments.push({
          id: thread.id,
          author: s.authorDisplayName || '',
          text: String(s.textOriginal || s.textDisplay || '').trim(),
          likes: Number(s.likeCount || 0),
          publishedAt: s.publishedAt || null
        });
      }
    }
  } catch { /* comments may be disabled */ }

  return {
    platform: 'youtube',
    source: Object.keys(analyticsMetrics).length > 0 ? 'youtube-analytics-api' : 'youtube-data-api',
    publishedAt,
    metrics: {
      views: Math.max(Number(stats.viewCount || 0), Number(analyticsMetrics.views || 0)),
      likes: Math.max(Number(stats.likeCount || 0), Number(analyticsMetrics.likes || 0)),
      comments: Math.max(Number(stats.commentCount || 0), Number(analyticsMetrics.comments || 0)),
      shares: analyticsMetrics.shares !== undefined ? Number(analyticsMetrics.shares) : 0,
      watchTimeSec: analyticsMetrics.estimatedMinutesWatched !== undefined
        ? Number((Number(analyticsMetrics.estimatedMinutesWatched) * 60).toFixed(1))
        : null,
      avgViewDurationSec: analyticsMetrics.averageViewDuration !== undefined
        ? Number(analyticsMetrics.averageViewDuration)
        : null,
      avgViewPct: analyticsMetrics.averageViewPercentage !== undefined
        ? Number(analyticsMetrics.averageViewPercentage)
        : null,
      subscribersGained: analyticsMetrics.subscribersGained !== undefined
        ? Number(analyticsMetrics.subscribersGained)
        : null
    },
    trafficSources,
    topComments
  };
}
