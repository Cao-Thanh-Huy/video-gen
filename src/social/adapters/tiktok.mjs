import dns from 'node:dns';
import fs from 'node:fs';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch { /* ignore */ }

const TIKTOK_API_BASE = 'https://open.tiktokapis.com/v2';

export const TIKTOK_SCOPES = ['user.info.basic', 'video.list', 'video.upload'];

export function getTikTokConfig(overrides = {}, env = process.env) {
  const clientKey = String(overrides.clientKey ?? env.TIKTOK_CLIENT_KEY ?? '').trim();
  const clientSecret = String(overrides.clientSecret ?? env.TIKTOK_CLIENT_SECRET ?? '').trim();
  const refreshToken = String(overrides.refreshToken ?? env.TIKTOK_REFRESH_TOKEN ?? '').trim();
  const accessToken = String(overrides.accessToken ?? env.TIKTOK_ACCESS_TOKEN ?? '').trim();

  return {
    clientKey,
    clientSecret,
    refreshToken,
    accessToken,
    configured: Boolean(accessToken || (clientKey && clientSecret && refreshToken))
  };
}

export async function getTikTokAccessToken(overrides = {}, { fetchImpl = fetch, env = process.env } = {}) {
  const cfg = getTikTokConfig(overrides, env);
  if (cfg.accessToken) return cfg.accessToken;
  if (!cfg.clientKey || !cfg.clientSecret || !cfg.refreshToken) {
    throw new Error('Thiếu cấu hình TikTok trong .env (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REFRESH_TOKEN). Chạy `node src/cli.mjs social-auth tiktok` hoặc dùng Metricool MCP.');
  }

  const body = new URLSearchParams({
    client_key: cfg.clientKey,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: cfg.refreshToken
  });

  const res = await fetchImpl(`${TIKTOK_API_BASE}/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new Error(`Làm mới TikTok token thất bại: ${data?.error_description || data?.error || `HTTP ${res.status}`}`);
  }
  return data.access_token;
}

/**
 * Đẩy video trực tiếp vào Hộp thư nháp trên app TikTok qua Inbox Upload API (video.upload).
 * Không yêu cầu TikTok Content Audit, tránh khóa SELF_ONLY và giảm rủi ro shadowban trên kênh mới.
 */
export async function publishTikTokInboxDraft(payload, options = {}, { fetchImpl = fetch, env = process.env } = {}) {
  const { videoPath, caption } = payload;
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`Không tìm thấy file video TikTok: ${videoPath}`);
  }

  const stat = fs.statSync(videoPath);
  if (options.dryRun) {
    return {
      status: 'dry-run',
      platform: 'tiktok',
      delivery: 'inbox-draft',
      captionLength: caption.length,
      videoBytes: stat.size
    };
  }

  const accessToken = await getTikTokAccessToken(options, { fetchImpl, env });

  // Bước 1: Khởi tạo phiên Inbox Upload
  const initRes = await fetchImpl(`${TIKTOK_API_BASE}/post/publish/inbox/video/init/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8'
    },
    body: JSON.stringify({
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: stat.size,
        chunk_size: stat.size,
        total_chunk_count: 1
      }
    })
  });
  const initData = await initRes.json().catch(() => null);
  const uploadUrl = initData?.data?.upload_url;
  const publishId = initData?.data?.publish_id;
  if (!initRes.ok || !uploadUrl || !publishId) {
    const errMsg = initData?.error?.message || initData?.error?.code || `HTTP ${initRes.status}`;
    throw new Error(`TikTok Inbox init thất bại: ${errMsg}`);
  }

  // Bước 2: PUT binary MP4 lên upload_url
  const bytes = fs.readFileSync(videoPath);
  const putRes = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(bytes.length),
      'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}`
    },
    body: bytes
  });
  if (!putRes.ok) {
    throw new Error(`TikTok PUT binary thất bại: HTTP ${putRes.status}`);
  }

  return {
    status: 'ok',
    platform: 'tiktok',
    delivery: 'inbox-draft',
    postId: String(publishId),
    publishedAt: new Date().toISOString(),
    note: 'Video đã gửi vào Hộp thư (Inbox) trên app TikTok. Mở app dán caption chuẩn và bấm Đăng 1 chạm.'
  };
}

/**
 * Kéo chỉ số cơ bản của 1 video TikTok qua Display API (video.list / video.query).
 */
export async function fetchTikTokMetrics(videoId, options = {}, { fetchImpl = fetch, env = process.env } = {}) {
  if (!videoId) throw new Error('Thiếu videoId TikTok');
  const accessToken = await getTikTokAccessToken(options, { fetchImpl, env });

  const fields = 'id,title,create_time,share_url,duration,view_count,like_count,comment_count,share_count';
  const res = await fetchImpl(`${TIKTOK_API_BASE}/video/query/?fields=${encodeURIComponent(fields)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      filters: { video_ids: [String(videoId)] }
    })
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || (data?.error?.code && data.error.code !== 'ok')) {
    throw new Error(`TikTok video.query thất bại: ${data?.error?.message || `HTTP ${res.status}`}`);
  }

  const v = data?.data?.videos?.[0];
  if (!v) {
    throw new Error(`Không tìm thấy video TikTok ID=${videoId}`);
  }

  return {
    platform: 'tiktok',
    source: 'tiktok-display-api',
    publishedAt: v.create_time ? new Date(Number(v.create_time) * 1000).toISOString() : null,
    url: v.share_url || null,
    metrics: {
      views: Number(v.view_count || 0),
      likes: Number(v.like_count || 0),
      comments: Number(v.comment_count || 0),
      shares: Number(v.share_count || 0)
    },
    topComments: []
  };
}
