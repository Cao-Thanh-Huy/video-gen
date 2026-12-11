import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TELEGRAM_CHANNEL_URL,
  MAX_PUBLISH_HASHTAGS,
  REQUIRED_TRENDING_HASHTAG,
  buildPublishDescription,
  buildPublishTitle,
  resolvePublishHashtags
} from '../pipeline/telegram-sender.mjs';

export const YOUTUBE_TITLE_MAX_LEN = 100;
export const TIKTOK_CAPTION_MAX_LEN = 2200;

const FORBIDDEN_PATTERNS = [
  { name: 'Bot / Robot / EA', re: /(?:^|[^\p{L}\p{N}_])(bot|robot|ea|bot_exit)(?=$|[^\p{L}\p{N}_])/iu },
  { name: 'Từ khóa tự động', re: /(?:giao\s+dịch\s+tự\s+động|cắt\s+lỗ\s+tự\s+động|chạy\s+tự\s+động|tự\s+động\s+vào\s+lệnh|tự\s+động\s+thoát)/iu }
];

const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const EXTERNAL_URL_RE = /https?:\/\/\S+|t\.me\/\S+/i;

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function stripHashtagLine(text) {
  return String(text || '')
    .replace(/(\r?\n)+(?:(?:#[\p{L}\p{N}_]+)(?:[ \t]+#[\p{L}\p{N}_]+)*)\s*$/u, '')
    .trim();
}

export function stripUrls(text) {
  return String(text || '')
    .split(/\r?\n/)
    .filter(line => !EXTERNAL_URL_RE.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validateBrandCompliance({
  youtubeTitle = '',
  youtubeDescription = '',
  facebookCaption = '',
  facebookFirstComment = '',
  tiktokCaption = '',
  hashtags = []
} = {}) {
  const errors = [];
  const warnings = [];

  const textFields = [
    ['youtubeTitle', youtubeTitle],
    ['youtubeDescription', youtubeDescription],
    ['facebookCaption', facebookCaption],
    ['facebookFirstComment', facebookFirstComment],
    ['tiktokCaption', tiktokCaption]
  ];

  for (const [field, value] of textFields) {
    const str = String(value || '');
    for (const rule of FORBIDDEN_PATTERNS) {
      const m = str.match(rule.re);
      if (m) {
        errors.push(`Vi phạm quy tắc thương hiệu tại ${field}: phát hiện "${m[0].trim()}" (${rule.name}).`);
      }
    }
    if (EMOJI_RE.test(str)) {
      errors.push(`Vi phạm quy tắc thương hiệu tại ${field}: không được dùng emoji/icon.`);
    }
  }

  if (!youtubeTitle.trim()) {
    errors.push('Thiếu tiêu đề đăng (youtubeTitle).');
  } else if (youtubeTitle.length > YOUTUBE_TITLE_MAX_LEN) {
    errors.push(`Tiêu đề YouTube dài ${youtubeTitle.length} ký tự (giới hạn <= ${YOUTUBE_TITLE_MAX_LEN}).`);
  }

  if (youtubeTitle.includes('#')) {
    warnings.push('Tiêu đề YouTube không nên dính hashtag trực tiếp ở dòng 1 (hashtag đã nằm trong mô tả).');
  }

  if (!Array.isArray(hashtags) || hashtags.length === 0) {
    errors.push('Thiếu danh sách hashtag.');
  } else {
    if (hashtags.length > MAX_PUBLISH_HASHTAGS) {
      errors.push(`Quá giới hạn hashtag: ${hashtags.length} > ${MAX_PUBLISH_HASHTAGS}.`);
    }
    if (!hashtags.some(t => String(t).toLowerCase() === REQUIRED_TRENDING_HASHTAG.toLowerCase())) {
      errors.push(`Thiếu hashtag bắt buộc ${REQUIRED_TRENDING_HASHTAG}.`);
    }
  }

  if (EXTERNAL_URL_RE.test(facebookCaption)) {
    errors.push('Facebook caption không được chứa link ngoài (phải chuyển sang firstComment để tránh bóp reach).');
  }

  if (EXTERNAL_URL_RE.test(tiktokCaption)) {
    errors.push('TikTok caption không được chứa link ngoài.');
  }

  if (tiktokCaption.length > TIKTOK_CAPTION_MAX_LEN) {
    errors.push(`TikTok caption vượt giới hạn ${TIKTOK_CAPTION_MAX_LEN} ký tự.`);
  }

  if (facebookFirstComment && !facebookFirstComment.includes('t.me/')) {
    warnings.push('Facebook firstComment chưa kèm link kênh nhật ký Telegram.');
  }

  if (youtubeDescription && !youtubeDescription.includes('không phải lời khuyên đầu tư')) {
    warnings.push('Mô tả YouTube thiếu câu miễn trừ trách nhiệm.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings
  };
}

function fitYouTubeTitle(rawTitle) {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= YOUTUBE_TITLE_MAX_LEN) return clean;
  // Giữ nguyên phần kết quả trong ngoặc cuối như "(+$9.30)" nếu bị cắt
  const tailMatch = clean.match(/\s*\([^()]{2,20}\)\s*$/);
  if (tailMatch) {
    const tail = tailMatch[0].trim();
    const budget = YOUTUBE_TITLE_MAX_LEN - tail.length - 2;
    if (budget > 20) {
      return `${clean.slice(0, budget).trimEnd()}… ${tail}`;
    }
  }
  return `${clean.slice(0, YOUTUBE_TITLE_MAX_LEN - 1).trimEnd()}…`;
}

/**
 * Xây dựng bộ payload tối ưu riêng cho YouTube, Facebook Page và TikTok từ thư mục dự án VideoGen.
 */
export function buildPlatformPayloads(baseDir, options = {}) {
  const slug = path.basename(baseDir);
  const episode = readJsonSafe(path.join(baseDir, 'episode.json'));
  const mt5Context = readJsonSafe(path.join(baseDir, 'mt5-context.json'));
  const report = readJsonSafe(path.join(baseDir, 'output', 'film-report.json'));

  const outputDir = path.join(baseDir, 'output');
  const videoPath = path.join(outputDir, 'film.mp4');
  const thumbnailPath = path.join(outputDir, 'thumbnail.png');
  const channelUrl = String(
    options.channelUrl || episode?.telegramChannelUrl || process.env.TELEGRAM_CHANNEL_URL || DEFAULT_TELEGRAM_CHANNEL_URL
  ).trim();

  const hashtags = resolvePublishHashtags({
    episode,
    mt5Context,
    limit: MAX_PUBLISH_HASHTAGS,
    requireTrending: true
  });
  const hashtagLine = hashtags.join(' ');

  const rawTitleWithTags = buildPublishTitle({
    episode,
    mt5Context,
    slug,
    includeHashtags: false
  });
  const youtubeTitle = fitYouTubeTitle(rawTitleWithTags);

  const youtubeDescription = buildPublishDescription({
    episode,
    mt5Context,
    slug,
    channelUrl
  });

  // Facebook Feed Caption: dòng 1 Tiêu đề Mẫu A + 5 hashtag (không kèm link ngoài tránh bóp reach)
  const facebookCaption = `${youtubeTitle}\n\n${hashtagLine}`.trim();

  // Facebook First Comment: toàn bộ mô tả chi tiết + link Telegram + miễn trừ trách nhiệm + hashtag
  const facebookFirstComment = youtubeDescription;

  // TikTok Caption: Tiêu đề + tóm tắt 1 câu sạch không link + 5 hashtag
  const summaryLine = typeof episode?.publishSummary === 'string' && episode.publishSummary.trim()
    ? stripUrls(episode.publishSummary.trim())
    : '';
  const tiktokParts = [youtubeTitle, summaryLine, hashtagLine].filter(Boolean);
  const tiktokCaption = tiktokParts.join('\n\n').slice(0, TIKTOK_CAPTION_MAX_LEN);

  const compliance = validateBrandCompliance({
    youtubeTitle,
    youtubeDescription,
    facebookCaption,
    facebookFirstComment,
    tiktokCaption,
    hashtags
  });

  if (options.strict && !compliance.ok) {
    throw new Error(`Chặn xuất bản do vi phạm quy chuẩn AGENTS.md:\n- ${compliance.errors.join('\n- ')}`);
  }

  return {
    slug,
    baseDir,
    videoPath,
    videoExists: fs.existsSync(videoPath),
    thumbnailPath,
    thumbnailExists: fs.existsSync(thumbnailPath),
    durationSec: report?.durationSec ? Number(report.durationSec) : null,
    resolution: report?.resolution || (episode?.ratio === '4:5' ? '1080x1350' : null),
    hashtags,
    compliance,
    youtube: {
      title: youtubeTitle,
      description: youtubeDescription,
      tags: hashtags.map(h => h.replace(/^#/, '')),
      categoryId: '27', // Education
      defaultLanguage: 'vi',
      videoPath,
      thumbnailPath
    },
    facebook: {
      title: youtubeTitle,
      caption: facebookCaption,
      firstComment: facebookFirstComment,
      videoPath,
      thumbnailPath,
      defaultTarget: 'feed'
    },
    tiktok: {
      title: youtubeTitle,
      caption: tiktokCaption,
      videoPath
    }
  };
}
