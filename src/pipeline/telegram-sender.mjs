import dns from 'node:dns';
import fs from 'node:fs';
import { openAsBlob } from 'node:fs';
import path from 'node:path';
import { probeMedia } from '../core/config.mjs';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch { /* ignore */ }

export const TELEGRAM_MAX_BOT_FILE_BYTES = 50 * 1024 * 1024; // 50 MB Bot API limit
export const DEFAULT_XM_COPY_URL = 'https://social.tp-redirect.com/s/YleLoAjg';
export const DEFAULT_TELEGRAM_CHANNEL_URL = DEFAULT_XM_COPY_URL;
const TELEGRAM_API_BASE = 'https://api.telegram.org';
const CAPTION_MAX_LEN = 1024;

/**
 * Chỉ chấp nhận Chat ID là số nguyên dương (chat riêng 1-1 với bot).
 * Từ chối tuyệt đối ID âm (nhóm/siêu nhóm/kênh), @username kênh, hoặc danh sách nhiều ID.
 */
export function parsePrivateChatId(rawChatId) {
  const s = String(rawChatId ?? '').trim();
  if (!s) {
    throw new Error('Thiếu TELEGRAM_CHAT_ID trong .env');
  }
  if (s.includes(',') || s.includes(' ') || s.startsWith('@') || s.startsWith('-')) {
    throw new Error(
      `Từ chối gửi: TELEGRAM_CHAT_ID ("${s}") không phải chat riêng 1-1 (chỉ chấp nhận 1 ID số nguyên dương, tuyệt đối không gửi nhóm/kênh).`
    );
  }
  if (!/^[1-9]\d{4,18}$/.test(s)) {
    throw new Error(`TELEGRAM_CHAT_ID không hợp lệ: "${s}" (phải là 1 ID số nguyên dương của tài khoản cá nhân).`);
  }
  return s;
}

