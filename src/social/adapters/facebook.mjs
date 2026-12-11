import dns from 'node:dns';
import fs from 'node:fs';
import { openAsBlob } from 'node:fs';
import path from 'node:path';
import { ensureReels9x16Video } from '../media-prep.mjs';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch { /* ignore */ }

const DEFAULT_GRAPH_VERSION = 'v21.0';

export function getFacebookConfig(overrides = {}, env = process.env) {
  const pageId = String(overrides.pageId ?? env.META_PAGE_ID ?? '').trim();
  const accessToken = String(overrides.accessToken ?? env.META_PAGE_ACCESS_TOKEN ?? '').trim();
  const graphVersion = String(overrides.graphVersion ?? env.META_GRAPH_VERSION ?? DEFAULT_GRAPH_VERSION).trim();

  return {
    pageId,
    accessToken,
    graphVersion,
    graphBase: `https://graph.facebook.com/${graphVersion}`,
    graphVideoBase: `https://graph-video.facebook.com/${graphVersion}`,
    configured: Boolean(pageId && accessToken)
  };
}

function assertFacebookConfigured(cfg) {
  if (!cfg.pageId || !cfg.accessToken) {
    throw new Error('Thiếu cấu hình Facebook Page trong .env (META_PAGE_ID, META_PAGE_ACCESS_TOKEN). Tạo System User Token trong Meta Business Suite hoặc chạy `node src/cli.mjs social-auth facebook`.');
  }
}

export async function postFacebookFirstComment(objectId, message, cfg, { fetchImpl = fetch } = {}) {
  if (!objectId || !String(message || '').trim()) {
    return { posted: false, reason: 'empty-comment' };
  }
  const url = `${cfg.graphBase}/${encodeURIComponent(objectId)}/comments`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: String(message).trim(),
      access_token: cfg.accessToken
    })
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id) {
    return {
      posted: false,
      reason: data?.error?.message || `HTTP ${res.status}`
    };
  }
  return { posted: true, commentId: data.id };
}

/**
 * Đăng video lên Facebook Page:
 * - target="feed" (mặc định): giữ nguyên 4:5 (1080x1350) qua /{PAGE_ID}/videos.
 * - target="reels": tự pad nền Midnight Capital sang 9:16 rồi đẩy qua /{PAGE_ID}/video_reels (3 bước).
 * Tự động gắn bình luận đầu tiên chứa chi tiết lệnh + link kênh Telegram để tránh bóp reach caption.
 */
