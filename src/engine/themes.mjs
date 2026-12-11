/**
 * Hệ thống 3 Theme thẩm mỹ hiện đại + nền bảng trắng cổ điển cho MT5 Video Studio
 */

export const THEME_PRESETS = Object.freeze({
  'whiteboard-pro': Object.freeze({
    id: 'whiteboard-pro',
    name: 'Whiteboard Pro',
    isDark: false,
    background: '#FAF8F3',
    ink: '#1E1C1A',
    muted: '#64748B',
    accent: '#D9381E',
    secondary: '#1D6F42',
    green: '#15803D',
    greenSoft: 'rgba(34, 197, 94, 0.14)',
    bull: '#22C55E',
    red: '#DC2626',
    redSoft: 'rgba(239, 68, 68, 0.13)',
    bear: '#EF4444',
    amber: '#D97706',
    sky: '#0284C7',
    cardBg: '#FFFFFF',
    cardBorder: '#1E1C1A',
    gridLine: '#CBD5E1',
    gridDot: 'rgba(148, 163, 184, 0.30)',
    highlight: 'rgba(250, 204, 21, 0.42)',
    captionBg: 'rgba(15, 23, 42, 0.86)',
    captionText: '#F8FAFC',
    captionActive: '#FACC15',
    paperTexture: true,
    dotGrid: true,
    vignette: true,
    roughBorder: true
  }),
  'editorial-warm': Object.freeze({
    id: 'editorial-warm',
    name: 'Editorial Warm',
    isDark: false,
    background: '#F4EFE6',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#B91C1C',
    secondary: '#166534',
    green: '#166534',
    greenSoft: 'rgba(22, 163, 74, 0.14)',
    bull: '#16A34A',
    red: '#B91C1C',
    redSoft: 'rgba(220, 38, 38, 0.13)',
    bear: '#DC2626',
    amber: '#B45309',
    sky: '#0369A1',
    cardBg: '#FFFDF9',
    cardBorder: '#292524',
    gridLine: '#D6D3D1',
    gridDot: 'rgba(120, 113, 108, 0.22)',
    highlight: 'rgba(251, 146, 60, 0.36)',
    captionBg: 'rgba(28, 25, 23, 0.90)',
    captionText: '#FAF7F2',
    captionActive: '#FB923C',
    paperTexture: true,
    dotGrid: true,
    vignette: true,
    roughBorder: true
  }),
  'midnight-capital': Object.freeze({
    id: 'midnight-capital',
    name: 'Midnight Capital',
    isDark: true,
    background: '#080D19',
    ink: '#F3F5F8',
    muted: '#8F9BB3',
    accent: '#D6B36A',
    secondary: '#27D17F',
    green: '#27D17F',
    greenSoft: 'rgba(39, 209, 127, 0.14)',
    bull: '#27D17F',
    red: '#FF4D62',
    redSoft: 'rgba(255, 77, 98, 0.14)',
    bear: '#FF4D62',
    amber: '#E8C167',
    sky: '#D6B36A',
    cardBg: 'rgba(13, 19, 31, 0.78)',
    cardBorder: 'rgba(243, 245, 248, 0.14)',
    gridLine: 'rgba(243, 245, 248, 0.06)',
    gridDot: 'rgba(243, 245, 248, 0.0)',
    highlight: 'rgba(214, 179, 106, 0.24)',
    captionBg: 'rgba(7, 11, 19, 0.92)',
    captionText: '#F3F5F8',
    captionActive: '#E8C167',
    paperTexture: false,
    dotGrid: false,
    vignette: true,
    roughBorder: false
  }),
  'dark-fintech': Object.freeze({
    id: 'dark-fintech',
    name: 'Dark Fintech',
    isDark: true,
    background: '#0B1120',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#F87171',
    secondary: '#4ADE80',
    green: '#4ADE80',
    greenSoft: 'rgba(74, 222, 128, 0.14)',
    bull: '#22C55E',
    red: '#F87171',
    redSoft: 'rgba(248, 113, 113, 0.14)',
    bear: '#EF4444',
    amber: '#FBBF24',
    sky: '#38BDF8',
    cardBg: 'rgba(30, 41, 59, 0.86)',
    cardBorder: 'rgba(148, 163, 184, 0.34)',
    gridLine: 'rgba(148, 163, 184, 0.18)',
    gridDot: 'rgba(148, 163, 184, 0.16)',
    highlight: 'rgba(56, 189, 248, 0.28)',
    captionBg: 'rgba(2, 6, 23, 0.90)',
    captionText: '#E2E8F0',
    captionActive: '#38BDF8',
    paperTexture: false,
    dotGrid: true,
    vignette: true,
    roughBorder: false
  }),
  'whiteboard-classic': Object.freeze({
    id: 'whiteboard-classic',
    name: 'Whiteboard Classic',
    isDark: false,
    background: '#FAF8F3',
    ink: '#1E1C1A',
    muted: '#64748B',
    accent: '#D9381E',
    secondary: '#1D6F42',
    green: '#15803D',
    greenSoft: 'rgba(34, 197, 94, 0.12)',
    bull: '#22C55E',
    red: '#DC2626',
    redSoft: 'rgba(239, 68, 68, 0.11)',
    bear: '#EF4444',
    amber: '#D97706',
    sky: '#0284C7',
    cardBg: '#FFFFFF',
    cardBorder: '#1E1C1A',
    gridLine: '#CBD5E1',
    gridDot: 'rgba(148, 163, 184, 0.0)',
    highlight: 'rgba(250, 204, 21, 0.35)',
    captionBg: 'rgba(15, 23, 42, 0.85)',
    captionText: '#F8FAFC',
    captionActive: '#FACC15',
    paperTexture: true,
    dotGrid: false,
    vignette: false,
    roughBorder: false
  })
});

