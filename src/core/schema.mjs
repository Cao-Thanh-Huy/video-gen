import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ASSETS_DIR, isSubPath, probeMedia } from './config.mjs';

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

export const STYLE_PRESETS = Object.freeze({
  'whiteboard': {
    label: 'Bảng Trắng Vẽ Tay (Web5Ngay / VideoScribe)',
    background: '#FAF8F3',
    ink: '#1E1C1A',
    accent: '#D9381E',
    secondary: '#1D6F42',
    grid: false,
    paperTexture: true,
    retroTv: 0,
    captionMode: 'none'
  },
  'warm-paper': {
    label: 'Giấy Ấm Kể Chuyện & Giải Thích (Mặc định)',
    background: '#F4F0E6',
    ink: '#1E1C1A',
    accent: '#D7372C',
    secondary: '#2563EB',
    grid: false,
    paperTexture: true,
    retroTv: 0,
    captionMode: 'karaoke-pop'
  },
  'minimal-grid': {
    label: 'Bảng Trắng Tối Giản (B1 Hand-drawn Grid)',
    background: '#FDFDFC',
    ink: '#20231F',
    accent: '#E11D48',
    secondary: '#0284C7',
    grid: true,
    paperTexture: false,
    retroTv: 0,
    captionMode: 'clean-stroke'
  },
  'chalkboard-dark': {
    label: 'Nền Tối Tương Phản Cao (Tâm Lý Học / Bí Ẩn)',
    background: '#111317',
    ink: '#F4F5F6',
    accent: '#F59E0B',
    secondary: '#38BDF8',
    grid: true,
    paperTexture: false,
    retroTv: 0,
    captionMode: 'karaoke-pop'
  },
  'retro-tv': {
    label: 'Tivi CRT Cổ Điển Đêm Khuya (B3)',
    background: '#121418',
    ink: '#E5E7EB',
    accent: '#EF4444',
    secondary: '#A3E635',
    grid: false,
    paperTexture: false,
    retroTv: 0.45,
    captionMode: 'clean-stroke'
  },
  'amber-noir': {
    label: 'Đêm Đô Thị Hổ Phách (Amber Noir)',
    background: '#18120E',
    ink: '#FDE68A',
    accent: '#F97316',
    secondary: '#FB923C',
    grid: false,
    paperTexture: false,
    retroTv: 0.2,
    captionMode: 'karaoke-pop'
  }
});

const KeyframeSchema = z.object({
  t: z.number().min(0),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().positive().optional(),
  h: z.number().positive().optional(),
  scale: z.number().positive().optional(),
  scaleX: z.number().optional(),
  scaleY: z.number().optional(),
  angle: z.number().optional(),
  alpha: z.number().min(0).max(1).optional(),
  progress: z.number().min(0).max(1).optional(),
  easing: z.enum(['linear', 'smooth', 'out', 'in', 'bounce']).optional()
});

const BaseLayerFields = {
  id: z.string().min(1).optional(),
  from: z.number().min(0).optional(),
  to: z.number().min(0).optional(),
  x: z.number().default(0),
  y: z.number().default(0),
  alpha: z.number().min(0).max(1).default(1),
  angle: z.number().default(0),
  scale: z.number().positive().default(1),
  scaleX: z.number().default(1),
  scaleY: z.number().default(1),
  pivotX: z.number().default(0),
  pivotY: z.number().default(0),
  keys: z.array(KeyframeSchema).optional()
};

const ImageLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.literal('image'),
  path: z.string().min(1),
  w: z.number().positive().default(240),
  h: z.number().positive().optional(),
  blendMode: z.enum(['source-over', 'multiply', 'screen']).default('source-over'),
  rounded: z.number().min(0).default(0),
  shadow: z.boolean().default(false)
});

const SketchImageLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.literal('sketch_image'),
  path: z.string().min(1),
  w: z.number().positive().default(460),
  h: z.number().positive().optional(),
  drawDuration: z.number().positive().default(2.8),
  colorReveal: z.enum(['brush', 'fade', 'none']).default('brush'),
  progress: z.number().min(0).max(1).optional()
});

const TextLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.literal('text'),
  text: z.string().min(1).max(500),
  font: z.enum(['sansBold', 'sans', 'hand', 'display', 'rounded']).default('hand'),
  size: z.number().positive().default(52),
  w: z.number().positive().default(900),
  color: z.string().optional(),
  align: z.enum(['left', 'center', 'right']).default('left'),
  boxColor: z.string().optional(),
  boxPadding: z.number().min(0).default(16),
  typewriter: z.boolean().default(false),
  handWrite: z.boolean().default(false),
  writeDuration: z.number().positive().default(1.2),
  progress: z.number().min(0).max(1).default(1)
});

const CalloutLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.literal('callout'),
  text: z.string().min(1).max(300),
  kind: z.enum(['speech', 'thought', 'alert']).default('speech'),
  tailDir: z.enum(['bottom-left', 'bottom-right', 'left', 'right', 'none']).default('bottom-left'),
  w: z.number().positive().default(340),
  size: z.number().positive().default(30),
  fill: z.string().default('#FFFFFF'),
  color: z.string().default('#1E1C1A')
});

const DrawStrokeLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.enum(['line', 'arrow', 'underline', 'circle_highlight']),
  points: z.array(z.tuple([z.number(), z.number()])).optional(),
  w: z.number().positive().default(220),
  h: z.number().positive().default(90),
  color: z.string().optional(),
  lineWidth: z.number().positive().default(6),
  progress: z.number().min(0).max(1).default(1)
});

const StatCardLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.literal('stat_card'),
  label: z.string().min(1),
  value: z.string().min(1),
  subtext: z.string().optional(),
  w: z.number().positive().default(320),
  h: z.number().positive().default(150),
  accentColor: z.string().optional(),
  progress: z.number().min(0).max(1).default(1)
});

const ShapeLayerSchema = z.object({
  ...BaseLayerFields,
  type: z.enum(['rect', 'ellipse', 'path']),
  w: z.number().positive().default(160),
  h: z.number().positive().default(100),
  radius: z.number().min(0).default(12),
  commands: z.array(z.array(z.union([z.string(), z.number()]))).optional(),
  fill: z.string().default('none'),
  stroke: z.string().default('#1E1C1A'),
  lineWidth: z.number().min(0).default(4),
  progress: z.number().min(0).max(1).default(1)
});

export const LayerSchema = z.lazy(() =>
  z.union([
    ImageLayerSchema,
    SketchImageLayerSchema,
    TextLayerSchema,
    CalloutLayerSchema,
    DrawStrokeLayerSchema,
    StatCardLayerSchema,
    ShapeLayerSchema,
    z.object({
      ...BaseLayerFields,
      type: z.literal('group'),
      children: z.array(LayerSchema).min(1)
    })
  ])
);

const WordTimingSchema = z.object({
  word: z.string().min(1),
  start: z.number().min(0),
  end: z.number().min(0),
  emphasis: z.boolean().optional()
});

const CaptionCueSchema = z.object({
  start: z.number().min(0),
  end: z.number().positive(),
  text: z.string().min(1),
  words: z.array(WordTimingSchema).optional()
});

const ShotSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  start: z.number().min(0),
  end: z.number().positive(),
  background: z.string().optional(),
  transition: z.enum(['cut', 'fade', 'flash', 'slide-left']).default('cut'),
  boardZone: z.object({
    x: z.number().default(0),
    y: z.number().default(0),
    zoom: z.number().positive().default(1)
  }).optional(),
  connectorFromPrev: z.boolean().default(false),
  camera: z.object({
    keys: z.array(z.object({
      t: z.number().min(0),
      x: z.number().default(0),
      y: z.number().default(0),
      zoom: z.number().positive().default(1),
      easing: z.enum(['linear', 'smooth', 'out']).default('smooth')
    })).optional()
  }).optional(),
  layers: z.array(LayerSchema).min(1)
});