export async function publishFacebookVideo(payload, options = {}, {
  fetchImpl = fetch,
  env = process.env,
  reelsPrepImpl = ensureReels9x16Video
} = {}) {
  const cfg = getFacebookConfig(options, env);
  const target = String(options.target || payload.defaultTarget || 'feed').toLowerCase();
  const mode = String(options.mode || 'draft').toLowerCase();
  const scheduleEpoch = options.scheduleAt ? Math.floor(Date.parse(options.scheduleAt) / 1000) : null;

  if (!payload.videoPath || !fs.existsSync(payload.videoPath)) {
    throw new Error(`Không tìm thấy file video Facebook: ${payload.videoPath}`);
  }

  if (options.dryRun) {
    return {
      status: 'dry-run',
      platform: 'facebook',
      target,
      mode,
      scheduledPublishTime: scheduleEpoch,
      captionLength: payload.caption.length,
      hasFirstComment: Boolean(payload.firstComment),
      videoBytes: fs.statSync(payload.videoPath).size
    };
  }

  assertFacebookConfigured(cfg);

  let videoId;
  let postId;
  let publishedAt = new Date().toISOString();

  if (target === 'reels') {
    const prepped = reelsPrepImpl(payload.videoPath);
    const stat = fs.statSync(prepped.path);

    // Bước 1: start session
    const startRes = await fetchImpl(`${cfg.graphBase}/${encodeURIComponent(cfg.pageId)}/video_reels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'start',
        access_token: cfg.accessToken
      })
    });
    const startData = await startRes.json().catch(() => null);
    if (!startRes.ok || !startData?.video_id || !startData?.upload_url) {
      throw new Error(`Facebook Reels start thất bại: ${startData?.error?.message || `HTTP ${startRes.status}`}`);
    }
    videoId = String(startData.video_id);

    // Bước 2: binary upload
    const blob = await openAsBlob(prepped.path, { type: 'application/octet-stream' });
    const upRes = await fetchImpl(startData.upload_url, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${cfg.accessToken}`,
        offset: '0',
        file_size: String(stat.size)
      },
      body: blob
    });
    const upData = await upRes.json().catch(() => null);
    if (!upRes.ok || upData?.success === false) {
      throw new Error(`Facebook Reels binary upload thất bại: ${upData?.error?.message || `HTTP ${upRes.status}`}`);
    }

    // Bước 3: finish
    const videoState = mode === 'public'
      ? 'PUBLISHED'
      : (mode === 'schedule' && scheduleEpoch ? 'SCHEDULED' : 'DRAFT');
    const finishBody = {
      upload_phase: 'finish',
      video_id: videoId,
      video_state: videoState,
      description: payload.caption,
      access_token: cfg.accessToken,
      ...(videoState === 'SCHEDULED' ? { scheduled_publish_time: scheduleEpoch } : {})
    };
    const finRes = await fetchImpl(`${cfg.graphBase}/${encodeURIComponent(cfg.pageId)}/video_reels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(finishBody)
    });
    const finData = await finRes.json().catch(() => null);
    if (!finRes.ok || finData?.success === false) {
      throw new Error(`Facebook Reels finish thất bại: ${finData?.error?.message || `HTTP ${finRes.status}`}`);
    }
    postId = String(finData?.post_id || videoId);
  } else {
    // Facebook Feed Video 4:5 qua graph-video /{PAGE_ID}/videos
    const blob = await openAsBlob(payload.videoPath, { type: 'video/mp4' });
    const form = new FormData();
    form.append('access_token', cfg.accessToken);
    form.append('title', payload.title);
    form.append('description', payload.caption);
    if (mode === 'public') {
      form.append('published', 'true');
    } else if (mode === 'schedule' && scheduleEpoch) {
      form.append('published', 'false');
      form.append('scheduled_publish_time', String(scheduleEpoch));
    } else {
      form.append('published', 'false');
      form.append('unpublished_content_type', 'DRAFT');
    }
    form.append('source', blob, path.basename(payload.videoPath));

    const res = await fetchImpl(`${cfg.graphVideoBase}/${encodeURIComponent(cfg.pageId)}/videos`, {
      method: 'POST',
      body: form
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.id) {
      throw new Error(`Facebook Feed video upload thất bại: ${data?.error?.message || `HTTP ${res.status}`}`);
    }
    videoId = String(data.id);
    postId = String(data.post_id || data.id);
  }

  // Đăng bình luận đầu tiên khi bài ở trạng thái public (draft không nhận comment trước khi xuất bản)
  let firstCommentResult = { posted: false, reason: 'deferred-until-published' };
  if (mode === 'public' && payload.firstComment && options.postFirstComment !== false) {
    firstCommentResult = await postFacebookFirstComment(postId, payload.firstComment, cfg, { fetchImpl });
  }

  return {
    status: 'ok',
    platform: 'facebook',
    target,
    mode,
    postId: videoId,
    feedPostId: postId,
    url: `https://www.facebook.com/${cfg.pageId}/videos/${videoId}`,
    publishedAt: mode === 'schedule' && options.scheduleAt ? new Date(options.scheduleAt).toISOString() : publishedAt,
    firstCommentId: firstCommentResult.commentId || null,
    firstCommentResult
  };
}

/**
 * Kéo Insights + bình luận mới nhất của 1 video Facebook Page qua Meta Graph API.
 */