export const THEME_PRESET_NAMES = Object.freeze(Object.keys(THEME_PRESETS));

/**
 * Gộp preset theme + override tùy chỉnh từ project/episode manifest
 */
export function resolveThemePreset(themeInput) {
  if (typeof themeInput === 'string' && THEME_PRESETS[themeInput]) {
    return { ...THEME_PRESETS[themeInput] };
  }
  if (themeInput && typeof themeInput === 'object') {
    const presetName = typeof themeInput.preset === 'string' && THEME_PRESETS[themeInput.preset]
      ? themeInput.preset
      : (typeof themeInput.id === 'string' && THEME_PRESETS[themeInput.id] ? themeInput.id : 'whiteboard-pro');
    return { ...THEME_PRESETS[presetName], ...themeInput };
  }
  return { ...THEME_PRESETS['whiteboard-pro'] };
}

/**
 * Ánh xạ màu ngữ nghĩa (red/green/amber/sky/ink) theo theme đang chọn (sáng hay tối)
 */
export function resolveSemanticAccent(colorOrKey, theme) {
  const th = theme || THEME_PRESETS['whiteboard-pro'];
  if (!colorOrKey) return th.accent;
  switch (colorOrKey) {
    case 'green':
    case '#15803D':
    case '#166534':
    case '#1D6F42':
      return th.green;
    case 'red':
    case '#DC2626':
    case '#D9381E':
    case '#B91C1C':
      return th.red;
    case 'amber':
    case '#D97706':
    case '#B45309':
      return th.amber;
    case 'sky':
    case '#0284C7':
      return th.sky;
    case 'ink':
    case '#1E1C1A':
      return th.ink;
    case 'muted':
    case '#57534E':
    case '#64748B':
      return th.muted;
    default:
      return colorOrKey;
  }
}

/**
 * Vẽ nền bảng trắng / chấm bi / Dark Fintech ambient glow + texture giấy
 */
