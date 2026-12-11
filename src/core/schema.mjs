import fs from 'node:fs';
import path from 'node:path';
import { ASSETS_DIR, isSubPath, probeMedia } from './config.mjs';
import { parseResourceConfig } from './resources.mjs';
import { THEME_PRESET_NAMES, resolveThemePreset } from '../engine/themes.mjs';
export { parseResourceConfig, THEME_PRESET_NAMES };

export const BGM_PRESET_MAP = Object.freeze({
  B1: '@assets/bgm/trading/b1-gymnopedie-stoic.mp3',
  B2: '@assets/bgm/trading/b2-late-night-lofi.mp3',
  B3: '@assets/bgm/trading/b3-cipher-algo-bot.mp3',
  B4: '@assets/bgm/trading/b4-chill-wave-synth.mp3',
  B5: '@assets/bgm/trading/b5-clean-soul-mindset.mp3',
  B6: '@assets/bgm/trading/b6-cool-vibes-jazz.mp3',
  B7: '@assets/bgm/trading/b7-inspired-weekly-recap.mp3',
  B8: '@assets/bgm/trading/b8-vivaldi-winter-drama.mp3'
});

export const TRADING_SFX_MAP = Object.freeze({
  'tp-kaching': 'sfx/trading/tp1-cash-register-kaching.mp3',
  'tp-chime': 'sfx/trading/tp2-fintech-crystal-chime.mp3',
  'tp-fanfare': 'sfx/trading/tp3-victory-brass-fanfare.mp3',
  'tp-bot': 'sfx/trading/tp4-mt5-target-coin.mp3',
  'sl-shield': 'sfx/trading/sl1-stoic-shield-stop.mp3',
  'sl-strings': 'sfx/trading/sl2-sad-strings-trio.mp3',
  'sl-trombone': 'sfx/trading/sl3-wah-wah-trombone.mp3',
  'sl-alert': 'sfx/trading/sl4-mt5-stoploss-alert.mp3'
});

export const TRADING_ILLUSTRATIONS = Object.freeze([
  'bot-mt5-desk.png',
  'sl-scissors-cut.png',
  'tp-breakout-chest.png',
  'wick-sweep-lens.png',
  'maxdd-risk-shield.png',
  'vps-single-chart.png'
]);

export const SERIES_100_TEMPLATES = Object.freeze([
  'trade-batch',
  'hot-news',
  'topic',
  'weekly-100'
]);

export const WHITEBOARD_THEME = Object.freeze({
  background: '#FAF8F3',
  ink: '#1E1C1A',
  accent: '#D9381E',
  secondary: '#1D6F42',
  paperTexture: true
});

export const LAYOUT_PRESETS = Object.freeze([
  'auto',
  'classic',
  'cold-open',
  'hero-hook',
  'chart-focus',
  'split-compare',
  'timeline-steps',
  'equity-scoreboard'
]);

const LAYER_TYPES = new Set([
  'sketch_image',
  'text',
  'callout',
  'underline',
  'arrow',
  'circle_highlight',
  'stat_card',
  'cta_card',
  'live_candlestick',
  'live_equity',
  'trade_grid_100',
  'stamp_verdict',
  'highlighter',
  'rolling_counter',
  'compare_panel',
  'step_card',
  'bot_mascot',
  'r_meter',
  'mystery_hook'
]);

const SFX_KINDS = new Set([
  'marker',
  'swoosh',
  'pop',
  'stamp',
  'tick',
  'confetti',
  'heartbeat',
  'riser',
  'page_turn',
  'click',
  'bell',
  'boom',
  'alarm',
  ...Object.keys(TRADING_SFX_MAP)
]);

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function reqStr(v, label) {
  if (typeof v !== 'string' || !v.trim()) {
    throw new Error(`${label} phải là chuỗi không rỗng`);
  }
  return v.trim();
}

function optStr(v, fallback) {
  return typeof v === 'string' && v.trim() ? v : fallback;
}