export async function fetchFacebookMetrics(videoId, options = {}, { fetchImpl = fetch, env = process.env } = {}) {
  const cfg = getFacebookConfig(options, env);
  assertFacebookConfigured(cfg);
  if (!videoId) throw new Error('Thiếu videoId Facebook');

  const tokenQ = `access_token=${encodeURIComponent(cfg.accessToken)}`;

  // 1. Thông tin cơ bản + lượt thích / bình luận / lượt xem
  const metaRes = await fetchImpl(
    `${cfg.graphBase}/${encodeURIComponent(videoId)}?fields=id,created_time,permalink_url,length,views,likes.summary(true),comments.summary(true)&${tokenQ}`
  );
  const meta = await metaRes.json().catch(() => null);
  if (!metaRes.ok || meta?.error) {
    throw new Error(`Facebook video metadata thất bại: ${meta?.error?.message || `HTTP ${metaRes.status}`}`);
  }

  // 2. Video Insights chuyên sâu
  const insightMap = {};
  try {
    const metricsList = [
      'total_video_views',
      'total_video_views_unique',
      'total_video_avg_time_watched',
      'total_video_complete_views_30s',
      'total_video_impressions',
      'post_video_view_time'
    ].join(',');
    const insRes = await fetchImpl(
      `${cfg.graphBase}/${encodeURIComponent(videoId)}/video_insights?metric=${metricsList}&${tokenQ}`
    );
    const insData = await insRes.json().catch(() => null);
    if (insRes.ok && Array.isArray(insData?.data)) {
      for (const item of insData.data) {
        const val = item?.values?.[0]?.value;
        if (typeof val === 'number') {
          insightMap[item.name] = val;
        }
      }
    }
  } catch { /* insights may take a few hours for brand-new videos */ }

  // 3. Bình luận gần nhất
  const topComments = [];
  try {
    const cRes = await fetchImpl(
      `${cfg.graphBase}/${encodeURIComponent(videoId)}/comments?fields=id,message,created_time,like_count,from&limit=20&${tokenQ}`
    );
    const cData = await cRes.json().catch(() => null);
    if (cRes.ok && Array.isArray(cData?.data)) {
      for (const c of cData.data) {
        if (!c?.message) continue;
        topComments.push({
          id: c.id,
          author: c.from?.name || 'Khán giả',
          text: String(c.message).trim(),
          likes: Number(c.like_count || 0),
          publishedAt: c.created_time || null
        });
      }
    }
  } catch { /* ignore */ }

  const views = Math.max(Number(meta.views || 0), Number(insightMap.total_video_views || 0));
  const avgMs = insightMap.total_video_avg_time_watched;
  const avgViewDurationSec = Number.isFinite(avgMs) ? Number((avgMs / 1000).toFixed(2)) : null;
  const videoLengthSec = Number(meta.length || 0);
  const avgViewPct = avgViewDurationSec !== null && videoLengthSec > 0
    ? Number(Math.min(100, (avgViewDurationSec / videoLengthSec) * 100).toFixed(1))
    : null;

  return {
    platform: 'facebook',
    source: Object.keys(insightMap).length > 0 ? 'meta-graph-insights' : 'meta-graph-basic',
    publishedAt: meta.created_time || null,
    url: meta.permalink_url ? `https://www.facebook.com${meta.permalink_url}` : null,
    metrics: {
      views,
      uniqueViewers: insightMap.total_video_views_unique ?? null,
      likes: Number(meta.likes?.summary?.total_count || 0),
      comments: Number(meta.comments?.summary?.total_count || 0),
      shares: 0,
      impressions: insightMap.total_video_impressions ?? null,
      watchTimeSec: Number.isFinite(insightMap.post_video_view_time)
        ? Number((insightMap.post_video_view_time / 1000).toFixed(1))
        : null,
      avgViewDurationSec,
      avgViewPct,
      completeViews30s: insightMap.total_video_complete_views_30s ?? null
    },
    topComments
  };
}