export function paintThemeBackground(ctx, plane, theme, paperTex = null, overrideBg = null) {
  const th = theme || THEME_PRESETS['whiteboard-pro'];
  const w = plane.width;
  const h = plane.height;

  ctx.fillStyle = overrideBg || th.background;
  ctx.fillRect(0, 0, w, h);

  if (th.isDark) {
    // Ánh sáng ambient dịu nhẹ kiểu TradingView / Fintech Pro
    const grad = ctx.createRadialGradient(w * 0.28, h * 0.22, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.11)');
    grad.addColorStop(0.5, 'rgba(34, 197, 94, 0.045)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (th.vignette) {
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.max(w, h) * 0.76);
    vig.addColorStop(0, 'rgba(255, 255, 255, 0)');
    vig.addColorStop(1, 'rgba(120, 100, 75, 0.075)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  if (paperTex && th.paperTexture && !th.isDark) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.drawImage(paperTex, 0, 0, w, h);
    ctx.restore();
  }

  if (th.dotGrid && th.gridDot) {
    ctx.save();
    ctx.fillStyle = th.gridDot;
    const step = 32;
    for (let y = 24; y < h; y += step) {
      for (let x = 24; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Họa tiết nét bút chì trang trí siêu nhẹ ở 4 góc bảng trắng để có chiều sâu thủ công (không rối mắt)
  if (!th.isDark && th.id === 'whiteboard-pro') {
    ctx.save();
    ctx.strokeStyle = th.ink;
    ctx.globalAlpha = 0.055;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    // Góc dưới trái: phác thảo 3 cây nến mini
    const bx = 26;
    const by = h - 42;
    for (const [ox, bh] of [[0, 18], [14, 28], [28, 22]]) {
      ctx.beginPath();
      ctx.moveTo(bx + ox + 4, by - bh - 6);
      ctx.lineTo(bx + ox + 4, by + 6);
      ctx.stroke();
      ctx.strokeRect(bx + ox, by - bh, 8, bh);
    }
    // Góc trên phải: phác thảo mũi tên tăng nhỏ
    const tx = w - 72;
    const ty = 64;
    ctx.beginPath();
    ctx.moveTo(tx, ty + 16);
    ctx.lineTo(tx + 14, ty + 6);
    ctx.lineTo(tx + 24, ty + 12);
    ctx.lineTo(tx + 42, ty - 6);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Vẽ thẻ nội dung nhiều lớp bóng mềm + viền vẽ tay sống (tùy theme)
 */
export function drawStyledCard(ctx, x, y, w, h, theme, {
  radius = 20,
  fill = null,
  border = null,
  strip = null,
  stripW = 10,
  lineWidth = 3.5,
  shadowBlur = 16,
  shadowAlpha = 0.11,
  rough = true,
  boil = 0,
  pseudoRand = null
} = {}) {
  const th = theme || THEME_PRESETS['whiteboard-pro'];
  const effFill = fill || th.cardBg;
  const effBorder = border || th.cardBorder;

  ctx.save();
  ctx.fillStyle = effFill;
  ctx.strokeStyle = effBorder;
  ctx.lineWidth = lineWidth;
  ctx.shadowColor = th.isDark ? 'rgba(0, 0, 0, 0.48)' : `rgba(15, 23, 42, ${shadowAlpha})`;
  ctx.shadowBlur = th.isDark ? Math.max(20, shadowBlur) : shadowBlur;
  ctx.shadowOffsetY = th.isDark ? 8 : 5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  if (strip) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
    ctx.fillStyle = strip;
    ctx.fillRect(x, y, stripW, h);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.stroke();

  if (rough && th.roughBorder && !th.isDark && pseudoRand) {
    const jx = (pseudoRand(boil + 11) - 0.5) * 1.9;
    const jy = (pseudoRand(boil + 23) - 0.5) * 1.9;
    ctx.save();
    ctx.globalAlpha *= 0.24;
    ctx.lineWidth = Math.max(1.5, lineWidth * 0.55);
    ctx.beginPath();
    ctx.roundRect(x + jx, y + jy, w, h, radius);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