export const ProjectManifestSchema = z.object({
  version: z.literal(1).default(1),
  mode: z.enum(['whiteboard', 'standard']).default('whiteboard'),
  title: z.string().default('Nhật Ký Bot MT5'),
  style: z.enum(['whiteboard', 'warm-paper', 'minimal-grid', 'chalkboard-dark', 'retro-tv', 'amber-noir']).default('whiteboard'),
  width: z.number().int().min(256).max(3840).default(1920),
  height: z.number().int().min(256).max(3840).default(1080),
  fps: z.number().int().min(15).max(60).default(30),
  theme: z.object({
    background: z.string().optional(),
    ink: z.string().optional(),
    accent: z.string().optional(),
    secondary: z.string().optional(),
    grid: z.boolean().optional(),
    paperTexture: z.boolean().optional(),
    retroTv: z.number().min(0).max(1).optional()
  }).optional(),
  voice: z.object({
    script: z.string().optional(),
    path: z.string().default('audio/narration.wav'),
    wordsPath: z.string().default('audio/words.json'),
    provider: z.enum(['vieneu', 'edge', 'gemini', 'external']).default('vieneu'),
    voiceId: z.string().default('Hải Đăng'),
    rate: z.string().default('-2%'),
    pitch: z.string().default('-3Hz'),
    refAudio: z.string().optional(),
    refText: z.string().optional(),
    lead: z.number().min(0).max(5).default(0.15),
    tail: z.number().min(0).max(5).default(0.35)
  }).default({}),
  handConfig: z.object({
    style: z.enum(['illustrated', 'none', 'legacy-vector']).default('illustrated'),
    scale: z.number().positive().default(0.92),
    parkOffscreen: z.boolean().default(true)
  }).default({}),
  captionConfig: z.object({
    mode: z.enum(['none', 'paper-label', 'karaoke-pop', 'clean-stroke']).optional(),
    font: z.enum(['sansBold', 'sans', 'hand', 'display', 'rounded']).default('sansBold'),
    size: z.number().min(22).max(84).default(44),
    maxLines: z.number().int().min(1).max(3).default(2),
    bottomMargin: z.number().min(16).max(600).optional(),
    highlightColor: z.string().optional()
  }).default({}),
  captions: z.array(CaptionCueSchema).default([]),
  shots: z.array(ShotSchema).default([]),
  sfx: z.array(z.object({
    time: z.number().min(0),
    kind: z.enum([
      'pop', 'tap', 'paper', 'chime', 'jingle', 'whoosh', 'swoosh', 'thud', 'ding', 'scribble', 'marker', 'riser',
      'tp-kaching', 'tp-chime', 'tp-fanfare', 'tp-bot',
      'sl-shield', 'sl-strings', 'sl-trombone', 'sl-alert',
      'file'
    ]),
    path: z.string().optional(),
    gain: z.number().min(0).max(1).default(0.18)
  })).default([]),
  bgm: z.object({
    procedural: z.enum(['warm-pad', 'acoustic-gentle', 'lofi-beat', 'none']).optional(),
    path: z.string().optional(),
    gain: z.number().min(0).max(1).default(0.50),
    ducking: z.boolean().default(true)
  }).optional()
});

const EpisodeZoneSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  heading: z.string().min(1),
  accent: z.enum(['red', 'green', 'amber', 'ink']).default('red'),
  narration: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  image: z.string().min(1),
  imageSide: z.enum(['left', 'right']).optional(),
  arrowToBadge: z.boolean().optional(),
  subhead: z.union([
    z.string().min(1),
    z.object({
      text: z.string().min(1),
      color: z.enum(['muted', 'red', 'green', 'ink']).default('muted')
    })
  ]).optional(),
  card: z.object({
    label: z.string().min(1),
    value: z.string().min(1),
    subtext: z.string().optional(),
    accent: z.enum(['red', 'green', 'amber']).optional()
  }).optional(),
  badge: z.object({
    text: z.string().min(1),
    color: z.enum(['red', 'green', 'amber']).optional(),
    style: z.enum(['circle', 'underline']).default('circle')
  }).optional(),
  callout: z.union([
    z.string().min(1),
    z.object({
      text: z.string().min(1),
      kind: z.enum(['alert', 'speech', 'thought']).default('alert')
    })
  ]).optional(),
  notes: z.array(z.string().min(1)).optional(),
  sfx: z.object({
    kind: z.enum([
      'tp-kaching', 'tp-chime', 'tp-fanfare', 'tp-bot',
      'sl-shield', 'sl-strings', 'sl-trombone', 'sl-alert'
    ]),
    matchPhrase: z.string().optional(),
    gain: z.number().min(0).max(1).optional()
  }).optional()
});

export const EpisodeSchema = z.object({
  version: z.literal(1).default(1),
  title: z.string().min(1).default('Nhật Ký Bot MT5'),
  template: z.enum(['daily', 'weekly', 'custom']).default('daily'),
  ratio: z.enum(['16:9', '9:16']).default('16:9'),
  fps: z.number().int().min(15).max(60).default(30),
  zoomOutAtEnd: z.boolean().default(true),
  hand: z.object({
    style: z.enum(['illustrated', 'none', 'legacy-vector']).default('illustrated'),
    scale: z.number().positive().default(0.92),
    parkOffscreen: z.boolean().default(true)
  }).default({}),
  voice: z.object({
    provider: z.enum(['vieneu', 'edge', 'gemini', 'external']).default('vieneu'),
    voiceId: z.string().default('Hải Đăng'),
    rate: z.string().optional(),
    pitch: z.string().optional(),
    refAudio: z.string().optional(),
    refText: z.string().optional(),
    lead: z.number().min(0).max(5).default(0.15),
    tail: z.number().min(0).max(5).optional()
  }).default({}),
  bgm: z.object({
    preset: z.enum(['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'warm-pad', 'acoustic-gentle', 'lofi-beat', 'none']).optional(),
    path: z.string().optional(),
    gain: z.number().min(0).max(1).default(0.50),
    ducking: z.boolean().default(true)
  }).default({ preset: 'B1', gain: 0.50, ducking: true }),
  captions: z.object({
    mode: z.enum(['none', 'paper-label', 'karaoke-pop', 'clean-stroke']).default('none')
  }).default({ mode: 'none' }),
  zones: z.array(EpisodeZoneSchema).min(1)
});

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
  return {
    width: 1280,
    height: (1280 * height) / width,
    isPortrait: height > width
  };
}

export function resolveTheme(manifest) {
  const base = STYLE_PRESETS[manifest.style] || STYLE_PRESETS['warm-paper'];
  return {
    ...base,
    ...(manifest.theme || {}),
    captionMode: manifest.captionConfig?.mode || base.captionMode
  };
}

export function* walkLayerTree(layers) {
  for (const layer of layers || []) {
    yield layer;
    if (layer.type === 'group' && Array.isArray(layer.children)) {
      yield* walkLayerTree(layer.children);
    }
  }
}

/**
 * Đọc và kiểm tra toàn diện file project.json
 */
export function loadAndValidateProject(projectFile, { maxSeconds, requireAudio = true } = {}) {
  const resolvedFile = path.resolve(projectFile);
  if (!fs.existsSync(resolvedFile)) throw new Error(`Không tìm thấy project.json tại: ${resolvedFile}`);
  const baseDir = path.dirname(resolvedFile);
  const raw = JSON.parse(fs.readFileSync(resolvedFile, 'utf8'));
  const parsed = ProjectManifestSchema.parse(raw);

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

  // Kiểm tra tính liên tục của các shots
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

    for (const layer of walkLayerTree(shot.layers)) {
      if (layer.type === 'image' || layer.type === 'sketch_image') {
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
