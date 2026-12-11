import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PROJECTS_DIR } from '../core/config.mjs';
import { saveJsonAtomic } from '../core/cache.mjs';

export const DEFAULT_SOCIAL_LEDGER_PATH = path.join(DATA_DIR, 'social-ledger.json');
export const DEFAULT_PLAYBOOK_PATH = path.join(DATA_DIR, 'channel-playbook.json');
export const SUPPORTED_PLATFORMS = Object.freeze(['youtube', 'facebook', 'tiktok']);

function readJsonIfExists(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function createEmptySocialLedger() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    episodes: []
  };
}

export function loadSocialLedger(ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH) {
  const data = readJsonIfExists(ledgerPath);
  if (!data || !Array.isArray(data.episodes)) {
    return createEmptySocialLedger();
  }
  return {
    version: Number(data.version || 1),
    updatedAt: data.updatedAt || new Date().toISOString(),
    episodes: data.episodes
  };
}

export function saveSocialLedger(ledger, ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH) {
  const payload = {
    version: Number(ledger?.version || 1),
    updatedAt: new Date().toISOString(),
    episodes: Array.isArray(ledger?.episodes) ? ledger.episodes : []
  };
  saveJsonAtomic(ledgerPath, payload);
  return payload;
}

export function getVietnamHour(isoString) {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  // VN timezone is fixed UTC+7 (no DST)
  const vnDate = new Date(ms + 7 * 3600 * 1000);
  return vnDate.getUTCHours();
}

export function extractEpisodeNo(slug, episode) {
  if (Number.isInteger(Number(episode?.thumbnail?.episodeNo)) && Number(episode.thumbnail.episodeNo) > 0) {
    return Number(episode.thumbnail.episodeNo);
  }
  const titleMatch = String(episode?.publishTitle || episode?.title || '').match(/T[ậa]p\s*0*(\d+)/i);
  if (titleMatch) return Number(titleMatch[1]);
  const slugMatch = String(slug || '').match(/tap-0*(\d+)/i);
  if (slugMatch) return Number(slugMatch[1]);
  return null;
}

export function extractCreativeMetadata(baseDir) {
  const slug = path.basename(baseDir);
  const episode = readJsonIfExists(path.join(baseDir, 'episode.json'));
  const mt5Context = readJsonIfExists(path.join(baseDir, 'mt5-context.json'));
  const report = readJsonIfExists(path.join(baseDir, 'output', 'film-report.json'));
  const trades = Array.isArray(mt5Context?.trades) ? mt5Context.trades : [];

  const firstZone = Array.isArray(episode?.zones) ? episode.zones[0] : null;
  const lastZone = Array.isArray(episode?.zones) && episode.zones.length > 0
    ? episode.zones[episode.zones.length - 1]
    : null;

  const hookHeadline = Array.isArray(firstZone?.midnight?.headlineParts)
    ? firstZone.midnight.headlineParts.join('').trim()
    : String(firstZone?.coldOpen?.headline || firstZone?.heading || episode?.title || '').trim();

  const newsTopic = String(
    firstZone?.midnight?.hook?.newsText ||
    episode?.thumbnail?.newsSub ||
    episode?.thumbnail?.newsHeadline ||
    ''
  ).trim();

  const ctaQuestion = String(
    lastZone?.midnight?.ctaQuote ||
    lastZone?.midnight?.quote ||
    lastZone?.callout?.text ||
    ''
  ).trim();

  const symbols = [...new Set(trades.map(t => String(t.symbol || '').trim()).filter(Boolean))];
  const tradeNumbers = trades.map(t => Number(t.tradeNo)).filter(n => Number.isInteger(n) && n > 0);
  const clusterPnlUsd = trades.length > 0
    ? Number(trades.reduce((sum, t) => sum + Number(t.netProfit || 0), 0).toFixed(2))
    : null;
  const clusterR = trades.length > 0
    ? Number(trades.reduce((sum, t) => sum + Number(t.rMultiple || 0), 0).toFixed(2))
    : null;

  const hasNews = Boolean(newsTopic);
  const hookCategory = clusterPnlUsd !== null && clusterPnlUsd < -20
    ? (hasNews ? 'loss-news' : 'loss-discipline')
    : clusterPnlUsd !== null && clusterPnlUsd > 0
      ? (hasNews ? 'comeback-news' : 'win-discipline')
      : (hasNews ? 'market-news' : 'education');

  return {
    slug,
    episodeNo: extractEpisodeNo(slug, episode),
    template: String(episode?.template || 'trade-batch'),
    ratio: String(episode?.ratio || '4:5'),
    theme: String(episode?.theme || 'midnight-capital'),
    title: String(episode?.title || slug),
    publishTitle: String(episode?.publishTitle || ''),
    hookHeadline,
    hookCategory,
    newsTopic,
    symbols,
    tradeNumbers,
    clusterPnlUsd,
    clusterR,
    bgmPreset: String(episode?.bgm?.preset || ''),
    durationSec: report?.durationSec ? Number(Number(report.durationSec).toFixed(2)) : null,
    ctaQuestion,
    hashtags: Array.isArray(episode?.hashtags) ? episode.hashtags : []
  };
}

