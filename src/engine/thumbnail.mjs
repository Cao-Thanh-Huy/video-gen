import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { ASSETS_DIR, FONT_CATALOG, resolveFontFile } from '../core/config.mjs';

export const THUMBNAIL_WIDTH = 1080;
export const THUMBNAIL_HEIGHT = 1920;

const W = THUMBNAIL_WIDTH;
const H = THUMBNAIL_HEIGHT;
const MONO_FAMILY = 'ThumbMonoBold';

let fontsReady = false;
let monoAvailable = false;
let cachedAvatarImg = undefined;
let cachedRobotImg = undefined;

function ensureFontsRegistered() {
  if (fontsReady) return;
  for (const role of Object.keys(FONT_CATALOG)) {
    try {
      const resolved = resolveFontFile(role);
      if (resolved?.path && fs.existsSync(resolved.path)) {
        GlobalFonts.registerFromPath(resolved.path, resolved.family);
      }
    } catch { /* ignore */ }
  }
  const monoCandidates = [
    path.join(ASSETS_DIR, 'fonts', 'JetBrainsMono-Bold.ttf'),
    'C:\\Windows\\Fonts\\consolab.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'
  ];
  for (const cand of monoCandidates) {
    if (fs.existsSync(cand)) {
      try {
        GlobalFonts.registerFromPath(cand, MONO_FAMILY);
        monoAvailable = true;
        break;
      } catch { /* ignore */ }
    }
  }
  fontsReady = true;
}

function getMonoFamily() {
  return monoAvailable ? MONO_FAMILY : FONT_CATALOG.sansBold.family;
}

async function loadDecodedImage(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const img = await loadImage(filePath);
    return img && img.width > 0 && img.height > 0 ? img : null;
  } catch {
    return null;
  }
}

function resolveMaybeRelative(rawPath, outPngPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.startsWith('@assets/')) {
    return path.resolve(ASSETS_DIR, rawPath.slice(8));
  }
  if (path.isAbsolute(rawPath)) return rawPath;
  if (outPngPath) {
    // outPngPath thường là projects/<slug>/output/thumbnail.png -> projectDir là thư mục cha của output/
    const outDir = path.dirname(outPngPath);
    const candidateFromProj = path.resolve(path.dirname(outDir), rawPath);
    if (fs.existsSync(candidateFromProj)) return candidateFromProj;
    const candidateFromOut = path.resolve(outDir, rawPath);
    if (fs.existsSync(candidateFromOut)) return candidateFromOut;
  }
  return path.resolve(rawPath);
}

async function getBrandAvatarImage(customPath, outPngPath) {
  if (customPath) {
    const custom = await loadDecodedImage(resolveMaybeRelative(customPath, outPngPath));
    if (custom) return custom;
  }
  if (cachedAvatarImg !== undefined) return cachedAvatarImg;
  const defaultPath = path.join(ASSETS_DIR, 'brand', 'page-avatar.jpg');
  cachedAvatarImg = await loadDecodedImage(defaultPath);
  return cachedAvatarImg;
}