function enumOf(v, allowed, fallback, label = 'Giá trị') {
  if (v === undefined) return fallback;
  if (!allowed.includes(v)) {
    throw new Error(`${label} không hợp lệ: '${v}' (chấp nhận: ${allowed.join(', ')})`);
  }
  return v;
}

function clampNum(v, min, max, fallback, label = 'Giá trị') {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new Error(`${label} phải là số trong khoảng [${min}, ${max}]`);
  }
  return v;
}

function intInRange(v, min, max, fallback, label = 'Giá trị') {
  if (v === undefined) return fallback;
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${label} phải là số nguyên trong khoảng [${min}, ${max}]`);
  }
  return v;
}

function posNum(v, fallback, label = 'Giá trị') {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
    throw new Error(`${label} phải là số dương`);
  }
  return v;
}

function num(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Chuẩn hóa & kiểm tra cấu trúc file episode.json bằng JS thuần
 */
export function parseEpisode(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('Dữ liệu episode.json phải là JSON object');
  }
  if (!Array.isArray(raw.zones) || raw.zones.length === 0) {
    throw new Error('episode.json phải có ít nhất 1 phần tử trong mảng zones');
  }

  const voiceRaw = isPlainObject(raw.voice) ? raw.voice : {};
  const handRaw = isPlainObject(raw.hand) ? raw.hand : {};
  const bgmRaw = isPlainObject(raw.bgm) ? raw.bgm : {};
  const bgmAllowed = [...Object.keys(BGM_PRESET_MAP), 'none'];

  const zones = raw.zones.map((z, idx) => {
    if (!isPlainObject(z)) throw new Error(`zones[${idx}] phải là object`);
    const heading = reqStr(z.heading, `zones[${idx}].heading`);
    const layout = enumOf(z.layout, LAYOUT_PRESETS, 'auto', `zones[${idx}].layout`);
    const needsImage = !z.tradeData && !z.equityData && !z.compare && !z.steps && !z.midnight?.rapidRecap && !(Array.isArray(z.kpis) && z.kpis.length >= 2);
    const image = z.image !== undefined
      ? reqStr(z.image, `zones[${idx}].image`)
      : (needsImage ? reqStr(z.image, `zones[${idx}].image`) : '');

    let narration;
    if (typeof z.narration === 'string' && z.narration.trim()) {
      narration = z.narration;
    } else if (Array.isArray(z.narration) && z.narration.length > 0 && z.narration.every(s => typeof s === 'string' && s.trim())) {
      narration = z.narration;
    } else {
      throw new Error(`zones[${idx}].narration phải là chuỗi hoặc mảng chuỗi không rỗng`);
    }

    const cta = z.cta && typeof z.cta === 'object'
      ? {
          buttonText: reqStr(z.cta.buttonText, `zones[${idx}].cta.buttonText`),
          ...(z.cta.title !== undefined ? { title: optStr(z.cta.title, '') } : {}),
          ...(z.cta.subtext !== undefined ? { subtext: optStr(z.cta.subtext, '') } : {}),
          ...(z.cta.accent !== undefined ? { accent: enumOf(z.cta.accent, ['red', 'green', 'amber', 'ink'], 'green', `zones[${idx}].cta.accent`) } : {})
        }
      : undefined;

    const out = {
      ...(z.id ? { id: String(z.id) } : {}),
      ...(z.name ? { name: String(z.name) } : {}),
      ...(z.kicker !== undefined ? { kicker: optStr(z.kicker, '') } : {}),
      heading,
      layout,
      accent: enumOf(z.accent, ['red', 'green', 'amber', 'ink'], 'red', `zones[${idx}].accent`),
      narration,
      ...(image ? { image } : {}),
      ...(z.imageSide !== undefined ? { imageSide: enumOf(z.imageSide, ['left', 'right'], undefined, `zones[${idx}].imageSide`) } : {}),
      ...(z.arrowToBadge !== undefined ? { arrowToBadge: Boolean(z.arrowToBadge) } : {}),
      ...(typeof z.highlightText === 'string' && z.highlightText.trim() ? { highlightText: z.highlightText.trim() } : {}),
      ...(isPlainObject(z.tradeData) ? { tradeData: z.tradeData } : {}),
      ...(isPlainObject(z.equityData) ? { equityData: z.equityData } : {}),
      ...(Array.isArray(z.kpis) ? { kpis: z.kpis } : {}),
      ...(isPlainObject(z.compare) ? { compare: z.compare } : {}),
      ...(Array.isArray(z.steps) ? { steps: z.steps } : {}),
      ...(isPlainObject(z.stamp) ? { stamp: z.stamp } : {}),
      ...(isPlainObject(z.coldOpen) ? { coldOpen: z.coldOpen } : {}),
      ...(isPlainObject(z.midnight) ? { midnight: z.midnight } : {}),
      ...(cta ? { cta } : {})
    };

    if (z.subhead !== undefined) {
      if (typeof z.subhead === 'string') {
        out.subhead = reqStr(z.subhead, `zones[${idx}].subhead`);
      } else if (isPlainObject(z.subhead)) {
        out.subhead = {
          text: reqStr(z.subhead.text, `zones[${idx}].subhead.text`),
          color: enumOf(z.subhead.color, ['muted', 'red', 'green', 'ink'], 'muted', `zones[${idx}].subhead.color`)
        };
      } else {
        throw new Error(`zones[${idx}].subhead không hợp lệ`);
      }
    }

    if (z.card !== undefined) {
      if (!isPlainObject(z.card)) throw new Error(`zones[${idx}].card phải là object`);
      out.card = {
        label: reqStr(z.card.label, `zones[${idx}].card.label`),
        value: reqStr(z.card.value, `zones[${idx}].card.value`),
        ...(typeof z.card.subtext === 'string' ? { subtext: z.card.subtext } : {}),
        ...(z.card.accent !== undefined ? { accent: enumOf(z.card.accent, ['red', 'green', 'amber'], undefined, `zones[${idx}].card.accent`) } : {})
      };
    }

    if (z.badge !== undefined) {
      if (!isPlainObject(z.badge)) throw new Error(`zones[${idx}].badge phải là object`);
      out.badge = {
        text: reqStr(z.badge.text, `zones[${idx}].badge.text`),
        ...(z.badge.color !== undefined ? { color: enumOf(z.badge.color, ['red', 'green', 'amber'], undefined, `zones[${idx}].badge.color`) } : {}),
        style: enumOf(z.badge.style, ['circle', 'underline'], 'circle', `zones[${idx}].badge.style`)
      };
    }

    if (z.callout !== undefined) {
      if (typeof z.callout === 'string') {
        out.callout = reqStr(z.callout, `zones[${idx}].callout`);
      } else if (isPlainObject(z.callout)) {
        out.callout = {
          text: reqStr(z.callout.text, `zones[${idx}].callout.text`),
          kind: enumOf(z.callout.kind, ['alert', 'speech', 'thought', 'note'], 'alert', `zones[${idx}].callout.kind`),
          ...(z.callout.accent !== undefined ? { accent: enumOf(z.callout.accent, ['red', 'green', 'amber', 'ink'], 'red', `zones[${idx}].callout.accent`) } : {})
        };
      } else {
        throw new Error(`zones[${idx}].callout không hợp lệ`);
      }
    }

    if (z.notes !== undefined) {
      if (!Array.isArray(z.notes)) throw new Error(`zones[${idx}].notes phải là mảng`);
      out.notes = z.notes.map((n, ni) => reqStr(n, `zones[${idx}].notes[${ni}]`));
    }

    if (z.sfx !== undefined) {
      if (!isPlainObject(z.sfx)) throw new Error(`zones[${idx}].sfx phải là object`);
      const sfxKind = z.sfx.kind;
      if (!Object.hasOwn(TRADING_SFX_MAP, sfxKind)) {
        throw new Error(`zones[${idx}].sfx.kind '${sfxKind}' không thuộc 8 preset Trading SFX`);
      }
      out.sfx = {
        kind: sfxKind,
        ...(typeof z.sfx.matchPhrase === 'string' ? { matchPhrase: z.sfx.matchPhrase } : {}),
        ...(z.sfx.gain !== undefined ? { gain: clampNum(z.sfx.gain, 0, 1, 0.58, `zones[${idx}].sfx.gain`) } : {})
      };
    }

    return out;
  });

  const template = enumOf(
    raw.template,
    ['daily', 'weekly', ...SERIES_100_TEMPLATES, 'custom'],
    'daily',
    'template'
  );

  let seriesMeta;
  if (raw.seriesMeta !== undefined) {
    if (!isPlainObject(raw.seriesMeta)) throw new Error('seriesMeta phải là object');
    seriesMeta = {};
    if (raw.seriesMeta.tradeNumbers !== undefined) {
      if (!Array.isArray(raw.seriesMeta.tradeNumbers) || !raw.seriesMeta.tradeNumbers.every(n => Number.isInteger(n) && n > 0)) {
        throw new Error('seriesMeta.tradeNumbers phải là mảng số nguyên dương');
      }
      seriesMeta.tradeNumbers = [...raw.seriesMeta.tradeNumbers];
    }
    if (typeof raw.seriesMeta.ledgerPath === 'string' && raw.seriesMeta.ledgerPath.trim()) {
      seriesMeta.ledgerPath = raw.seriesMeta.ledgerPath.trim();
    }
    if (typeof raw.seriesMeta.progressLabel === 'string' && raw.seriesMeta.progressLabel.trim()) {
      seriesMeta.progressLabel = raw.seriesMeta.progressLabel.trim();
    }
  }

  const defaultRatio = SERIES_100_TEMPLATES.includes(template) ? '4:5' : '16:9';
  const ratio = enumOf(raw.ratio, ['16:9', '9:16', '1:1', '4:5'], defaultRatio, 'ratio');
  const zoomOutAtEnd = raw.zoomOutAtEnd ?? (!SERIES_100_TEMPLATES.includes(template) && ratio === '16:9');
  const defaultTail = zoomOutAtEnd ? 3.15 : 1.15;

  const defaultTheme = SERIES_100_TEMPLATES.includes(template) ? 'midnight-capital' : 'whiteboard-pro';
  let theme;
  if (typeof raw.theme === 'string') {
    theme = enumOf(raw.theme, THEME_PRESET_NAMES, defaultTheme, 'theme');
  } else if (isPlainObject(raw.theme)) {
    theme = raw.theme;
  } else {
    theme = defaultTheme;
  }

  const vsRaw = isPlainObject(raw.visualStyle) ? raw.visualStyle : {};
  const visualStyle = {
    hud: vsRaw.hud ?? true,
    captionsOverlay: enumOf(vsRaw.captionsOverlay, ['karaoke', 'minimal', 'none'], 'karaoke', 'visualStyle.captionsOverlay'),
    vfx: vsRaw.vfx ?? true,
    wobble: vsRaw.wobble ?? true
  };

  return {
    version: 1,
    title: optStr(raw.title, 'Nhật Ký Bot MT5'),
    template,
    ratio,
    fps: intInRange(raw.fps, 15, 60, 30, 'fps'),
    zoomOutAtEnd,
    theme,
    visualStyle,
    hand: {
      style: enumOf(handRaw.style, ['illustrated', 'none'], 'illustrated', 'hand.style'),
      scale: posNum(handRaw.scale, 0.92, 'hand.scale'),
      parkOffscreen: handRaw.parkOffscreen ?? true
    },
    voice: {
      provider: 'vieneu',
      voiceId: optStr(voiceRaw.voiceId, 'Hải Đăng'),
      ...(voiceRaw.refAudio ? { refAudio: String(voiceRaw.refAudio) } : {}),
      ...(voiceRaw.refText ? { refText: String(voiceRaw.refText) } : {}),
      lead: clampNum(voiceRaw.lead, 0, 5, 0.15, 'voice.lead'),
      tail: clampNum(voiceRaw.tail, 0, 5, defaultTail, 'voice.tail')
    },
    bgm: {
      preset: bgmRaw.preset !== undefined
        ? enumOf(bgmRaw.preset, bgmAllowed, 'B1', 'bgm.preset')
        : (bgmRaw.path ? undefined : 'B1'),
      ...(bgmRaw.path ? { path: String(bgmRaw.path) } : {}),
      gain: clampNum(bgmRaw.gain, 0, 1, 0.50, 'bgm.gain'),
      ducking: bgmRaw.ducking ?? true
    },
    ...(seriesMeta ? { seriesMeta } : {}),
    ...(typeof raw.channelBrand === 'string' && raw.channelBrand.trim() ? { channelBrand: raw.channelBrand.trim() } : {}),
    ...(typeof raw.disclaimer === 'string' ? { disclaimer: raw.disclaimer } : {}),
    ...(typeof raw.publishTitle === 'string' && raw.publishTitle.trim() ? { publishTitle: raw.publishTitle.trim() } : {}),
    ...(typeof raw.publishDescription === 'string' && raw.publishDescription.trim() ? { publishDescription: raw.publishDescription.trim() } : {}),
    ...(typeof raw.publishSummary === 'string' && raw.publishSummary.trim() ? { publishSummary: raw.publishSummary.trim() } : {}),
    ...(typeof raw.telegramChannelUrl === 'string' && raw.telegramChannelUrl.trim() ? { telegramChannelUrl: raw.telegramChannelUrl.trim() } : {}),
    ...(Array.isArray(raw.hashtags) ? { hashtags: raw.hashtags.map(h => String(h).trim()).filter(Boolean) } : {}),
    ...(isPlainObject(raw.thumbnail) ? { thumbnail: raw.thumbnail } : {}),
    ...(raw.resources !== undefined ? { resources: parseResourceConfig(raw.resources, 'episode.resources') } : {}),
    zones
  };
}

/**
 * Chuẩn hóa & kiểm tra cấu trúc file project.json đã biên dịch
 */
export function parseProjectManifest(raw) {
  if (!isPlainObject(raw)) {
    throw new Error('project.json phải là JSON object');
  }

  const voiceRaw = isPlainObject(raw.voice) ? raw.voice : {};
  const handRaw = isPlainObject(raw.handConfig) ? raw.handConfig : {};
  const rawShots = Array.isArray(raw.shots) ? raw.shots : [];
  const rawCaptions = Array.isArray(raw.captions) ? raw.captions : [];
  const rawSfx = Array.isArray(raw.sfx) ? raw.sfx : [];

  const shots = rawShots.map((shot, sIdx) => {
    if (!isPlainObject(shot)) throw new Error(`shots[${sIdx}] phải là object`);
    if (typeof shot.start !== 'number' || shot.start < 0) throw new Error(`shots[${sIdx}].start không hợp lệ`);
    if (typeof shot.end !== 'number' || shot.end <= 0) throw new Error(`shots[${sIdx}].end không hợp lệ`);
    if (!Array.isArray(shot.layers) || shot.layers.length === 0) {
      throw new Error(`shots[${sIdx}].layers phải có ít nhất 1 layer`);
    }

    for (const [lIdx, layer] of shot.layers.entries()) {
      if (!isPlainObject(layer) || !LAYER_TYPES.has(layer.type)) {
        throw new Error(`shots[${sIdx}].layers[${lIdx}].type '${layer?.type}' không được hỗ trợ`);
      }
      if (layer.type === 'sketch_image') reqStr(layer.path, `shots[${sIdx}].layers[${lIdx}].path`);
      if (layer.type === 'text' || layer.type === 'callout') reqStr(layer.text, `shots[${sIdx}].layers[${lIdx}].text`);
      if (layer.type === 'stat_card') {
        reqStr(layer.label, `shots[${sIdx}].layers[${lIdx}].label`);
        reqStr(layer.value, `shots[${sIdx}].layers[${lIdx}].value`);
      }
      if (layer.type === 'cta_card') {
        reqStr(layer.buttonText, `shots[${sIdx}].layers[${lIdx}].buttonText`);
      }
    }

    return {
      ...shot,
      connectorFromPrev: Boolean(shot.connectorFromPrev)
    };
  });

  const sfx = rawSfx.map((item, idx) => {
    if (!isPlainObject(item) || !SFX_KINDS.has(item.kind)) {
      throw new Error(`sfx[${idx}].kind '${item?.kind}' không hợp lệ`);
    }
    return {
      time: clampNum(num(item.time, 0), 0, 86400, 0, `sfx[${idx}].time`),
      kind: item.kind,
      gain: clampNum(item.gain, 0, 1, 0.18, `sfx[${idx}].gain`)
    };
  });

  const captions = rawCaptions.map((c, idx) => {
    if (!isPlainObject(c)) throw new Error(`captions[${idx}] phải là object`);
    return {
      start: Math.max(0, num(c.start, 0)),
      end: posNum(c.end, 0.1, `captions[${idx}].end`),
      text: String(c.text || '')
    };
  });

  let bgm;
  if (isPlainObject(raw.bgm)) {
    bgm = {
      ...(raw.bgm.path ? { path: String(raw.bgm.path) } : {}),
      gain: clampNum(raw.bgm.gain, 0, 1, 0.50, 'bgm.gain'),
      ducking: raw.bgm.ducking ?? true
    };
  }

  const rawCaptionWords = Array.isArray(raw.captionWords) ? raw.captionWords : [];
  const captionWords = rawCaptionWords
    .filter(w => isPlainObject(w) && typeof w.word === 'string')
    .map(w => ({
      word: w.word,
      start: Math.max(0, num(w.start, 0)),
      end: Math.max(0, num(w.end, num(w.start, 0) + 0.1))
    }));

  const vsRaw = isPlainObject(raw.visualStyle) ? raw.visualStyle : {};
  const visualStyle = {
    hud: vsRaw.hud ?? false,
    captionsOverlay: enumOf(vsRaw.captionsOverlay, ['karaoke', 'minimal', 'none'], 'none', 'visualStyle.captionsOverlay'),
    vfx: vsRaw.vfx ?? true,
    wobble: vsRaw.wobble ?? true
  };

  let themeField;
  if (typeof raw.theme === 'string') {
    themeField = enumOf(raw.theme, THEME_PRESET_NAMES, 'whiteboard-pro', 'theme');
  } else if (isPlainObject(raw.theme)) {
    themeField = raw.theme;
  }

  return {
    version: 1,
    title: optStr(raw.title, 'Nhật Ký Bot MT5'),
    width: intInRange(raw.width, 256, 3840, 1920, 'width'),
    height: intInRange(raw.height, 256, 3840, 1080, 'height'),
    fps: intInRange(raw.fps, 15, 60, 30, 'fps'),
    ...(themeField !== undefined ? { theme: themeField } : {}),
    visualStyle,
    ...(typeof raw.hudLabel === 'string' && raw.hudLabel.trim() ? { hudLabel: raw.hudLabel.trim() } : {}),
    ...(typeof raw.channelBrand === 'string' && raw.channelBrand.trim() ? { channelBrand: raw.channelBrand.trim() } : {}),
    ...(typeof raw.disclaimer === 'string' ? { disclaimer: raw.disclaimer } : {}),
    ...(typeof raw.publishTitle === 'string' && raw.publishTitle.trim() ? { publishTitle: raw.publishTitle.trim() } : {}),
    ...(typeof raw.publishDescription === 'string' && raw.publishDescription.trim() ? { publishDescription: raw.publishDescription.trim() } : {}),
    ...(typeof raw.publishSummary === 'string' && raw.publishSummary.trim() ? { publishSummary: raw.publishSummary.trim() } : {}),
    ...(typeof raw.telegramChannelUrl === 'string' && raw.telegramChannelUrl.trim() ? { telegramChannelUrl: raw.telegramChannelUrl.trim() } : {}),
    ...(Array.isArray(raw.hashtags) ? { hashtags: raw.hashtags.map(h => String(h).trim()).filter(Boolean) } : {}),
    ...(isPlainObject(raw.thumbnail) ? { thumbnail: raw.thumbnail } : {}),
    ...(isPlainObject(raw.accountTimeline) ? { accountTimeline: raw.accountTimeline } : {}),
    ...(isPlainObject(raw.audioCues) ? { audioCues: raw.audioCues } : {}),
    voice: {
      ...(voiceRaw.script ? { script: String(voiceRaw.script) } : {}),
      path: optStr(voiceRaw.path, 'audio/narration.wav'),
      wordsPath: optStr(voiceRaw.wordsPath, 'audio/words.json'),
      provider: 'vieneu',
      voiceId: optStr(voiceRaw.voiceId, 'Hải Đăng'),
      ...(voiceRaw.refAudio ? { refAudio: String(voiceRaw.refAudio) } : {}),
      ...(voiceRaw.refText ? { refText: String(voiceRaw.refText) } : {}),
      lead: clampNum(voiceRaw.lead, 0, 5, 0.15, 'voice.lead'),
      tail: clampNum(voiceRaw.tail, 0, 5, 0.35, 'voice.tail')
    },
    handConfig: {
      style: enumOf(handRaw.style, ['illustrated', 'none'], 'illustrated', 'handConfig.style'),
      scale: posNum(handRaw.scale, 0.92, 'handConfig.scale'),
      parkOffscreen: handRaw.parkOffscreen ?? true
    },
    ...(bgm ? { bgm } : {}),
    ...(raw.resources !== undefined ? { resources: parseResourceConfig(raw.resources, 'project.resources') } : {}),
    captions,
    ...(captionWords.length ? { captionWords } : {}),
    sfx,
    shots
  };
}

/**
 * Giải quyết đường dẫn asset cục bộ hoặc @assets/...
 */
export function resolveAssetPath(projectBase, rawPath) {
  if (!rawPath || typeof rawPath !== 'string') throw new Error('Đường dẫn asset không hợp lệ');
  if (/^(?:https?:|data:|file:)/i.test(rawPath)) {
    throw new Error(`Chỉ chấp nhận file nội bộ trên ổ đĩa, không nhận URL trực tiếp: ${rawPath}`);
  }
  let target;
  if (rawPath.startsWith('@assets/')) {
    target = path.resolve(ASSETS_DIR, rawPath.slice(8));
    if (!isSubPath(ASSETS_DIR, target)) throw new Error('Đường dẫn @assets vượt khỏi thư mục cho phép');
  } else {
    target = path.resolve(projectBase, rawPath);
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error(`Không tìm thấy file: ${rawPath} (đã tìm tại ${target})`);
  }
  return target;
}

export function getDesignPlane(width, height) {
  const aspect = width / height;
  const isTallPortrait = aspect < 0.72;
  const isFeed45 = aspect >= 0.72 && aspect < 0.92;
  const isSquare = aspect >= 0.92 && aspect <= 1.08;
  const isCompactVertical = isSquare || isFeed45;
  return {
    width: 1280,
    height: (1280 * height) / width,
    // Giữ tương thích ngược: isPortrait đại diện cho khung dọc cao 9:16 (Shorts/Reels)
    isPortrait: isTallPortrait,
    isTallPortrait,
    isFeed45,
    isSquare,
    isCompactVertical,
    ratioKind: isTallPortrait ? '9:16' : (isFeed45 ? '4:5' : (isSquare ? '1:1' : '16:9'))
  };
}

export function resolveTheme(manifest) {
  return resolveThemePreset(manifest?.theme);
}

/**
 * Đọc và kiểm tra toàn diện file project.json
 */
export function loadAndValidateProject(projectFile, { maxSeconds, requireAudio = true } = {}) {
  const resolvedFile = path.resolve(projectFile);
  if (!fs.existsSync(resolvedFile)) throw new Error(`Không tìm thấy project.json tại: ${resolvedFile}`);
  const baseDir = path.dirname(resolvedFile);
  const raw = JSON.parse(fs.readFileSync(resolvedFile, 'utf8'));
  const parsed = parseProjectManifest(raw);

  if (parsed.width % 2 !== 0 || parsed.height % 2 !== 0) {
    throw new Error(`Kích thước video (${parsed.width}x${parsed.height}) phải là số chẵn để mã hóa H.264`);
  }

  let voicePath = null;
  let voiceDuration = 0;
  const candidateVoice = path.resolve(baseDir, parsed.voice.path);
  if (fs.existsSync(candidateVoice)) {
    voicePath = candidateVoice;
    const info = probeMedia(voicePath);
    const hasAudio = info.streams?.some(s => s.codec_type === 'audio');
    if (!hasAudio) throw new Error(`File giọng đọc không chứa luồng âm thanh: ${voicePath}`);
    voiceDuration = Number(info.format?.duration || 0);
  } else if (requireAudio) {
    throw new Error(`Chưa có file giọng đọc '${parsed.voice.path}'. Hãy chạy lệnh 'npm run tts -- "${resolvedFile}"' trước.`);
  }

  const shotMaxEnd = parsed.shots.length ? Math.max(...parsed.shots.map(s => s.end)) : 10;
  const totalDuration = voiceDuration > 0
    ? voiceDuration + (parsed.voice.lead || 0) + (parsed.voice.tail || 0)
    : shotMaxEnd;

  const rangeEnd = maxSeconds ? Math.min(totalDuration, maxSeconds) : totalDuration;

  const activeShots = maxSeconds
    ? parsed.shots.filter(s => s.start < rangeEnd)
    : parsed.shots;

  if (requireAudio && !activeShots.length) {
    throw new Error('Dự án chưa có phân cảnh (shots) nào trong khoảng thời gian render.');
  }

  let cursor = 0;
  const referencedAssets = new Set();
  if (voicePath) referencedAssets.add(voicePath);

  for (const [idx, shot] of activeShots.entries()) {
    if (Math.abs(shot.start - cursor) > 0.05) {
      throw new Error(`Shot #${idx + 1} (${shot.id || shot.name || ''}): bắt đầu tại ${shot.start}s nhưng cảnh trước kết thúc tại ${cursor.toFixed(2)}s (bị hở hoặc chồng lấp).`);
    }
    if (shot.end <= shot.start) {
      throw new Error(`Shot #${idx + 1}: thời gian kết thúc (${shot.end}s) phải lớn hơn bắt đầu (${shot.start}s).`);
    }
    cursor = shot.end;

    for (const layer of shot.layers) {
      if (layer.type === 'sketch_image') {
        referencedAssets.add(resolveAssetPath(baseDir, layer.path));
      }
    }
  }

  const theme = resolveTheme(parsed);
  const plane = getDesignPlane(parsed.width, parsed.height);

  return {
    ...parsed,
    file: resolvedFile,
    baseDir,
    theme,
    plane,
    voicePath,
    voiceDuration,
    totalDuration,
    rangeEnd,
    shots: activeShots,
    referencedAssets: [...referencedAssets]
  };
}