export function findOrCreateEpisodeRecord(ledger, slug, { baseDir } = {}) {
  let rec = ledger.episodes.find(e => e.slug === slug);
  const creative = baseDir && fs.existsSync(baseDir) ? extractCreativeMetadata(baseDir) : null;
  if (!rec) {
    rec = {
      slug,
      episodeNo: creative?.episodeNo ?? extractEpisodeNo(slug, null),
      creative: creative || { slug },
      posts: {},
      snapshots: []
    };
    ledger.episodes.push(rec);
  } else if (creative) {
    rec.episodeNo = creative.episodeNo ?? rec.episodeNo;
    rec.creative = { ...(rec.creative || {}), ...creative };
  }
  return rec;
}

export function upsertEpisodePost(ledger, slug, platform, postInfo = {}, { baseDir } = {}) {
  const plat = String(platform || '').toLowerCase();
  if (!SUPPORTED_PLATFORMS.includes(plat)) {
    throw new Error(`Nền tảng không hỗ trợ: "${platform}" (chỉ hỗ trợ: ${SUPPORTED_PLATFORMS.join(', ')})`);
  }
  const rec = findOrCreateEpisodeRecord(ledger, slug, { baseDir });
  const prev = rec.posts[plat] || {};
  const publishedAt = postInfo.publishedAt ?? prev.publishedAt ?? null;
  const publishHourVn = postInfo.publishHourVn ?? getVietnamHour(publishedAt) ?? prev.publishHourVn ?? null;

  rec.posts[plat] = {
    ...prev,
    ...postInfo,
    platform: plat,
    publishedAt,
    publishHourVn,
    updatedAt: new Date().toISOString()
  };
  return rec;
}

function toFiniteNumberOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = String(v).trim().replace(/%/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseDurationSeconds(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.every(Number.isFinite)) {
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
  }
  return null;
}

export function normalizeMetrics(raw = {}) {
  return {
    views: toFiniteNumberOrNull(raw.views) ?? 0,
    uniqueViewers: toFiniteNumberOrNull(raw.uniqueViewers),
    likes: toFiniteNumberOrNull(raw.likes) ?? 0,
    comments: toFiniteNumberOrNull(raw.comments) ?? 0,
    shares: toFiniteNumberOrNull(raw.shares) ?? 0,
    saves: toFiniteNumberOrNull(raw.saves),
    watchTimeSec: toFiniteNumberOrNull(raw.watchTimeSec),
    avgViewDurationSec: parseDurationSeconds(raw.avgViewDurationSec),
    avgViewPct: toFiniteNumberOrNull(raw.avgViewPct),
    completeViews30s: toFiniteNumberOrNull(raw.completeViews30s),
    subscribersGained: toFiniteNumberOrNull(raw.subscribersGained),
    impressions: toFiniteNumberOrNull(raw.impressions),
    ctrPct: toFiniteNumberOrNull(raw.ctrPct),
    hook3sHoldPct: toFiniteNumberOrNull(raw.hook3sHoldPct),
    fullWatchPct: toFiniteNumberOrNull(raw.fullWatchPct)
  };
}