export function isTelegramAutoSendEnabled(env = process.env) {
  const v = String(env.TELEGRAM_AUTO_SEND ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

export function getTelegramConfig(overrides = {}, env = process.env) {
  const token = String(overrides.token ?? env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const rawChatId = overrides.chatId ?? env.TELEGRAM_CHAT_ID ?? '';
  const mode = String(overrides.mode ?? env.TELEGRAM_MODE ?? 'video').trim().toLowerCase();
  const sendThumb = overrides.sendThumb ?? (String(env.TELEGRAM_SEND_THUMB ?? 'true').toLowerCase() !== 'false');
  const sendSrt = overrides.sendSrt ?? (String(env.TELEGRAM_SEND_SRT ?? 'false').toLowerCase() === 'true');
  const sendContactSheet = overrides.sendContactSheet ?? (String(env.TELEGRAM_SEND_CONTACT_SHEET ?? 'false').toLowerCase() === 'true');
  const sendPost = overrides.sendPost ?? (String(env.TELEGRAM_SEND_POST ?? 'true').toLowerCase() !== 'false');
  const channelUrl = String(overrides.channelUrl ?? env.TELEGRAM_CHANNEL_URL ?? DEFAULT_TELEGRAM_CHANNEL_URL).trim();
  const timeoutMs = Number(overrides.timeoutMs ?? env.TELEGRAM_TIMEOUT_MS ?? 300000);

  if (!token) {
    throw new Error('Thiếu TELEGRAM_BOT_TOKEN trong .env');
  }
  const chatId = parsePrivateChatId(rawChatId);
  if (!['video', 'document', 'both'].includes(mode)) {
    throw new Error(`TELEGRAM_MODE không hợp lệ: "${mode}" (chỉ hỗ trợ: video | document | both)`);
  }

  return {
    token,
    chatId,
    mode,
    sendThumb: Boolean(sendThumb),
    sendSrt: Boolean(sendSrt),
    sendContactSheet: Boolean(sendContactSheet),
    sendPost: Boolean(sendPost),
    channelUrl,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 300000
  };
}

export function maskSecret(token) {
  const s = String(token || '');
  if (s.length <= 10) return '***';
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

async function callTelegramApi(token, method, { params, formDataFactory, formData, fetchImpl = fetch, timeoutMs = 300000, retries = 2 } = {}) {
  const url = `${TELEGRAM_API_BASE}/bot${token}/${method}`;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const bodyForm = formDataFactory ? await formDataFactory() : formData;
      let res;
      if (bodyForm) {
        res = await fetchImpl(url, { method: 'POST', body: bodyForm, signal: controller.signal });
      } else if (params) {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(params),
          signal: controller.signal
        });
      } else {
        res = await fetchImpl(url, { method: 'GET', signal: controller.signal });
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const desc = data?.description || `HTTP ${res.status}`;
        throw new Error(`Telegram API ${method} thất bại: ${desc}`);
      }
      return data.result;
    } catch (err) {
      lastErr = err;
      const isTelegramError = String(err?.message || '').startsWith('Telegram API ');
      if (isTelegramError || attempt >= retries) {
        throw err;
      }
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

/**
 * Khóa an toàn tầng 2: hỏi trực tiếp Telegram API getChat để xác nhận chat_id
 * đúng là chat riêng tư 1-1 ("private"), tuyệt đối không phải group/supergroup/channel.
 */
export async function verifyPrivateChat(token, rawChatId, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const chatId = parsePrivateChatId(rawChatId);
  const [botInfo, chatInfo] = await Promise.all([
    callTelegramApi(token, 'getMe', { fetchImpl, timeoutMs }),
    callTelegramApi(token, 'getChat', { params: { chat_id: chatId }, fetchImpl, timeoutMs })
  ]);

  if (chatInfo?.type !== 'private') {
    throw new Error(
      `KHÓA AN TOÀN: Chat ID ${chatId} có loại "${chatInfo?.type || 'unknown'}" (KHÔNG phải chat riêng "private"). Hủy gửi để tránh gửi nhầm vào nhóm/kênh!`
    );
  }
  if (String(chatInfo.id) !== chatId) {
    throw new Error(`KHÓA AN TOÀN: Chat ID trả về (${chatInfo.id}) không khớp (${chatId}). Hủy gửi!`);
  }

  return {
    bot: {
      id: botInfo.id,
      username: botInfo.username || '',
      firstName: botInfo.first_name || ''
    },
    chat: {
      id: String(chatInfo.id),
      type: chatInfo.type,
      username: chatInfo.username || '',
      firstName: chatInfo.first_name || '',
      lastName: chatInfo.last_name || ''
    }
  };
}

export const MAX_PUBLISH_HASHTAGS = 5;
export const REQUIRED_TRENDING_HASHTAG = '#trending';

export const DEFAULT_CORE_HASHTAGS = [
  '#MT5',
  '#PhanTichKyThuat',
  '#HanhTrinh100Lenh',
  '#TradingKyLuat',
  '#trending'
];

const SYMBOL_HASHTAG_MAP = {
  BTCUSD: '#Bitcoin',
  BTCUSDT: '#Bitcoin',
  ETHUSD: '#ETH',
  ETHUSDT: '#ETH',
  XAUUSD: '#XAUUSD',
  GOLD: '#XAUUSD',
  GOLDMICRO: '#XAUUSD',
  USDJPY: '#USDJPY',
  EURUSD: '#EURUSD',
  GBPUSD: '#GBPUSD',
  US500CASH: '#SP500',
  US500: '#SP500',
  SPX500: '#SP500'
};

const TRAILING_HASHTAG_FOOTER_RE = /(\r?\n)+(?:(?:#[\p{L}\p{N}_]+)(?:[ \t]+#[\p{L}\p{N}_]+)*)\s*$/u;

function normalizeHashtagToken(raw) {
  const cleaned = String(raw || '').trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
  return cleaned ? `#${cleaned}` : '';
}

function dedupeHashtags(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const tag = normalizeHashtagToken(item);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export function resolvePublishHashtags({
  episode,
  mt5Context,
  limit = MAX_PUBLISH_HASHTAGS,
  requireTrending = true
} = {}) {
  const maxCount = Number.isInteger(limit) && limit > 0
    ? Math.min(limit, MAX_PUBLISH_HASHTAGS)
    : MAX_PUBLISH_HASHTAGS;

  let tags = [];
  if (Array.isArray(episode?.hashtags) && episode.hashtags.length > 0) {
    tags = dedupeHashtags(episode.hashtags);
  } else if (typeof episode?.publishDescription === 'string') {
    const footerMatch = episode.publishDescription.match(TRAILING_HASHTAG_FOOTER_RE);
    if (footerMatch) {
      const matched = footerMatch[0].match(/#[\p{L}\p{N}_]+/gu) || [];
      tags = dedupeHashtags(matched);
    }
  }

  if (tags.length === 0) {
    const trades = Array.isArray(mt5Context?.trades) ? mt5Context.trades : [];
    const symbolTags = [];
    for (const t of trades) {
      const sym = String(t?.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!sym) continue;
      symbolTags.push(SYMBOL_HASHTAG_MAP[sym] || `#${sym}`);
    }
    tags = dedupeHashtags([
      '#MT5',
      '#PhanTichKyThuat',
      '#HanhTrinh100Lenh',
      ...symbolTags,
      '#TradingKyLuat',
      '#QuanTriVon'
    ]);
  }

  if (requireTrending) {
    const trendingLower = REQUIRED_TRENDING_HASHTAG.toLowerCase();
    const withoutTrending = tags.filter(t => t.toLowerCase() !== trendingLower);
    const baseSlice = withoutTrending.slice(0, Math.max(0, maxCount - 1));
    return [...baseSlice, REQUIRED_TRENDING_HASHTAG];
  }

  return tags.slice(0, maxCount);
}

export function buildPublishTitle({
  episode,
  mt5Context,
  slug,
  isPreview = false,
  extraCaption = '',
  includeHashtags = true,
  maxHashtags = MAX_PUBLISH_HASHTAGS
} = {}) {
  const baseTitle = String(episode?.publishTitle || episode?.title || slug || 'Hành Trình 100 Lệnh Thực Chiến MT5').trim();
  const stats = mt5Context?.ledgerStats;
  let title = baseTitle;
  if (!episode?.publishTitle && stats?.closedCount && !/100\s*l[eệ]nh/i.test(baseTitle)) {
    const progress = `${String(stats.closedCount).padStart(3, '0')}/${stats.targetTrades || 100}`;
    title = `${baseTitle} | Hành Trình 100 Lệnh MT5 (${progress})`;
  }
  const prefix = isPreview ? '[PREVIEW] ' : '';
  const parts = [`${prefix}${title}`.trim()];
  if (includeHashtags && !isPreview && !title.includes('#')) {
    const topTags = resolvePublishHashtags({ episode, mt5Context, limit: maxHashtags });
    if (topTags.length > 0) {
      parts.push(topTags.join(' '));
    }
  }
  if (extraCaption && String(extraCaption).trim()) {
    parts.push(String(extraCaption).trim());
  }
  const full = parts.join('\n\n').trim();
  return full.length > CAPTION_MAX_LEN ? `${full.slice(0, CAPTION_MAX_LEN - 1)}…` : full;
}

export function buildEpisodeCaption({ slug, title, durationSec, resolution, fileSizeBytes, isPreview = false, extraCaption = '' }) {
  const header = isPreview ? '[PREVIEW] ' : '';
  const cleanTitle = String(title || slug || 'Hành Trình 100 Lệnh Thực Chiến MT5').trim();
  const lines = [
    `${header}${cleanTitle}`,
    extraCaption ? `\n${extraCaption}` : ''
  ].filter(Boolean);
  const joined = lines.join('\n').trim();
  return joined.length > CAPTION_MAX_LEN ? `${joined.slice(0, CAPTION_MAX_LEN - 1)}…` : joined;
}

export function buildPublishDescription({ episode, mt5Context, slug, channelUrl = DEFAULT_TELEGRAM_CHANNEL_URL } = {}) {
  const hashtags = resolvePublishHashtags({ episode, mt5Context, limit: MAX_PUBLISH_HASHTAGS }).join(' ');
  const finalChannelUrl = String(episode?.telegramChannelUrl ?? channelUrl ?? DEFAULT_TELEGRAM_CHANNEL_URL).trim();
  const channelLine = finalChannelUrl
    ? (finalChannelUrl.includes('t.me/')
        ? `Theo dõi nhật ký lệnh thực chiến tại Telegram: ${finalChannelUrl}`
        : `Theo dõi & sao chép giao dịch trực tiếp trên XM Copy Trading: ${finalChannelUrl}`)
    : '';

  if (typeof episode?.publishDescription === 'string' && episode.publishDescription.trim()) {
    let custom = episode.publishDescription.trim();
    // Khóa cứng quy chuẩn <= 5 hashtag có #trending bằng cách thay thế dòng hashtag cuối nếu có
    custom = custom.replace(TRAILING_HASHTAG_FOOTER_RE, '').trimEnd();
    if (channelLine && !custom.includes(finalChannelUrl)) {
      const disclaimerIdx = custom.indexOf('Lưu ý:');
      if (disclaimerIdx > 0) {
        custom = `${custom.slice(0, disclaimerIdx).trimEnd()}\n\n${channelLine}\n\n${custom.slice(disclaimerIdx)}`;
      } else {
        custom = `${custom}\n\n${channelLine}`;
      }
    }
    const out = hashtags ? `${custom}\n\n${hashtags}` : custom;
    return out.slice(0, 4096);
  }

  const stats = mt5Context?.ledgerStats;
  const trades = Array.isArray(mt5Context?.trades) ? mt5Context.trades : [];
  const lines = [];

  if (trades.length > 0) {
    const initCap = stats && typeof stats.currentBalance === 'number' && typeof stats.netProfit === 'number'
      ? Math.round(stats.currentBalance - stats.netProfit)
      : 1000;
    lines.push(`Nhật ký kiểm chứng kỷ luật phân tích kỹ thuật và quản trị vốn qua ${stats?.targetTrades || 100} lệnh đóng thật trên MT5 với tài khoản gốc $${initCap.toLocaleString('en-US')}. Ghi nhận đầy đủ cả lệnh thắng và lệnh thua, giữ nguyên kỷ luật dừng lỗ.`);
    if (typeof episode?.publishSummary === 'string' && episode.publishSummary.trim()) {
      lines.push('');
      lines.push(episode.publishSummary.trim());
    }
    lines.push('');
    for (const t of trades) {
      const signUsd = Number(t.netProfit || 0) >= 0 ? '+' : '-';
      const signR = Number(t.rMultiple || 0) >= 0 ? '+' : '';
      const tfPart = t.waveTimeframe ? ` (${t.waveTimeframe})` : '';
      const rawReason = String(t.exitReason || 'MT5').toUpperCase();
      const reasonLabel = rawReason === 'BOT_EXIT'
        ? (Number(t.netProfit || 0) >= 0 ? 'Chủ động chốt lời' : 'Chủ động thoát sớm')
        : (rawReason === 'SL'
            ? 'Khớp SL'
            : (rawReason === 'TP'
                ? 'Chốt lời TP'
                : (rawReason === 'STOP_OUT'
                    ? 'Chạm trần cắt lỗ tiểu tài khoản'
                    : (rawReason === 'MANUAL' ? 'Chủ động đóng' : rawReason))));
      lines.push(`- Lệnh #${String(t.tradeNo).padStart(3, '0')} | ${t.symbol} ${t.side}${tfPart}: ${signUsd}$${Math.abs(Number(t.netProfit || 0)).toFixed(2)} (${signR}${Number(t.rMultiple || 0).toFixed(2)}R, ${reasonLabel})`);
    }
    if (stats) {
      const signNet = Number(stats.netProfit || 0) >= 0 ? '+' : '-';
      const signTotalR = Number(stats.totalR || 0) >= 0 ? '+' : '';
      const closedStr = String(stats.closedCount || 0).padStart(3, '0');
      const target = stats.targetTrades || 100;
      const pctDone = Math.round(((stats.closedCount || 0) / target) * 100);
      lines.push('');
      lines.push(`Tổng kết mốc ${closedStr}/${target}: ${signNet}$${Math.abs(Number(stats.netProfit || 0)).toFixed(2)} (${signTotalR}${Number(stats.totalR || 0).toFixed(2)}R) | Số dư còn $${Number(stats.currentBalance || 0).toFixed(2)} | MaxDD -${Number(stats.maxDrawdownPct || 0).toFixed(1)}%.`);
      lines.push(`Mới đi ${pctDone}% chặng đường, theo dõi kênh để cập nhật tiếp hành trình tới lệnh #${target}.`);
    }
  } else {
    const hookText = episode?.zones?.[0]?.callout?.text || episode?.title || slug || 'Nhật ký giao dịch thực chiến MT5.';
    lines.push(String(hookText).trim());
    lines.push('');
    lines.push('Theo dõi chuỗi Hành Trình 100 Lệnh thực chiến trên MT5 — Learn From Every Trade.');
  }

  if (channelLine) {
    lines.push('');
    lines.push(channelLine);
  }
  lines.push('');
  lines.push('Lưu ý: Đây là nhật ký kiểm chứng chiến lược giao dịch cá nhân trên MT5, không phải lời khuyên đầu tư tài chính.');
  lines.push('');
  lines.push(hashtags);
  return lines.join('\n').slice(0, 4096);
}

export function buildPublishPostText({ episode, mt5Context, slug, channelUrl = DEFAULT_TELEGRAM_CHANNEL_URL } = {}) {
  return buildPublishDescription({ episode, mt5Context, slug, channelUrl });
}

async function uploadMediaFile(token, method, fieldName, filePath, fields = {}, { fetchImpl = fetch, timeoutMs = 300000 } = {}) {
  const stat = fs.statSync(filePath);
  if (stat.size > TELEGRAM_MAX_BOT_FILE_BYTES) {
    const mb = (stat.size / (1024 * 1024)).toFixed(2);
    throw new Error(
      `File ${path.basename(filePath)} nặng ${mb} MB vượt giới hạn 50 MB của Telegram Bot API.`
    );
  }
  const formDataFactory = async () => {
    const blob = await openAsBlob(filePath);
    const formData = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null && v !== '') {
        formData.append(k, String(v));
      }
    }
    formData.append(fieldName, blob, path.basename(filePath));
    return formData;
  };
  return callTelegramApi(token, method, { formDataFactory, fetchImpl, timeoutMs });
}

export async function sendTelegramTextMessage(text, overrides = {}, { fetchImpl = fetch } = {}) {
  const cfg = getTelegramConfig(overrides);
  const verified = await verifyPrivateChat(cfg.token, cfg.chatId, { fetchImpl, timeoutMs: 20000 });
  const msg = await callTelegramApi(cfg.token, 'sendMessage', {
    params: {
      chat_id: verified.chat.id,
      text: String(text || '').slice(0, 4096)
    },
    fetchImpl,
    timeoutMs: 20000
  });
  return {
    verified,
    messageId: msg.message_id
  };
}

export function buildPinnedCommentCaption({
  episode,
  mt5Context,
  slug,
  channelUrl = DEFAULT_TELEGRAM_CHANNEL_URL
} = {}) {
  const cleanLink = String(episode?.telegramChannelUrl || channelUrl || DEFAULT_TELEGRAM_CHANNEL_URL).trim();
  const trades = Array.isArray(mt5Context?.trades) ? mt5Context.trades : [];
  const stats = mt5Context?.ledgerStats || null;

  const epMatch = String(episode?.publishTitle || episode?.title || slug || '').match(/Tập\s*(\d+)/i)
    || String(slug || '').match(/tap[-_]?0*(\d+)/i);
  const epNo = epMatch ? Number(epMatch[1]) : (episode?.thumbnail?.episodeNo || null);
  const epLabel = epNo ? `Tập ${epNo}` : (episode?.title || slug || 'MT5');

  const parts = [];
  if (trades.length > 0) {
    const netSum = trades.reduce((a, t) => a + Number(t.netProfit || 0), 0);
    const sign = netSum >= 0 ? '+' : '-';
    const absNet = Math.abs(netSum).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const rangeLabel = trades.length === 1
      ? `#${String(trades[0].tradeNo).padStart(3, '0')}`
      : `#${String(trades[0].tradeNo).padStart(3, '0')}-#${String(trades.at(-1).tradeNo).padStart(3, '0')}`;
    parts.push(`${rangeLabel}: ${sign}$${absNet}`);
  }
  if (stats && Number.isFinite(Number(stats.currentBalance))) {
    const balStr = Number(stats.currentBalance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    parts.push(`Số dư: $${balStr}`);
  }
  if (stats && Number.isFinite(Number(stats.closedCount))) {
    parts.push(`${String(stats.closedCount).padStart(3, '0')}/${stats.targetTrades || 100}`);
  }

  const headerLine = parts.length
    ? `Lịch sử lệnh thật MT5 ${epLabel} (${parts.join(' | ')})`
    : `Lịch sử lệnh thật MT5 ${epLabel}`;

  const lines = [
    headerLine,
    '',
    `Theo dõi & sao chép giao dịch trực tiếp trên XM Copy Trading: ${cleanLink}`,
    '',
    'Lưu ý: Đây là nhật ký kiểm chứng chiến lược giao dịch cá nhân trên MT5, không phải lời khuyên đầu tư tài chính.'
  ];
  return lines.join('\n').slice(0, CAPTION_MAX_LEN);
}

export function listHistoryChartFiles(outputDir) {
  if (!outputDir || !fs.existsSync(outputDir)) return [];
  return fs.readdirSync(outputDir)
    .filter(f => /^history-chart-.*\.(png|jpg|jpeg)$/i.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map(f => path.join(outputDir, f));
}

async function uploadMediaGroupPhotos(token, chatId, files, caption, { fetchImpl = fetch, timeoutMs = 300000 } = {}) {
  const formDataFactory = async () => {
    const media = [];
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    for (let i = 0; i < files.length; i++) {
      const fPath = files[i];
      const field = `photo_${i}`;
      const blob = await openAsBlob(fPath);
      fd.append(field, blob, path.basename(fPath));
      media.push({
        type: 'photo',
        media: `attach://${field}`,
        ...(i === 0 && caption ? { caption: String(caption).slice(0, CAPTION_MAX_LEN) } : {})
      });
    }
    fd.append('media', JSON.stringify(media));
    return fd;
  };
  return callTelegramApi(token, 'sendMediaGroup', { formDataFactory, fetchImpl, timeoutMs });
}

/**
 * Gửi thành phẩm video của 1 tập từ projects/<slug>/output/ riêng tư vào chat 1-1 với bot.
 */
export async function sendProjectToTelegram(baseDir, options = {}, { fetchImpl = fetch, probeImpl = probeMedia } = {}) {
  const cfg = getTelegramConfig(options);
  const isPreview = Boolean(options.isPreview);
  const baseName = isPreview ? 'preview' : 'film';
  const outputDir = path.join(baseDir, 'output');
  const hasCustomVideo = Boolean(options.videoPath && String(options.videoPath).trim());
  const mp4Path = hasCustomVideo
    ? path.resolve(String(options.videoPath).trim())
    : path.join(outputDir, `${baseName}.mp4`);

  if (!fs.existsSync(mp4Path)) {
    throw new Error(`Không tìm thấy video để gửi Telegram: ${mp4Path}`);
  }

  // Bước 1: Bắt buộc xác thực chat riêng 1-1 qua Telegram API trước khi upload bất kỳ byte nào
  const verified = await verifyPrivateChat(cfg.token, cfg.chatId, { fetchImpl, timeoutMs: 20000 });

  // Đọc metadata từ episode.json / mt5-context.json / report / ffprobe
  const slug = path.basename(baseDir);
  let title = slug;
  let episodeData = null;
  let mt5Context = null;
  const episodePath = path.join(baseDir, 'episode.json');
  if (fs.existsSync(episodePath)) {
    try {
      episodeData = JSON.parse(fs.readFileSync(episodePath, 'utf8'));
      if (episodeData.title) title = episodeData.title;
    } catch { /* ignore */ }
  }
  const mt5CtxPath = path.join(baseDir, 'mt5-context.json');
  if (fs.existsSync(mt5CtxPath)) {
    try {
      mt5Context = JSON.parse(fs.readFileSync(mt5CtxPath, 'utf8'));
    } catch { /* ignore */ }
  }

  let width;
  let height;
  let durationSec = 0;
  let resolution = '';
  const reportPath = path.join(outputDir, `${baseName}-report.json`);
  if (!hasCustomVideo && fs.existsSync(reportPath)) {
    try {
      const rep = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      if (rep.durationSec) durationSec = Number(rep.durationSec);
      if (rep.resolution) {
        resolution = String(rep.resolution);
        const m = resolution.match(/^(\d+)x(\d+)$/);
        if (m) {
          width = Number(m[1]);
          height = Number(m[2]);
        }
      }
    } catch { /* ignore */ }
  }

  if (!width || !height || !durationSec) {
    try {
      const info = probeImpl(mp4Path);
      const vStream = info.streams?.find(s => s.codec_type === 'video');
      if (vStream?.width && vStream?.height) {
        width = Number(vStream.width);
        height = Number(vStream.height);
        resolution = `${width}x${height}`;
      }
      if (info.format?.duration) {
        durationSec = Number(info.format.duration);
      }
    } catch { /* ignore */ }
  }

  const publishTitle = buildPublishTitle({
    episode: episodeData,
    mt5Context,
    slug,
    isPreview,
    extraCaption: options.caption || ''
  });

  const sent = [];

  // Tin nhắn 1/3: Video + Tiêu đề đăng gọn sạch trong cùng 1 message
  if (cfg.mode === 'video' || cfg.mode === 'both') {
    const res = await uploadMediaFile(
      cfg.token,
      'sendVideo',
      'video',
      mp4Path,
      {
        chat_id: verified.chat.id,
        caption: publishTitle,
        supports_streaming: 'true',
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        ...(durationSec > 0 ? { duration: Math.round(durationSec) } : {})
      },
      { fetchImpl, timeoutMs: cfg.timeoutMs }
    );
    sent.push({ kind: 'video', file: mp4Path, messageId: res.message_id });
  }

  if (cfg.mode === 'document' || cfg.mode === 'both') {
    const docCaption = cfg.mode === 'both'
      ? `Bản gốc không nén - ${title}`
      : publishTitle;
    const res = await uploadMediaFile(
      cfg.token,
      'sendDocument',
      'document',
      mp4Path,
      {
        chat_id: verified.chat.id,
        caption: docCaption.slice(0, CAPTION_MAX_LEN)
      },
      { fetchImpl, timeoutMs: cfg.timeoutMs }
    );
    sent.push({ kind: 'document', file: mp4Path, messageId: res.message_id });
  }

  // Tin nhắn 2/3: Nếu có ảnh MT5 History Chart (output/history-chart-*.png), gửi ảnh kèm caption bình luận ghim siêu ngắn có link XM Copy Trading; ngược lại fallback về tin nhắn mô tả văn bản.
  if (cfg.sendPost && !isPreview) {
    const historyCharts = listHistoryChartFiles(outputDir);
    if (historyCharts.length === 1) {
      const commentCaption = buildPinnedCommentCaption({
        episode: episodeData,
        mt5Context,
        slug,
        channelUrl: cfg.channelUrl
      });
      const res = await uploadMediaFile(
        cfg.token,
        'sendPhoto',
        'photo',
        historyCharts[0],
        {
          chat_id: verified.chat.id,
          caption: commentCaption
        },
        { fetchImpl, timeoutMs: cfg.timeoutMs }
      );
      sent.push({ kind: 'history-chart', file: historyCharts[0], messageId: res.message_id });
    } else if (historyCharts.length > 1) {
      const commentCaption = buildPinnedCommentCaption({
        episode: episodeData,
        mt5Context,
        slug,
        channelUrl: cfg.channelUrl
      });
      const groupRes = await uploadMediaGroupPhotos(
        cfg.token,
        verified.chat.id,
        historyCharts.slice(0, 10),
        commentCaption,
        { fetchImpl, timeoutMs: cfg.timeoutMs }
      );
      const msgs = Array.isArray(groupRes) ? groupRes : [groupRes];
      msgs.forEach((m, idx) => {
        sent.push({ kind: 'history-chart', file: historyCharts[idx], messageId: m?.message_id });
      });
    } else {
      const descText = buildPublishDescription({
        episode: episodeData,
        mt5Context,
        slug,
        channelUrl: cfg.channelUrl
      });
      const res = await callTelegramApi(cfg.token, 'sendMessage', {
        params: {
          chat_id: verified.chat.id,
          text: descText
        },
        fetchImpl,
        timeoutMs: 20000
      });
      sent.push({ kind: 'description', messageId: res.message_id });
    }
  }

  // Tin nhắn 3/3: Ảnh bìa Thumbnail gửi kèm riêng 1 message (không caption thừa)
  const thumbPath = options.thumbPath && String(options.thumbPath).trim()
    ? path.resolve(String(options.thumbPath).trim())
    : path.join(outputDir, 'thumbnail.png');
  if (cfg.sendThumb && !isPreview && fs.existsSync(thumbPath)) {
    const res = await uploadMediaFile(
      cfg.token,
      'sendPhoto',
      'photo',
      thumbPath,
      {
        chat_id: verified.chat.id
      },
      { fetchImpl, timeoutMs: cfg.timeoutMs }
    );
    sent.push({ kind: 'thumbnail', file: thumbPath, messageId: res.message_id });
  }

  const contactSheetPath = path.join(outputDir, `${baseName}-contact-sheet.jpg`);
  if (cfg.sendContactSheet && fs.existsSync(contactSheetPath)) {
    const res = await uploadMediaFile(
      cfg.token,
      'sendPhoto',
      'photo',
      contactSheetPath,
      {
        chat_id: verified.chat.id,
        caption: `Contact Sheet - ${title}`.slice(0, CAPTION_MAX_LEN)
      },
      { fetchImpl, timeoutMs: cfg.timeoutMs }
    );
    sent.push({ kind: 'contact-sheet', file: contactSheetPath, messageId: res.message_id });
  }

  const srtPath = path.join(outputDir, `${baseName}.srt`);
  if (cfg.sendSrt && fs.existsSync(srtPath)) {
    const res = await uploadMediaFile(
      cfg.token,
      'sendDocument',
      'document',
      srtPath,
      {
        chat_id: verified.chat.id,
        caption: `Phụ đề SRT - ${title}`.slice(0, CAPTION_MAX_LEN)
      },
      { fetchImpl, timeoutMs: cfg.timeoutMs }
    );
    sent.push({ kind: 'srt', file: srtPath, messageId: res.message_id });
  }

  return {
    status: 'ok',
    bot: `@${verified.bot.username}`,
    chatId: verified.chat.id,
    chatType: verified.chat.type,
    recipient: verified.chat.username ? `@${verified.chat.username}` : verified.chat.firstName,
    mode: cfg.mode,
    sent
  };
}
