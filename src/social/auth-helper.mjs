import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { STUDIO_ROOT } from '../core/config.mjs';
import { YOUTUBE_SCOPES } from './adapters/youtube.mjs';
import { TIKTOK_SCOPES } from './adapters/tiktok.mjs';

const DEFAULT_CALLBACK_PORT = 43821;
const DEFAULT_CALLBACK_PATH = '/oauth/callback';

/**
 * Cập nhật an toàn 1 hoặc nhiều biến trong file .env (giữ nguyên các biến cũ, không làm mất cấu hình Telegram).
 */
export function upsertEnvVars(updates, envFilePath = path.join(STUDIO_ROOT, '.env')) {
  const existing = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, 'utf8') : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  const handled = new Set();

  const nextLines = lines.map(line => {
    const m = line.match(/^([A-Z0-9_]+)=/);
    if (m && Object.prototype.hasOwnProperty.call(updates, m[1])) {
      handled.add(m[1]);
      return `${m[1]}=${updates[m[1]]}`;
    }
    return line;
  });

  for (const [key, val] of Object.entries(updates)) {
    if (!handled.has(key)) {
      nextLines.push(`${key}=${val}`);
    }
  }

  const cleaned = nextLines.join('\n').replace(/\n+$/, '') + '\n';
  fs.writeFileSync(envFilePath, cleaned, 'utf8');
  return Object.keys(updates);
}

function waitForOAuthCallback({ port = DEFAULT_CALLBACK_PORT, timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${port}`);
      if (reqUrl.pathname !== DEFAULT_CALLBACK_PATH) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const code = reqUrl.searchParams.get('code');
      const state = reqUrl.searchParams.get('state');
      const error = reqUrl.searchParams.get('error');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        error
          ? `<h2>Cấp quyền bị từ chối: ${error}</h2><p>Bạn có thể đóng tab này.</p>`
          : '<h2>Đã nhận mã xác thực thành công!</h2><p>Bạn có thể đóng tab này và quay lại terminal.</p>'
      );

      clearTimeout(timer);
      server.close();
      if (error) reject(new Error(`OAuth lỗi: ${error}`));
      else resolve({ code, state });
    });

    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Hết thời gian chờ đăng nhập OAuth (3 phút).'));
    }, timeoutMs);

    server.listen(port, '127.0.0.1');
  });
}

export async function runYouTubeOAuthFlow({ port = DEFAULT_CALLBACK_PORT, env = process.env } = {}) {
  const clientId = String(env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = String(env.YOUTUBE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return {
      status: 'needs-config',
      platform: 'youtube',
      instructions: [
        '1. Vào Google Cloud Console -> bật YouTube Data API v3 & YouTube Analytics API.',
        '2. Tạo OAuth 2.0 Client ID (Desktop app hoặc Web app với redirect URI http://127.0.0.1:43821/oauth/callback).',
        '3. Đặt OAuth Consent Screen sang "In Production" để refresh token không hết hạn sau 7 ngày.',
        '4. Điền YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET vào file .env rồi chạy lại lệnh này.'
      ]
    };
  }

  const redirectUri = `http://127.0.0.1:${port}${DEFAULT_CALLBACK_PATH}`;
  const state = crypto.randomBytes(12).toString('hex');
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', YOUTUBE_SCOPES.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('state', state);

  console.error('\nMở đường dẫn sau trên trình duyệt để cấp quyền YouTube:');
  console.error(authUrl.toString());
  console.error('\nĐang lắng nghe callback tại ' + redirectUri + ' ...\n');

  const cb = await waitForOAuthCallback({ port });
  if (cb.state !== state) throw new Error('OAuth state không khớp.');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: cb.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    }).toString()
  });
  const tokenData = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !tokenData?.refresh_token) {
    throw new Error(`Đổi mã OAuth YouTube thất bại: ${tokenData?.error_description || tokenData?.error || `HTTP ${tokenRes.status}`}`);
  }

  upsertEnvVars({ YOUTUBE_REFRESH_TOKEN: tokenData.refresh_token });
  return {
    status: 'ok',
    platform: 'youtube',
    savedToEnv: ['YOUTUBE_REFRESH_TOKEN']
  };
}

export async function runTikTokOAuthFlow({ port = DEFAULT_CALLBACK_PORT, env = process.env } = {}) {
  const clientKey = String(env.TIKTOK_CLIENT_KEY || '').trim();
  const clientSecret = String(env.TIKTOK_CLIENT_SECRET || '').trim();
  if (!clientKey || !clientSecret) {
    return {
      status: 'needs-config',
      platform: 'tiktok',
      instructions: [
        'Cách nhanh nhất ($0, không cần tạo TikTok Developer App): Dùng Metricool MCP (https://ai.metricool.com/mcp) đã được tích hợp sẵn.',
        'Hoặc tự cấu hình TikTok Inbox Draft API: tạo app tại developers.tiktok.com, bật Display API + Content Posting API (scope video.upload), điền TIKTOK_CLIENT_KEY & TIKTOK_CLIENT_SECRET vào .env rồi chạy lại.'
      ]
    };
  }

  const redirectUri = `http://127.0.0.1:${port}${DEFAULT_CALLBACK_PATH}`;
  const state = crypto.randomBytes(12).toString('hex');
  const authUrl = new URL('https://www.tiktok.com/v2/auth/authorize/');
  authUrl.searchParams.set('client_key', clientKey);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', TIKTOK_SCOPES.join(','));
  authUrl.searchParams.set('state', state);

  console.error('\nMở đường dẫn sau trên trình duyệt để cấp quyền TikTok:');
  console.error(authUrl.toString());
  console.error('\nĐang lắng nghe callback tại ' + redirectUri + ' ...\n');

  const cb = await waitForOAuthCallback({ port });
  if (cb.state !== state) throw new Error('OAuth state không khớp.');

  const tokenRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code: cb.code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri
    }).toString()
  });
  const tokenData = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !tokenData?.refresh_token) {
    throw new Error(`Đổi mã OAuth TikTok thất bại: ${tokenData?.error_description || tokenData?.error || `HTTP ${tokenRes.status}`}`);
  }

  upsertEnvVars({ TIKTOK_REFRESH_TOKEN: tokenData.refresh_token });
  return {
    status: 'ok',
    platform: 'tiktok',
    savedToEnv: ['TIKTOK_REFRESH_TOKEN']
  };
}

export function getFacebookSetupGuide() {
  return {
    status: 'guide',
    platform: 'facebook',
    instructions: [
      '1. Vào Meta Business Settings -> Users -> System Users -> tạo System User (Admin của Facebook Page).',
      '2. Bấm Generate Token, chọn Meta App của bạn và tick các quyền: pages_show_list, pages_read_engagement, pages_manage_posts, read_insights.',
      '3. Dán META_PAGE_ID và META_PAGE_ACCESS_TOKEN vào file .env (token vĩnh viễn, không hết hạn).',
      '4. Mẹo tránh bóp reach khi Meta App còn ở Development Mode: dùng Metricool MCP Free (đã qua Meta App Review) để đăng bài, và dùng META_PAGE_ACCESS_TOKEN để kéo Insights & Comments chi tiết trực tiếp.'
    ]
  };
}