export function appendMetricSnapshot(ledger, slug, snapshot, { baseDir } = {}) {
  const plat = String(snapshot?.platform || '').toLowerCase();
  if (!SUPPORTED_PLATFORMS.includes(plat)) {
    throw new Error(`Snapshot platform không hợp lệ: "${snapshot?.platform}"`);
  }
  const rec = findOrCreateEpisodeRecord(ledger, slug, { baseDir });
  const capturedAt = snapshot.capturedAt || new Date().toISOString();
  const capturedMs = Date.parse(capturedAt) || Date.now();
  const postPubMs = rec.posts[plat]?.publishedAt ? Date.parse(rec.posts[plat].publishedAt) : NaN;
  const ageHours = Number.isFinite(snapshot.ageHours)
    ? Number(snapshot.ageHours)
    : Number.isFinite(postPubMs)
      ? Number(Math.max(0, (capturedMs - postPubMs) / 3600000).toFixed(2))
      : null;

  const entry = {
    capturedAt,
    ageHours,
    platform: plat,
    source: String(snapshot.source || 'api'),
    metrics: normalizeMetrics(snapshot.metrics || {}),
    trafficSources: snapshot.trafficSources || undefined,
    topComments: Array.isArray(snapshot.topComments) ? snapshot.topComments.slice(0, 25) : []
  };

  // Nếu vừa ghi cùng platform & cùng source trong vòng 15 phút thì cập nhật đè tránh rác lịch sử
  const existingIdx = rec.snapshots.findIndex(s =>
    s.platform === entry.platform &&
    s.source === entry.source &&
    Math.abs((Date.parse(s.capturedAt) || 0) - capturedMs) <= 15 * 60 * 1000
  );
  if (existingIdx >= 0) {
    rec.snapshots[existingIdx] = entry;
  } else {
    rec.snapshots.push(entry);
  }
  return entry;
}

/**
 * Bộ phân tích RFC-4180 CSV hỗ trợ UTF-8 tiếng Việt & dấu ngoặc kép
 */
export function parseCsvRows(csvText) {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some(c => c !== '')) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).map(cols => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
}

function pickField(row, patterns) {
  for (const [key, val] of Object.entries(row)) {
    const norm = key.toLowerCase().trim();
    if (patterns.some(p => (p instanceof RegExp ? p.test(norm) : norm === p))) {
      if (val !== undefined && val !== '') return val;
    }
  }
  return null;
}

/**
 * Nạp CSV export từ YouTube Studio / TikTok Studio / Meta Business Suite
 * để bổ sung các chỉ số bị giới hạn trên API công khai (Impressions, CTR %, 3s Hold %, Full Watch %)
 */