async function getBrandRobotImage(customPath, outPngPath) {
  if (customPath) {
    const custom = await loadDecodedImage(resolveMaybeRelative(customPath, outPngPath));
    if (custom) return custom;
  }
  if (cachedRobotImg !== undefined) return cachedRobotImg;
  const defaultPath = path.join(ASSETS_DIR, 'brand', 'mt5-robot-3d.png');
  cachedRobotImg = await loadDecodedImage(defaultPath);
  return cachedRobotImg;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resetShadow(ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function fmtMoney(v, withSign = true) {
  const num = Number(v || 0);
  const abs = Math.abs(num).toFixed(2);
  if (!withSign) return `$${abs}`;
  return `${num >= 0 ? '+' : '-'}$${abs}`;
}

function fmtNumComma(v, decimals = 2) {
  const num = Number(v || 0);
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function fmtPrice(v, digits = 2) {
  const d = Math.max(0, Math.min(4, digits));
  const num = Number(v || 0);
  if (Math.abs(num) >= 1000) {
    return num.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: Math.min(d, 2) });
  }
  return num.toFixed(d);
}

function collectEpisodeTrades(project) {
  const seen = new Set();
  const trades = [];
  for (const shot of project.shots || []) {
    for (const layer of shot.layers || []) {
      if (layer.type === 'live_candlestick' && layer.trade) {
        const key = layer.trade.tradeNo ?? `${layer.trade.symbol}_${layer.trade.entryPrice}_${trades.length}`;
        if (!seen.has(key)) {
          seen.add(key);
          trades.push(layer.trade);
        }
      }
    }
  }
  return trades;
}

function pickHeroTrade(trades, heroTradeNo) {
  if (!trades.length) return null;
  if (heroTradeNo) {
    const exact = trades.find(t => Number(t.tradeNo) === Number(heroTradeNo));
    if (exact) return exact;
  }
  return [...trades].sort((a, b) => {
    const score = (t) => {
      const isWin = Number(t.netProfit || 0) >= 0;
      const maeBonus = isWin && Number(t.maePips || 0) > 0 ? 10 : 0;
      return maeBonus + Math.abs(Number(t.rMultiple || 0));
    };
    return score(b) - score(a);
  })[0];
}

function splitHeadline(rawLine1) {
  const clean = String(rawLine1 || '').trim().toUpperCase();
  if (!clean) return { top: 'THỰC CHIẾN', main: 'MT5' };
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { top: 'NHẬT KÝ', main: parts[0] };
  if (parts.length === 2) return { top: parts[0], main: parts[1] };
  const last = parts.at(-1);
  if (last.length <= 2 && parts.length >= 3) {
    return { top: parts.slice(0, -2).join(' '), main: parts.slice(-2).join(' ') };
  }
  return { top: parts.slice(0, -1).join(' '), main: last };
}

function inferEpisodeTag(project, thumbCfg, outPngPath, progressStr) {
  if (thumbCfg.episodeTag) return String(thumbCfg.episodeTag).trim().toUpperCase();
  if (thumbCfg.episodeNo) return `TẬP ${Number(thumbCfg.episodeNo)}`;
  const sources = [String(project.publishTitle || ''), String(project.title || ''), String(outPngPath || '')];
  for (const src of sources) {
    const m = src.match(/t[aậ]p[\s\-_]*0*(\d+)/i);
    if (m) return `TẬP ${Number(m[1])}`;
  }
  if (progressStr) return progressStr;
  return 'TẬP 1';
}

function inferProgressStr(project, thumbCfg, trades, events) {
  if (thumbCfg.progress) return String(thumbCfg.progress).trim();
  const sources = [String(project.hudLabel || ''), String(thumbCfg.badge || ''), String(project.title || '')];
  for (const s of sources) {
    const m = s.match(/(\d{1,3})\s*\/\s*(\d{2,3})/);
    if (m) return `${String(m[1]).padStart(3, '0')}/${m[2]}`;
  }
  const n = events.length || trades.length;
  if (n > 0) return `${String(n).padStart(3, '0')}/100`;
  return 'LIVE';
}

function inferCapitalStr(project, thumbCfg, initBal) {
  if (thumbCfg.capital) return String(thumbCfg.capital).trim();
  const sources = [String(thumbCfg.badge || ''), String(project.publishTitle || ''), String(project.title || '')];
  for (const s of sources) {
    const m = s.match(/\$[\d,]+/);
    if (m) return m[0];
  }
  const rounded = Math.round(Number(initBal || 1000) / 10) * 10;
  return `$${rounded.toLocaleString('en-US')}`;
}

function drawCenteredSegments(ctx, segments, cx, cy, font, maxWidth = undefined) {
  ctx.save();
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let totalW = 0;
  const widths = segments.map((seg) => {
    const w = ctx.measureText(seg.text).width;
    totalW += w;
    return w;
  });
  const scale = maxWidth && totalW > maxWidth ? maxWidth / totalW : 1;
  ctx.translate(cx, cy);
  if (scale < 1) ctx.scale(scale, 1);
  let x = -totalW / 2;
  segments.forEach((seg, idx) => {
    if (seg.stroke) {
      ctx.strokeStyle = seg.stroke;
      ctx.lineWidth = seg.strokeWidth || 5;
      ctx.strokeText(seg.text, x, 0);
    }
    ctx.fillStyle = seg.color;
    ctx.fillText(seg.text, x, 0);
    x += widths[idx];
  });
  ctx.restore();
}

function drawDarkStudioBase(ctx, { accentColor = '#EF4444', secondaryColor = '#76B900', seed = 101 } = {}) {
  const rand = mulberry32(seed);

  const bg = ctx.createRadialGradient(W * 0.52, H * 0.36, 40, W * 0.5, H * 0.5, H * 0.72);
  bg.addColorStop(0, '#101B32');
  bg.addColorStop(0.45, '#070B14');
  bg.addColorStop(1, '#020408');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Atmospheric accent glows behind headlines & bottom corners
  const glows = [
    { x: W * 0.18, y: H * 0.11, r: 340, c: 'rgba(248, 208, 96, 0.30)' },
    { x: W * 0.76, y: H * 0.16, r: 420, c: `${secondaryColor}33` },
    { x: W * 0.52, y: H * 0.56, r: 500, c: `${secondaryColor}28` },
    { x: W * 0.45, y: H * 0.74, r: 440, c: `${accentColor}2A` },
    { x: W * 0.88, y: H * 0.90, r: 400, c: 'rgba(245, 185, 65, 0.22)' }
  ];
  for (const g of glows) {
    const grd = ctx.createRadialGradient(g.x, g.y, 12, g.x, g.y, g.r);
    grd.addColorStop(0, g.c);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle vertical trading chart gridlines
  ctx.strokeStyle = 'rgba(229, 198, 135, 0.036)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Golden dust bokeh sparks
  for (let i = 0; i < 72; i++) {
    const px = rand() * W;
    const py = rand() * H;
    const pr = 1.0 + rand() * 2.6;
    const alpha = 0.09 + rand() * 0.28;
    ctx.fillStyle = rand() > 0.3 ? `rgba(248, 224, 148, ${alpha})` : `rgba(52, 211, 153, ${alpha * 0.9})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBackgroundCandles(ctx, { opacity = 0.42, seed = 42, trend = 1 } = {}) {
  const rand = mulberry32(seed);
  ctx.save();
  // Hai dải nến Nhật phát sáng chạy dọc xuyên nền poster 9:16
  const bands = [
    { yBase: 360, amp: 145, count: 28, op: opacity },
    { yBase: 990, amp: 165, count: 30, op: opacity * 0.82 },
    { yBase: 1520, amp: 120, count: 26, op: opacity * 0.65 }
  ];
  for (const band of bands) {
    const stepX = (W + 40) / band.count;
    let y = band.yBase + (rand() - 0.5) * 60;
    for (let i = 0; i < band.count; i++) {
      const move = (rand() - 0.47 + trend * 0.08) * 74;
      const o = y;
      const c = Math.max(band.yBase - band.amp, Math.min(band.yBase + band.amp, o - move));
      const h = Math.min(o, c) - (14 + rand() * 44);
      const l = Math.max(o, c) + (14 + rand() * 44);
      y = c;
      const x = i * stepX + 12;
      const bull = c < o;
      const col = bull ? '#10B981' : '#EF4444';

      ctx.globalAlpha = band.op * (0.5 + rand() * 0.5);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x, l);
      ctx.stroke();

      ctx.fillStyle = col;
      const top = Math.min(o, c);
      const bh = Math.max(10, Math.abs(c - o));
      ctx.shadowColor = col;
      ctx.shadowBlur = 16;
      ctx.fillRect(x - 7, top, 14, bh);
    }
  }
  ctx.restore();
}

function drawHeroBackgroundImage(ctx, heroBgImg) {
  if (!heroBgImg) return;
  ctx.save();
  const scale = Math.max(W / heroBgImg.width, H / heroBgImg.height);
  const dw = heroBgImg.width * scale;
  const dh = heroBgImg.height * scale;
  ctx.drawImage(heroBgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);

  // Scrim tối có chủ đích ở dải giữa (y=460..1460) & vùng chân trang để chữ Việt & bảng MT5 nổi bật tuyệt đối
  const midScrim = ctx.createLinearGradient(0, 390, 0, 1520);
  midScrim.addColorStop(0, 'rgba(5, 8, 16, 0.05)');
  midScrim.addColorStop(0.16, 'rgba(5, 8, 16, 0.56)');
  midScrim.addColorStop(0.50, 'rgba(5, 8, 16, 0.68)');
  midScrim.addColorStop(0.84, 'rgba(5, 8, 16, 0.52)');
  midScrim.addColorStop(1, 'rgba(5, 8, 16, 0.12)');
  ctx.fillStyle = midScrim;
  ctx.fillRect(0, 390, W, 1130);

  // Làm dịu nhẹ góc trên trái cho logo tròn tỏa sáng
  const tlVig = ctx.createRadialGradient(188, 194, 40, 188, 194, 290);
  tlVig.addColorStop(0, 'rgba(4, 7, 14, 0.48)');
  tlVig.addColorStop(1, 'rgba(4, 7, 14, 0)');
  ctx.fillStyle = tlVig;
  ctx.fillRect(0, 0, 520, 480);

  // Làm tối chân trang 3 cột cho chữ trắng sắc nét
  const botScrim = ctx.createLinearGradient(0, H - 230, 0, H);
  botScrim.addColorStop(0, 'rgba(4, 7, 14, 0)');
  botScrim.addColorStop(0.52, 'rgba(4, 7, 14, 0.84)');
  botScrim.addColorStop(1, 'rgba(2, 4, 9, 0.98)');
  ctx.fillStyle = botScrim;
  ctx.fillRect(0, H - 230, W, 230);
  ctx.restore();
}

function drawFeatheredRobotOverlay(ctx, robotImg) {
  if (!robotImg) return;
  // Ghép Robot 3D MT5 góc dưới phải gọn bên phải bảng MT5 Terminal & dưới dải PnL (không đè chữ)
  const rw = 430;
  const rh = 445;
  const off = createCanvas(rw, rh);
  const octx = off.getContext('2d');
  const scale = Math.max(rw / robotImg.width, rh / robotImg.height);
  const dw = robotImg.width * scale;
  const dh = robotImg.height * scale;
  octx.drawImage(robotImg, (rw - dw) / 2, (rh - dh) / 2, dw, dh);

  octx.globalCompositeOperation = 'destination-in';
  const maskX = octx.createLinearGradient(0, 0, rw, 0);
  maskX.addColorStop(0, 'rgba(0,0,0,0)');
  maskX.addColorStop(0.18, 'rgba(0,0,0,0.90)');
  maskX.addColorStop(0.32, 'rgba(0,0,0,1)');
  maskX.addColorStop(1, 'rgba(0,0,0,1)');
  octx.fillStyle = maskX;
  octx.fillRect(0, 0, rw, rh);

  const maskY = octx.createLinearGradient(0, 0, 0, rh);
  maskY.addColorStop(0, 'rgba(0,0,0,0)');
  maskY.addColorStop(0.14, 'rgba(0,0,0,0.92)');
  maskY.addColorStop(0.28, 'rgba(0,0,0,1)');
  maskY.addColorStop(1, 'rgba(0,0,0,1)');
  octx.fillStyle = maskY;
  octx.fillRect(0, 0, rw, rh);

  ctx.save();
  ctx.drawImage(off, W - rw + 16, H - rh - 102);
  ctx.restore();
}

function drawAvatarBadge(ctx, avatarImg, cx, cy, r = 140) {
  ctx.save();
  // Quầng sáng vàng kim mạnh bao quanh logo tròn góc trên trái
  const halo = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.42);
  halo.addColorStop(0, 'rgba(255, 224, 118, 0.65)');
  halo.addColorStop(0.45, 'rgba(245, 185, 65, 0.25)');
  halo.addColorStop(1, 'rgba(245, 185, 65, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = 'rgba(250, 208, 92, 0.90)';
  ctx.shadowBlur = 34;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.fillStyle = '#070B13';
  ctx.fill();
  resetShadow(ctx);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    const crop = 0.042;
    const sw = avatarImg.width * (1 - crop * 2);
    const sh = avatarImg.height * (1 - crop * 2);
    ctx.drawImage(
      avatarImg,
      avatarImg.width * crop,
      avatarImg.height * crop,
      sw,
      sh,
      cx - r,
      cy - r,
      r * 2,
      r * 2
    );
  } else {
    const fb = ctx.createRadialGradient(cx, cy - 18, 12, cx, cy, r);
    fb.addColorStop(0, '#1B253A');
    fb.addColorStop(1, '#060A12');
    ctx.fillStyle = fb;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 44px "${FONT_CATALOG.sansBold.family}"`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Trading', cx, cy - 10);
    ctx.font = `600 18px "${FONT_CATALOG.sans.family}"`;
    ctx.fillStyle = '#E5C687';
    ctx.fillText('Learn From Every Trade', cx, cy + 32);
  }
  ctx.restore();

  const ringGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  ringGrad.addColorStop(0, '#FFF7D6');
  ringGrad.addColorStop(0.32, '#F0C860');
  ringGrad.addColorStop(0.68, '#B07D22');
  ringGrad.addColorStop(1, '#FCE7A2');
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.80)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, Math.PI * 1.12, Math.PI * 1.42);
  ctx.stroke();
  ctx.restore();
}