export function ingestStudioCsv({ ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH, platform, csvPath, slug, projectsDir = PROJECTS_DIR }) {
  const plat = String(platform || '').toLowerCase();
  if (!SUPPORTED_PLATFORMS.includes(plat)) {
    throw new Error(`Nền tảng CSV không hợp lệ: "${platform}"`);
  }
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Không tìm thấy file CSV: ${csvPath}`);
  }
  const rows = parseCsvRows(fs.readFileSync(csvPath, 'utf8'));
  if (rows.length === 0) {
    throw new Error(`File CSV rỗng hoặc sai định dạng: ${csvPath}`);
  }

  const ledger = loadSocialLedger(ledgerPath);
  const imported = [];

  for (const row of rows) {
    const rowId = pickField(row, [/^content$/, /^video id$/, /^post id$/, /^id$/]);
    const rowTitle = pickField(row, [/video title/, /title/, /caption/, /description/, /tiêu đề/]);

    let targetSlug = slug || null;
    if (!targetSlug && rowId) {
      const hit = ledger.episodes.find(e => e.posts?.[plat]?.postId === String(rowId).trim());
      if (hit) targetSlug = hit.slug;
    }
    if (!targetSlug && rowTitle) {
      const epMatch = String(rowTitle).match(/T[ậa]p\s*0*(\d+)/i);
      if (epMatch) {
        const epNo = Number(epMatch[1]);
        const hit = ledger.episodes.find(e => Number(e.episodeNo) === epNo);
        if (hit) targetSlug = hit.slug;
      }
    }
    if (!targetSlug) continue;

    const views = toFiniteNumberOrNull(pickField(row, [/^views$/, /total views/, /video views/, /lượt xem/, /3-second video plays/]));
    const impressions = toFiniteNumberOrNull(pickField(row, [/^impressions$/, /^reach$/, /lượt hiển thị/]));
    const ctrPct = toFiniteNumberOrNull(pickField(row, [/click-through rate/, /\bctr\b/, /tỷ lệ nhấp/]));
    const avgViewDurationSec = parseDurationSeconds(pickField(row, [/average view duration/, /average watch time/, /average seconds viewed/, /thời lượng xem trung bình/]));
    const avgViewPct = toFiniteNumberOrNull(pickField(row, [/average percentage viewed/, /retention/, /tỷ lệ xem trung bình/]));
    const fullWatchPct = toFiniteNumberOrNull(pickField(row, [/watched full video/, /full watch/, /xem hết video/]));
    const hook3sHoldPct = toFiniteNumberOrNull(pickField(row, [/3s hold/, /3-second/, /stayed to watch/, /giữ chân 3 giây/]));
    const likes = toFiniteNumberOrNull(pickField(row, [/^likes$/, /reactions/, /lượt thích/]));
    const comments = toFiniteNumberOrNull(pickField(row, [/^comments$/, /bình luận/]));
    const shares = toFiniteNumberOrNull(pickField(row, [/^shares$/, /chia sẻ/]));
    const subscribersGained = toFiniteNumberOrNull(pickField(row, [/subscribers/, /new followers/, /followers gained/, /người đăng ký/]));

    const baseDir = path.join(projectsDir, targetSlug);
    const snap = appendMetricSnapshot(
      ledger,
      targetSlug,
      {
        platform: plat,
        source: `${plat}-studio-csv`,
        metrics: {
          views: views ?? 0,
          impressions,
          ctrPct,
          avgViewDurationSec,
          avgViewPct,
          fullWatchPct,
          hook3sHoldPct,
          likes: likes ?? 0,
          comments: comments ?? 0,
          shares: shares ?? 0,
          subscribersGained
        }
      },
      { baseDir: fs.existsSync(baseDir) ? baseDir : undefined }
    );
    imported.push({ slug: targetSlug, platform: plat, metrics: snap.metrics });
  }

  saveSocialLedger(ledger, ledgerPath);
  return { importedCount: imported.length, imported };
}

export function listProjectEpisodes({ projectsDir = PROJECTS_DIR, ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH } = {}) {
  const ledger = loadSocialLedger(ledgerPath);
  if (!fs.existsSync(projectsDir)) return [];
  const entries = [];
  for (const dirent of fs.readdirSync(projectsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const baseDir = path.join(projectsDir, dirent.name);
    if (!fs.existsSync(path.join(baseDir, 'episode.json'))) continue;
    const creative = extractCreativeMetadata(baseDir);
    const record = ledger.episodes.find(e => e.slug === dirent.name);
    entries.push({
      slug: dirent.name,
      episodeNo: creative.episodeNo,
      ratio: creative.ratio,
      title: creative.publishTitle || creative.title,
      hasVideo: fs.existsSync(path.join(baseDir, 'output', 'film.mp4')),
      hasThumbnail: fs.existsSync(path.join(baseDir, 'output', 'thumbnail.png')),
      posts: record?.posts || {},
      snapshotsCount: record?.snapshots?.length || 0
    });
  }
  return entries.sort((a, b) => (a.episodeNo ?? 999) - (b.episodeNo ?? 999) || a.slug.localeCompare(b.slug));
}