function drawBrushBanner(ctx, x, y, w, h, {
  angle = -0.04,
  colors = ['#FFE84D', '#F59E0B'],
  shadow = 'rgba(0,0,0,0.78)',
  seed = 7
} = {}) {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);

  const hw = w / 2;
  const hh = h / 2;
  const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
  g.addColorStop(0, colors[0]);
  g.addColorStop(1, colors[1]);

  ctx.save();
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-hw + 12, -hh + 4);
  for (let i = 1; i <= 22; i++) {
    const px = -hw + 12 + (i / 22) * (w - 24);
    const py = -hh + (rand() - 0.5) * 7;
    ctx.lineTo(px, py);
  }
  ctx.lineTo(hw - 10, hh - 3);
  for (let i = 22; i >= 0; i--) {
    const px = -hw + 12 + (i / 22) * (w - 24);
    const py = hh + (rand() - 0.5) * 7;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  resetShadow(ctx);

  const strips = Math.max(18, Math.round(h / 5));
  for (let i = 0; i < strips; i++) {
    const sy = -hh + (i / strips) * h;
    const sh = (h / strips) * (0.65 + rand() * 0.8);
    const extL = 10 + Math.pow(rand(), 1.35) * 48;
    const extR = 10 + Math.pow(rand(), 1.35) * 52;
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.72 + rand() * 0.28;
    ctx.beginPath();
    ctx.roundRect(-hw - extL, sy, extL + 30, sh, sh / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(hw - 30, sy, extR + 30, sh, sh / 2);
    ctx.fill();

    if (rand() > 0.58) {
      ctx.beginPath();
      ctx.roundRect(hw + extR + 6 + rand() * 14, sy, 8 + rand() * 18, Math.max(2.5, sh * 0.55), 2);
      ctx.fill();
    }
    if (rand() > 0.62) {
      ctx.beginPath();
      ctx.roundRect(-hw - extL - 18 - rand() * 14, sy, 8 + rand() * 16, Math.max(2.5, sh * 0.55), 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(-hw + 18, -hh + 6, w - 36, h * 0.22, 8);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

function draw3DText(ctx, text, x, y, {
  font,
  align = 'center',
  skewX = -0.12,
  angle = -0.025,
  depth = 10,
  topColor = '#FFFFFF',
  midColor = '#E2E8F0',
  botColor = '#94A3B8',
  sideColor = '#0A0F1A',
  strokeColor = '#05080F',
  strokeWidth = 11,
  glowColor = null,
  glowBlur = 32,
  maxWidth = undefined
} = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.transform(1, 0, skewX, 1, 0, 0);
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const pxMatch = /(\d+)px/.exec(font);
  const fSize = pxMatch ? Number(pxMatch[1]) : 96;

  if (glowColor) {
    ctx.save();
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = glowBlur;
    ctx.fillStyle = glowColor;
    ctx.fillText(text, 0, 0, maxWidth);
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = depth + 8;
  ctx.fillStyle = '#000000';
  ctx.fillText(text, 0, 0, maxWidth);
  ctx.restore();

  for (let d = depth; d >= 1; d--) {
    ctx.fillStyle = sideColor;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;
    ctx.strokeText(text, d * 0.48, d * 1.08, maxWidth);
    ctx.fillText(text, d * 0.48, d * 1.08, maxWidth);
  }

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.strokeText(text, 0, 0, maxWidth);

  const g = ctx.createLinearGradient(0, -fSize * 0.52, 0, fSize * 0.48);
  g.addColorStop(0, topColor);
  g.addColorStop(0.36, topColor);
  g.addColorStop(0.56, midColor);
  g.addColorStop(1, botColor);
  ctx.fillStyle = g;
  ctx.fillText(text, 0, 0, maxWidth);

  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.strokeText(text, 0, -1.5, maxWidth);
  ctx.restore();

  ctx.restore();
}

function drawSweepingNeonArrow(ctx, { x = 880, y = 980, color = '#76B900', bright = '#C6FF4D', up = true } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = color;
  ctx.shadowBlur = 32;
  const grad = ctx.createLinearGradient(-110, up ? 140 : -140, 110, up ? -160 : 160);
  grad.addColorStop(0, `${color}22`);
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, bright);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (up) {
    ctx.moveTo(-110, 145);
    ctx.quadraticCurveTo(28, 70, 96, -130);
  } else {
    ctx.moveTo(-110, -145);
    ctx.quadraticCurveTo(28, -70, 96, 130);
  }
  ctx.stroke();

  // Đầu mũi tên sắc bén
  ctx.fillStyle = bright;
  ctx.beginPath();
  if (up) {
    ctx.moveTo(116, -172);
    ctx.lineTo(44, -124);
    ctx.lineTo(128, -94);
  } else {
    ctx.moveTo(116, 172);
    ctx.lineTo(44, 124);
    ctx.lineTo(128, 94);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRippedBreakingNews(ctx, {
  x, y, w, h, angle = 0.085,
  tag = 'BREAKING NEWS',
  headline = 'NVIDIA +30%',
  sub = 'CEO Trở Lại · Sóng Lớn',
  accentBar = '#76B900',
  isNvidia = false,
  isWin = false,
  newsImg = null,
  seed = 77
}) {
  const bold = FONT_CATALOG.sansBold.family;
  const rand = mulberry32(seed);

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  const ox = -w / 2;
  const oy = -h / 2;

  // Vẽ viền giấy rách tự nhiên giống tờ báo xé trong ảnh mẫu
  const buildRippedPath = () => {
    ctx.beginPath();
    ctx.moveTo(ox, oy + 6);
    for (let i = 1; i <= 18; i++) {
      ctx.lineTo(ox + (i / 18) * w, oy + (rand() - 0.4) * 10);
    }
    for (let i = 1; i <= 12; i++) {
      ctx.lineTo(ox + w + (rand() - 0.5) * 9, oy + (i / 12) * h);
    }
    for (let i = 18; i >= 0; i--) {
      ctx.lineTo(ox + (i / 18) * w, oy + h + (rand() - 0.5) * 10);
    }
    for (let i = 12; i >= 1; i--) {
      ctx.lineTo(ox + (rand() - 0.5) * 9, oy + (i / 12) * h);
    }
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 14;
  const paper = ctx.createLinearGradient(ox, oy, ox + w, oy + h);
  paper.addColorStop(0, '#F8FAFC');
  paper.addColorStop(0.55, '#E2E8F0');
  paper.addColorStop(1, '#94A3B8');
  ctx.fillStyle = paper;
  buildRippedPath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  buildRippedPath();
  ctx.clip();

  if (newsImg) {
    const scale = Math.max(w / newsImg.width, h / newsImg.height);
    const dw = newsImg.width * scale;
    const dh = newsImg.height * scale;
    ctx.drawImage(newsImg, ox + (w - dw) / 2, oy + (h - dh) / 2, dw, dh);
    const scrim = ctx.createLinearGradient(ox, oy, ox, oy + h);
    scrim.addColorStop(0, 'rgba(6, 10, 18, 0.25)');
    scrim.addColorStop(1, 'rgba(6, 10, 18, 0.88)');
    ctx.fillStyle = scrim;
    ctx.fillRect(ox, oy, w, h);
  } else {
    // Dải báo in nền mờ
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    for (let ly = oy + 195; ly < oy + h; ly += 14) {
      ctx.fillRect(ox + 22, ly, w * 0.44, 5);
      ctx.fillRect(ox + w * 0.52, ly, w * 0.38, 5);
    }
  }

  // Nhãn đỏ BREAKING NEWS in ngang trên cùng tờ báo
  const banX = ox + 28;
  const banY = oy + 24;
  const banW = w - 56;
  const banH = 44;
  const isMindsetCard = /TÂM LÝ|TRIẾT LÝ|TREND|KỶ LUẬT/i.test(String(tag || ''));
  ctx.fillStyle = isMindsetCard ? '#92400E' : (isWin ? '#059669' : '#B91C1C');
  ctx.fillRect(banX, banY, banW, banH);
  ctx.font = `700 26px "${bold}"`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, ox + w / 2, banY + banH / 2 + 1, banW - 18);

  // Biểu tượng nhỏ + tiêu đề chính trên báo
  const midY = oy + 120;
  if (isNvidia) {
    // Biểu tượng xoáy xanh phong cách chip/AI bên trái chữ NVIDIA
    ctx.save();
    ctx.fillStyle = '#76B900';
    ctx.beginPath();
    ctx.roundRect(ox + 28, midY - 28, 72, 56, 10);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(ox + 64, midY, 18, Math.PI * 0.2, Math.PI * 1.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox + 64, midY, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    ctx.font = `700 48px "${bold}"`;
    ctx.fillStyle = newsImg ? '#FFFFFF' : '#090D16';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(headline, ox + 114, midY + 2, w - 140);
  } else {
    ctx.fillStyle = accentBar;
    ctx.fillRect(ox + 26, midY - 26, 12, 52);
    ctx.font = `700 44px "${bold}"`;
    ctx.fillStyle = newsImg ? '#FFFFFF' : '#090D16';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(headline, ox + 50, midY + 2, w - 76);
  }

  // Dòng phụ đậm giống phụ đề báo giấy
  ctx.font = `700 30px "${bold}"`;
  ctx.fillStyle = newsImg ? '#FACC15' : '#0F172A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sub, ox + w / 2, oy + 184, w - 42);

  // Vệt đổ bóng nhẹ phía dưới để chìm tự nhiên sau vệt cọ vàng
  const botGrad = ctx.createLinearGradient(ox, oy + h - 75, ox, oy + h);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(ox, oy + h - 75, w, 75);

  ctx.restore();
  ctx.restore();
}

function drawMt5Terminal(ctx, {
  x, y, w, h, angle = 0.048,
  trades, initBal, finalBal, netEp,
  progressStr = 'LIVE',
  activeTab = 'Trade'
}) {
  const bold = FONT_CATALOG.sansBold.family;
  const semi = FONT_CATALOG.sans.family;
  const mono = getMonoFamily();

  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  const ox = -w / 2;
  const oy = -h / 2;
  const r = 18;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.90)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#090D16';
  ctx.beginPath();
  ctx.roundRect(ox, oy, w, h, r);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = 'rgba(250, 204, 86, 0.65)';
  ctx.shadowBlur = 26;
  ctx.strokeStyle = 'rgba(248, 208, 96, 0.85)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(ox, oy, w, h, r);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ox, oy, w, h, r);
  ctx.clip();

  const bg = ctx.createLinearGradient(ox, oy, ox, oy + h);
  bg.addColorStop(0, '#162035');
  bg.addColorStop(0.26, '#0C121F');
  bg.addColorStop(1, '#070A12');
  ctx.fillStyle = bg;
  ctx.fillRect(ox, oy, w, h);

  const sheen = ctx.createLinearGradient(ox, oy, ox + w * 0.65, oy + h * 0.55);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox + w * 0.72, oy);
  ctx.lineTo(ox + w * 0.35, oy + h);
  ctx.lineTo(ox, oy + h);
  ctx.closePath();
  ctx.fill();

  // Top MT5 tab bar
  const tabH = 44;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fillRect(ox, oy, w, tabH);

  const tabs = ['Trade', 'Exposure', 'History', 'News'];
  ctx.font = `600 18px "${semi}"`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let tx = ox + 22;
  for (const tab of tabs) {
    const isAct = tab === activeTab;
    ctx.fillStyle = isAct ? '#F8FAFC' : '#64748B';
    ctx.fillText(tab, tx, oy + tabH / 2);
    const tw = ctx.measureText(tab).width;
    if (isAct) {
      const ul = ctx.createLinearGradient(tx, 0, tx + tw, 0);
      ul.addColorStop(0, '#38BDF8');
      ul.addColorStop(1, '#F5D06B');
      ctx.fillStyle = ul;
      ctx.fillRect(tx - 2, oy + tabH - 3.5, tw + 4, 3.5);
    }
    tx += tw + 30;
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox, oy + tabH);
  ctx.lineTo(ox + w, oy + tabH);
  ctx.stroke();

  const footH = 50;
  const shown = trades.slice(0, 7);
  const compactRows = shown.length >= 5;
  const ultraCompact = shown.length >= 7;

  if (shown.length > 0) {
    const colY = oy + tabH + (compactRows ? 16 : 20);
    ctx.font = `600 ${compactRows ? 13.5 : 15}px "${semi}"`;
    ctx.fillStyle = '#94A3B8';
    ctx.textAlign = 'left';
    ctx.fillText('Symbol', ox + 20, colY);
    ctx.textAlign = 'right';
    ctx.fillText('Price', ox + w * 0.57, colY);
    ctx.fillText('S / L', ox + w * 0.75, colY);
    ctx.fillText('Profit', ox + w - 20, colY);

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(ox + 14, colY + (compactRows ? 11 : 14));
    ctx.lineTo(ox + w - 14, colY + (compactRows ? 11 : 14));
    ctx.stroke();

    const rowsTop = colY + (compactRows ? 14 : 18);
    const availH = h - (rowsTop - oy) - footH - 4;
    const rowH = Math.min(ultraCompact ? 29 : (compactRows ? 34 : 54), availH / Math.max(1, shown.length));
    const startY = shown.length <= 2 ? rowsTop + Math.max(0, (availH - rowH * shown.length) * 0.42) : rowsTop;

    shown.forEach((tr, idx) => {
      const ry = startY + idx * rowH;
      const cy = ry + rowH / 2;
      const isWin = Number(tr.netProfit || 0) >= 0;

      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.028)';
        ctx.fillRect(ox + 10, ry, w - 20, rowH);
      }

      ctx.textAlign = 'left';
      ctx.font = `700 ${compactRows ? 15.5 : 18}px "${bold}"`;
      ctx.fillStyle = '#F8FAFC';
      const dispSym = tr.displaySymbol || tr.symbol || 'MT5';
      const symTxt = `${dispSym},`;
      ctx.fillText(symTxt, ox + 18, cy);
      const sw = ctx.measureText(symTxt).width;

      const isBuy = String(tr.side || 'BUY').toUpperCase() === 'BUY';
      ctx.font = `600 ${compactRows ? 14.5 : 17}px "${mono}"`;
      ctx.fillStyle = isBuy ? '#38BDF8' : '#FB923C';
      const volLbl = tr.legsCount > 1
        ? ` ${isBuy ? 'buy' : 'sell'} ${Number(tr.volume || 0.1).toFixed(1)}×${tr.legsCount}`
        : ` ${isBuy ? 'buy' : 'sell'} ${Number(tr.volume || 0.01).toFixed(2)}`;
      ctx.fillText(volLbl, ox + 18 + sw, cy, w * 0.42 - sw);

      const entryVal = Number(tr.entryPrice || 0);
      const dig = tr.digits ?? (entryVal > 1000 ? 2 : 3);
      ctx.textAlign = 'right';
      ctx.font = `600 ${compactRows ? 14.5 : 16}px "${mono}"`;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText(entryVal > 0 ? fmtPrice(entryVal, Math.min(dig, 3)) : '—', ox + w * 0.57, cy);
      ctx.fillStyle = '#94A3B8';
      const slLabel = Number(tr.sl || 0) > 0
        ? fmtPrice(tr.sl, Math.min(dig, 3))
        : (tr.slText || '—');
      ctx.fillText(slLabel, ox + w * 0.75, cy);

      ctx.font = `700 ${compactRows ? 16.5 : 19}px "${mono}"`;
      ctx.fillStyle = isWin ? '#34D399' : '#FB7185';
      ctx.shadowColor = isWin ? 'rgba(52, 211, 153, 0.45)' : 'rgba(244, 63, 94, 0.45)';
      ctx.shadowBlur = 8;
      const numStr = `${Number(tr.netProfit || 0) >= 0 ? '+' : '-'}${Math.abs(Number(tr.netProfit || 0)).toFixed(2)}`;
      ctx.fillText(numStr, ox + w - 18, cy);
      resetShadow(ctx);
    });
  } else {
    const cy = oy + tabH + (h - tabH - footH) / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 24px "${bold}"`;
    ctx.fillStyle = '#FACC15';
    ctx.fillText('PHÂN TÍCH KỸ THUẬT · QUẢN TRỊ VỐN', ox + w / 2, cy - 26, w - 40);
    ctx.font = `600 18px "${semi}"`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`Tiến độ sổ cái: ${progressStr} · Không dời SL · 100% Lệnh Thật`, ox + w / 2, cy + 14, w - 40);
  }

  // Footer Summary Row: Balance / Equity / Total P&L
  const fy = oy + h - footH;
  ctx.fillStyle = 'rgba(245, 200, 90, 0.08)';
  ctx.fillRect(ox, fy, w, footH);
  ctx.strokeStyle = 'rgba(245, 200, 90, 0.34)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(ox, fy);
  ctx.lineTo(ox + w, fy);
  ctx.stroke();

  const fcy = fy + footH / 2;
  ctx.textAlign = 'left';
  ctx.font = `600 16px "${mono}"`;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(`Balance: ${fmtNumComma(initBal, 2)}  Equity: ${fmtNumComma(finalBal, 2)}`, ox + 20, fcy, w - 160);

  const epWin = netEp >= 0;
  ctx.textAlign = 'right';
  ctx.font = `700 23px "${mono}"`;
  ctx.fillStyle = epWin ? '#34D399' : '#FF4D5E';
  ctx.shadowColor = epWin ? 'rgba(16, 185, 129, 0.78)' : 'rgba(239, 68, 68, 0.85)';
  ctx.shadowBlur = 12;
  const totStr = `${netEp >= 0 ? '+' : '-'}${Math.abs(netEp).toFixed(2)}`;
  ctx.fillText(totStr, ox + w - 20, fcy);
  resetShadow(ctx);

  ctx.restore();

  const borderGrad = ctx.createLinearGradient(ox, oy, ox + w, oy + h);
  borderGrad.addColorStop(0, '#FFF5C4');
  borderGrad.addColorStop(0.32, '#E8BE52');
  borderGrad.addColorStop(0.68, '#9A6F22');
  borderGrad.addColorStop(1, '#F7DD8B');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.roundRect(ox, oy, w, h, r);
  ctx.stroke();

  ctx.restore();
}

function drawPortraitFooterBar(ctx, items) {
  const bold = FONT_CATALOG.sansBold.family;
  const semi = FONT_CATALOG.sans.family;
  const fh = 114;
  const fy = H - fh;

  ctx.save();
  const bg = ctx.createLinearGradient(0, fy, 0, H);
  bg.addColorStop(0, 'rgba(6, 9, 16, 0.88)');
  bg.addColorStop(1, 'rgba(2, 4, 8, 0.98)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, fy, W, fh);

  const rule = ctx.createLinearGradient(0, 0, W, 0);
  rule.addColorStop(0, 'rgba(212, 175, 55, 0.08)');
  rule.addColorStop(0.25, 'rgba(246, 214, 120, 0.75)');
  rule.addColorStop(0.5, 'rgba(255, 240, 185, 0.90)');
  rule.addColorStop(0.75, 'rgba(246, 214, 120, 0.75)');
  rule.addColorStop(1, 'rgba(212, 175, 55, 0.08)');
  ctx.fillStyle = rule;
  ctx.fillRect(0, fy, W, 2);

  // Phân bổ cân đối 3 cột toàn chiều rộng thanh chân trang
  const usableW = W - 56;
  const segW = usableW / items.length;

  items.forEach((it, i) => {
    const segLeft = 28 + i * segW;
    const cy = fy + fh / 2;
    const ix = segLeft + 46;

    ctx.save();
    ctx.strokeStyle = '#F5CA5C';
    ctx.fillStyle = '#F5CA5C';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (it.icon === 'chart') {
      // Cột tăng trưởng + mũi tên đi lên
      ctx.fillRect(ix - 18, cy + 4, 7, 14);
      ctx.fillRect(ix - 7, cy - 3, 7, 21);
      ctx.fillRect(ix + 4, cy - 10, 7, 28);
      ctx.beginPath();
      ctx.moveTo(ix - 19, cy - 2);
      ctx.lineTo(ix - 4, cy - 12);
      ctx.lineTo(ix + 14, cy - 21);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ix + 6, cy - 21);
      ctx.lineTo(ix + 15, cy - 21);
      ctx.lineTo(ix + 13, cy - 12);
      ctx.stroke();
    } else if (it.icon === 'gear') {
      // Bánh răng tối ưu chiến lược
      const rOut = 19;
      const rIn = 13;
      ctx.beginPath();
      for (let t = 0; t < 16; t++) {
        const a = (t / 16) * Math.PI * 2;
        const r = t % 2 === 0 ? rOut : rIn;
        const px = ix + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#070B14';
      ctx.beginPath();
      ctx.arc(ix, cy, 7.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Quyển sách mở: Học Hỏi Mỗi Giao Dịch
      ctx.beginPath();
      ctx.moveTo(ix, cy - 12);
      ctx.quadraticCurveTo(ix - 10, cy - 16, ix - 20, cy - 10);
      ctx.lineTo(ix - 20, cy + 12);
      ctx.quadraticCurveTo(ix - 10, cy + 8, ix, cy + 14);
      ctx.quadraticCurveTo(ix + 10, cy + 8, ix + 20, cy + 12);
      ctx.lineTo(ix + 20, cy - 10);
      ctx.quadraticCurveTo(ix + 10, cy - 16, ix, cy - 12);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ix, cy - 12);
      ctx.lineTo(ix, cy + 14);
      ctx.stroke();
    }
    ctx.restore();

    const textX = ix + 30;
    const maxTxtW = segW - 76;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 24px "${bold}"`;
    ctx.fillText(it.line1 || it.text || '', textX, cy - 14, maxTxtW);
    if (it.line2) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `600 22px "${semi}"`;
      ctx.fillText(it.line2, textX, cy + 15, maxTxtW);
    }

    if (i < items.length - 1) {
      ctx.strokeStyle = 'rgba(246, 214, 120, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(segLeft + segW - 6, fy + 24);
      ctx.lineTo(segLeft + segW - 6, H - 24);
      ctx.stroke();
    }
  });
  ctx.restore();
}

/**
 * Tự động tạo Thumbnail Poster dọc 9:16 (1080x1920) chuẩn kênh Hành Trình 100 Lệnh Thực Chiến MT5.
 * Đồng bộ nhận diện "Trading — Learn From Every Trade", 100% dữ liệu lệnh thật MT5 + ảnh nền tin nóng & phân tích kỹ thuật (tuyệt đối không gắn robot).
 */
export async function generateEpisodeThumbnail(project, outPngPath) {
  ensureFontsRegistered();
  const bold = FONT_CATALOG.sansBold.family;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const thumbCfg = project.thumbnail && typeof project.thumbnail === 'object' ? project.thumbnail : {};
  const trades = Array.isArray(thumbCfg.terminalTrades) && thumbCfg.terminalTrades.length
    ? thumbCfg.terminalTrades
    : collectEpisodeTrades(project);
  const heroTrade = pickHeroTrade(trades, thumbCfg.heroTradeNo);
  const events = project.accountTimeline?.events || [];
  const initBal = Number(project.accountTimeline?.initialBalance ?? 1000);
  const epStartBal = typeof thumbCfg.terminalStartBal === 'number'
    ? Number(thumbCfg.terminalStartBal)
    : (trades.length && typeof trades[0].balanceAfter === 'number'
      ? Number((Number(trades[0].balanceAfter) - Number(trades[0].netProfit || 0)).toFixed(2))
      : initBal);
  const finalBal = trades.length && typeof trades.at(-1).balanceAfter === 'number'
    ? Number(trades.at(-1).balanceAfter)
    : (events.length ? Number(events.at(-1).balanceAfter) : initBal);
  const netEp = typeof thumbCfg.terminalNet === 'number'
    ? Number(thumbCfg.terminalNet)
    : (trades.length
      ? trades.reduce((acc, t) => acc + Number(t.netProfit || 0), 0)
      : (events.length ? finalBal - initBal : 0));
  const isWin = events.length || trades.length ? netEp >= 0 : (heroTrade ? Number(heroTrade.netProfit || 0) >= 0 : true);

  const progressStr = inferProgressStr(project, thumbCfg, trades, events);
  const capitalStr = inferCapitalStr(project, thumbCfg, initBal);
  const episodeTag = inferEpisodeTag(project, thumbCfg, outPngPath, progressStr);

  // 1. Resolve hero texts & color theme
  let heroTop = thumbCfg.heroTop ? String(thumbCfg.heroTop).toUpperCase() : '';
  let heroMain = thumbCfg.heroMain ? String(thumbCfg.heroMain).toUpperCase() : '';
  if (!heroTop || !heroMain) {
    if (thumbCfg.line1) {
      const sp = splitHeadline(thumbCfg.line1);
      heroTop = heroTop || sp.top;
      heroMain = heroMain || sp.main;
    } else if (heroTrade) {
      const hasMae = isWin && Number(heroTrade.maePips || 0) > 0;
      heroTop = heroTop || (hasMae ? 'QUÉT SÁT SL' : `${heroTrade.symbol} ${heroTrade.side}`);
      heroMain = heroMain || (hasMae ? `BẬT +${Math.abs(Number(heroTrade.rMultiple || 0)).toFixed(2)}R` : `${heroTrade.symbol}`);
    } else {
      const sp = splitHeadline(project.title || 'THỰC CHIẾN MT5');
      heroTop = heroTop || sp.top;
      heroMain = heroMain || sp.main;
    }
  }

  const isNvidia = /NVIDIA|NVDA/i.test(`${heroTop} ${heroMain} ${project.title || ''}`);
  let mainPalette;
  if (isNvidia) {
    mainPalette = { top: '#E8FF82', mid: '#84E014', bot: '#2D8A00', side: '#0F2E00', glow: '#76B900', bar: '#76B900' };
  } else if (isWin) {
    mainPalette = { top: '#D1FAE5', mid: '#34D399', bot: '#047857', side: '#022C22', glow: '#10B981', bar: '#10B981' };
  } else {
    mainPalette = { top: '#FFF8D6', mid: '#F0C65E', bot: '#A6781E', side: '#2B1B04', glow: '#E8C15A', bar: '#D4AF37' };
  }

  // 2. Dark cinematic studio base + optional custom 9:16 hero background artwork (or auto-discovered images/thumb-hero-bg.png)
  drawDarkStudioBase(ctx, {
    accentColor: isWin ? '#10B981' : '#EF4444',
    secondaryColor: mainPalette.glow,
    seed: isWin ? 202 : 101
  });

  let heroBgPath = thumbCfg.heroBgPath ? resolveMaybeRelative(thumbCfg.heroBgPath, outPngPath) : null;
  if (!heroBgPath && outPngPath) {
    const autoCand = path.resolve(path.dirname(path.dirname(outPngPath)), 'images', 'thumb-hero-bg.png');
    if (fs.existsSync(autoCand)) heroBgPath = autoCand;
  }
  const heroBgImg = heroBgPath ? await loadDecodedImage(heroBgPath) : null;

  if (heroBgImg) {
    drawHeroBackgroundImage(ctx, heroBgImg);
    // Phủ thêm 1 lớp nến nhẹ viền mép cho đồng nhất năng lượng
    drawBackgroundCandles(ctx, { opacity: 0.22, trend: isWin ? 1 : -1, seed: isWin ? 88 : 42 });
  } else {
    drawBackgroundCandles(ctx, { opacity: 0.44, trend: isWin ? 1 : -1, seed: isWin ? 88 : 42 });
  }

  // 3. Top-left circular Page Avatar in glowing metallic gold ring
  const avatarImg = await getBrandAvatarImage(thumbCfg.avatarPath, outPngPath);
  drawAvatarBadge(ctx, avatarImg, 186, 192, 144);

  // 4. Top-right tilted yellow paint-brush badge: TẬP 1
  drawBrushBanner(ctx, W - 294, 34, 252, 92, { angle: -0.04, colors: ['#FFE84D', '#F59E0B'], seed: 23 });
  ctx.save();
  ctx.translate(W - 168, 80);
  ctx.rotate(-0.04);
  ctx.transform(1, 0, -0.12, 1, 0, 0);
  ctx.font = `700 62px "${bold}"`;
  ctx.fillStyle = '#090D16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(episodeTag, 0, 2, 224);
  ctx.restore();

  // 5. Upper-center tilted ripped-paper BREAKING NEWS clipping (tucked slightly behind the yellow HÀNH TRÌNH banner)
  const newsTag = String(thumbCfg.newsTag || (isWin ? 'BREAKOUT LIVE' : 'BREAKING NEWS')).toUpperCase();
  let newsHeadline = thumbCfg.newsHeadline ? String(thumbCfg.newsHeadline).toUpperCase() : '';
  let newsSub = thumbCfg.newsSub ? String(thumbCfg.newsSub) : '';
  if (!newsHeadline) {
    if (isNvidia) {
      newsHeadline = 'NVIDIA';
      newsSub = newsSub || 'CEO Trở Lại · NVDA +30%';
    } else if (heroTrade) {
      const rVal = Number(heroTrade.rMultiple || 0);
      newsHeadline = `${heroTrade.symbol} ${rVal >= 0 ? '+' : ''}${rVal.toFixed(2)}R`;
      newsSub = newsSub || `${heroTrade.side} ${Number(heroTrade.volume || 0.01).toFixed(2)} Lot · MT5 Live`;
    } else {
      newsHeadline = heroMain;
      newsSub = newsSub || '100% Lệnh Thật MT5';
    }
  }
  const newsImg = thumbCfg.newsImage ? await loadDecodedImage(resolveMaybeRelative(thumbCfg.newsImage, outPngPath)) : null;

  drawRippedBreakingNews(ctx, {
    x: 330,
    y: 244,
    w: 366,
    h: 266,
    angle: 0.055,
    tag: newsTag,
    headline: newsHeadline,
    sub: newsSub,
    accentBar: mainPalette.bar,
    isNvidia,
    isWin,
    newsImg
  });

  // 6. Center Hero Stack (matching exact 9:16 reference visual hierarchy)
  // 6a. Big yellow dry-brush banner: HÀNH TRÌNH / 100 LỆNH
  const seriesTop = String(thumbCfg.seriesTop || 'HÀNH TRÌNH').toUpperCase();
  const seriesMain = String(thumbCfg.seriesMain || '100 LỆNH').toUpperCase();
  drawBrushBanner(ctx, 84, 488, 912, 256, { angle: -0.042, colors: ['#FFE84D', '#F59E0B'], seed: 11 });
  ctx.save();
  ctx.translate(W / 2, 616);
  ctx.rotate(-0.042);
  ctx.transform(1, 0, -0.13, 1, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 62px "${bold}"`;
  ctx.fillStyle = '#090D16';
  ctx.fillText(seriesTop, 0, -76, 830);
  ctx.font = `700 138px "${bold}"`;
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#FFF5B8';
  ctx.strokeText(seriesMain, 0, 40, 840);
  ctx.fillStyle = '#B91C1C';
  ctx.fillText(seriesMain, 0, 40, 840);
  ctx.restore();

  // 6b. Dark gold-rimmed sub-badge: THỰC CHIẾN MT5 | VỐN $1,000
  ctx.save();
  ctx.translate(W / 2, 774);
  ctx.rotate(-0.042);
  ctx.transform(1, 0, -0.13, 1, 0, 0);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = 'rgba(6, 10, 19, 0.96)';
  ctx.strokeStyle = '#F5CA5C';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(-386, -38, 772, 76, 14);
  ctx.fill();
  resetShadow(ctx);
  ctx.stroke();

  if (thumbCfg.subBadge) {
    drawCenteredSegments(ctx, [{ text: String(thumbCfg.subBadge).toUpperCase(), color: '#FFE84D' }], 0, 2, `700 44px "${bold}"`, 720);
  } else {
    drawCenteredSegments(ctx, [
      { text: 'THỰC CHIẾN MT5', color: '#FFFFFF' },
      { text: '  |  ', color: '#F5CA5C' },
      { text: `VỐN ${capitalStr}`, color: '#FFE84D' }
    ], 0, 2, `700 44px "${bold}"`, 720);
  }
  ctx.restore();

  // Sweeping neon trend arrow behind BÃO TIN / NVIDIA
  drawSweepingNeonArrow(ctx, {
    x: 912,
    y: 992,
    color: mainPalette.glow,
    bright: mainPalette.top,
    up: isNvidia || isWin
  });

  // 6c. 3D Silver Headline: BÃO TIN
  draw3DText(ctx, heroTop, W / 2, 916, {
    font: `700 138px "${bold}"`,
    align: 'center',
    depth: 12,
    topColor: '#FFFFFF',
    midColor: '#E2E8F0',
    botColor: '#8B9BB4',
    sideColor: '#0A0F1D',
    strokeWidth: 13,
    maxWidth: 920
  });

  // 6d. Mega Glowing Keyword: NVIDIA (hoặc sự kiện chính của tập)
  draw3DText(ctx, heroMain, W / 2, 1086, {
    font: `700 184px "${bold}"`,
    align: 'center',
    depth: 14,
    topColor: mainPalette.top,
    midColor: mainPalette.mid,
    botColor: mainPalette.bot,
    sideColor: mainPalette.side,
    strokeWidth: 14,
    glowColor: mainPalette.glow,
    glowBlur: 44,
    maxWidth: 960
  });

  // 6e. Yellow brush sub-banner: & 3 LỆNH MỞ MÀN
  const tradeCnt = trades.length || events.length;
  let subSegs;
  if (thumbCfg.subBanner) {
    subSegs = [{ text: String(thumbCfg.subBanner).toUpperCase(), color: '#090D16' }];
  } else if (tradeCnt > 0) {
    const isOpening = progressStr.startsWith(`00${tradeCnt}/`) || /MỞ MÀN/i.test(String(project.title || ''));
    if (isOpening) {
      subSegs = [
        { text: '& ', color: '#090D16' },
        { text: `${tradeCnt} LỆNH `, color: isWin ? '#047857' : '#C81E1E' },
        { text: 'MỞ MÀN', color: '#090D16' }
      ];
    } else {
      subSegs = [
        { text: '& ', color: '#090D16' },
        { text: `${tradeCnt} LỆNH `, color: isWin ? '#047857' : '#C81E1E' },
        { text: isWin ? 'BẬT XANH' : 'THỰC CHIẾN', color: '#090D16' }
      ];
    }
  } else {
    subSegs = [
      { text: 'THỰC CHIẾN ', color: '#C81E1E' },
      { text: 'MT5 LIVE', color: '#090D16' }
    ];
  }

  drawBrushBanner(ctx, 76, 1188, 928, 110, { angle: -0.036, colors: ['#FFE84D', '#F59E0B'], seed: 35 });
  ctx.save();
  ctx.translate(W / 2, 1243);
  ctx.rotate(-0.036);
  ctx.transform(1, 0, -0.12, 1, 0, 0);
  drawCenteredSegments(ctx, subSegs, 0, 2, `700 72px "${bold}"`, 860);
  ctx.restore();

  // 6f. Bold Red / Emerald Brush PnL Banner: (-$94.58)
  const pnlText = thumbCfg.pnlText
    ? String(thumbCfg.pnlText)
    : (events.length || trades.length ? `(${fmtMoney(netEp, true)})` : String(thumbCfg.line2 || '100% LỆNH THẬT'));

  drawBrushBanner(ctx, 116, 1308, 848, 138, {
    angle: -0.034,
    colors: isWin ? ['#10B981', '#047857'] : ['#EF4444', '#991B1B'],
    seed: 51
  });
  draw3DText(ctx, pnlText, W / 2, 1378, {
    font: `700 116px "${bold}"`,
    align: 'center',
    angle: -0.034,
    depth: 9,
    topColor: '#FFFFFF',
    midColor: '#F8FAFC',
    botColor: '#CBD5E1',
    sideColor: isWin ? '#022C22' : '#450A0A',
    strokeWidth: 10,
    glowColor: isWin ? '#34D399' : '#FF4D5E',
    glowBlur: 22,
    maxWidth: 780
  });

  // 7. Mặc định KHÔNG gắn Robot 3D (định vị trader phân tích kỹ thuật chuyên nghiệp; chỉ ghép nếu cấu hình riêng overlayRobot === true)
  if (thumbCfg.overlayRobot === true) {
    const robotImg = await getBrandRobotImage(thumbCfg.robotPath, outPngPath);
    drawFeatheredRobotOverlay(ctx, robotImg);
  }

  // 8. Bottom-left tilted glowing gold-framed REAL MT5 Terminal (100% lệnh thật MT5 của tập!)
  drawMt5Terminal(ctx, {
    x: 24,
    y: 1474,
    w: 678,
    h: 300,
    angle: 0.048,
    trades,
    initBal: epStartBal,
    finalBal,
    netEp,
    progressStr,
    activeTab: 'Trade'
  });

  // 9. Bottom 3-column trust footer bar (định vị trader phân tích kỹ thuật chuyên nghiệp)
  const footerItems = Array.isArray(thumbCfg.footerItems) && thumbCfg.footerItems.length === 3
    ? thumbCfg.footerItems
    : [
        { icon: 'chart', line1: 'Phân Tích', line2: 'Kỹ Thuật' },
        { icon: 'gear', line1: 'Quản Trị', line2: 'Rủi Ro' },
        { icon: 'book', line1: 'Học Hỏi', line2: 'Mỗi Giao Dịch' }
      ];
  drawPortraitFooterBar(ctx, footerItems);

  fs.mkdirSync(path.dirname(outPngPath), { recursive: true });
  fs.writeFileSync(outPngPath, canvas.toBuffer('image/png'));
  return outPngPath;
}
