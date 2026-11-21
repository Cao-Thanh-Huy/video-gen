import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ASSETS_DIR } from '../core/config.mjs';

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const lerp = (a, b, u) => a + (b - a) * u;

const HAND_SPEC = Object.freeze({
  file: 'hand-illustrated.png',
  width: 1024,
  height: 1024,
  nibX: 180,
  nibY: 180,
  defaultScale: 0.543
});

let cachedHandAsset = null;

/**
 * Nạp ảnh bàn tay bút dạ H3 tách nền PNG một lần duy nhất
 */
export async function loadHandAssets() {
  if (cachedHandAsset) return cachedHandAsset;
  const imgPath = path.join(ASSETS_DIR, 'hands', HAND_SPEC.file);
  if (!fs.existsSync(imgPath)) return null;
  cachedHandAsset = {
    illustrated: {
      ...HAND_SPEC,
      image: await loadImage(imgPath)
    }
  };
  return cachedHandAsset;
}

/**
 * Lấy tọa độ ngòi bút mượt bám sát đường nét contour thực tế (trung bình trượt cục bộ chống giật)
 */
function sampleContourTip(waypoints, strokeBreaksSet, u, w, h) {
  const total = waypoints.length;
  if (!total) return { localX: w * 0.5, localY: h * 0.5, angle: 0, lifted: false };

  const fIdx = clamp(u, 0, 1) * (total - 1);
  const center = Math.min(total - 1, Math.max(0, Math.round(fIdx)));

  // Làm mượt vị trí trong cửa sổ ±2 điểm cùng 1 nét để tay chạy lướt êm ái
  let sumX = 0;
  let sumY = 0;
  let cnt = 0;
  let hitBreak = false;
  for (let d = -2; d <= 2; d++) {
    const idx = center + d;
    if (idx < 0 || idx >= total) continue;
    if (d !== 0 && strokeBreaksSet.has(idx)) {
      hitBreak = true;
      continue;
    }
    sumX += waypoints[idx][0];
    sumY += waypoints[idx][1];
    cnt++;
  }
  const nx = cnt > 0 ? sumX / cnt : waypoints[center][0];
  const ny = cnt > 0 ? sumY / cnt : waypoints[center][1];

  // Tính góc nghiêng cổ tay nhẹ theo hướng di chuyển cục bộ
  const prevIdx = Math.max(0, center - 3);
  const nextIdx = Math.min(total - 1, center + 3);
  const dx = (waypoints[nextIdx][0] - waypoints[prevIdx][0]) * w;
  const dy = (waypoints[nextIdx][1] - waypoints[prevIdx][1]) * h;
  const rawAng = Math.hypot(dx, dy) > 2 ? Math.atan2(dy, dx) * 0.14 : 0;
  const angle = clamp(rawAng, -0.14, 0.14);

  return {
    localX: nx * w,
    localY: ny * h,
    angle,
    lifted: hitBreak
  };
}

/**
 * Tọa độ tay quét tô màu chéo tự nhiên ở pha tô màu (Pha 2)
 */
function sampleColorBrushTip(u, w, h) {
  const c = clamp(u, 0, 1);
  const sweeps = 4.5;
  const wave = Math.sin(c * Math.PI * sweeps);
  const diag = c;
  const lx = clamp(diag * 0.82 + 0.09 + wave * 0.14, 0.08, 0.92) * w;
  const ly = clamp(diag * 0.72 + 0.14 - wave * 0.18, 0.12, 0.88) * h;
  return {
    localX: lx,
    localY: ly,
    angle: clamp(wave * 0.10, -0.12, 0.12),
    lifted: false
  };
}

/**
 * Tạo bộ đệm vẽ từng nét mực tăng dần theo đường nét thật (Contour Strokes) + khóa ngòi bút khớp 1:1
 * - Pha 1 (0 -> 0.74): Vẽ đường mực đen theo đúng các nét liên thông của tranh
 * - Pha 2 (0.74 -> 1.0): Quét màu chéo tự nhiên phủ lên trên nét mực ('brush'), hoặc mờ dần ('fade')
 */
export function createSketchRuntime(sketchMeta, inkImg, colorImg, options = {}) {
  const { pxW, pxH, cell, waypoints = [], strokeBreaks = [] } = sketchMeta;
  const colorReveal = options.colorReveal || 'brush';
  const strokeBreaksSet = new Set(strokeBreaks);
  const workCanvas = createCanvas(pxW, pxH);
  const wctx = workCanvas.getContext('2d');
  let stampedCount = 0;

  const hasColor = Boolean(colorImg) && colorReveal !== 'none';
  const inkEndFrac = hasColor && colorReveal === 'brush' ? 0.74 : 1.0;

  return {
    getTipAt(progress, w, h) {
      const p = clamp(progress ?? 1, 0, 1);
      if (hasColor && colorReveal === 'brush' && p > inkEndFrac) {
        const colU = clamp((p - inkEndFrac) / Math.max(0.01, 1 - inkEndFrac), 0, 1);
        return sampleColorBrushTip(colU, w, h);
      }
      const inkU = clamp(p / inkEndFrac, 0, 1);
      return sampleContourTip(waypoints, strokeBreaksSet, inkU, w, h);
    },

    renderSketchLayer(ctx, progress, w, h) {
      const p = clamp(progress ?? 1, 0, 1);
      const totalPts = waypoints.length;

      if (p <= 0.0005) return null;
      if (p >= 0.9995) {
        ctx.drawImage(hasColor ? colorImg : inkImg, 0, 0, w, h);
        return null;
      }

      const inkU = clamp(p / inkEndFrac, 0, 1);
      const targetCount = Math.min(totalPts, Math.ceil(inkU * totalPts));

      if (stampedCount > targetCount) {
        wctx.clearRect(0, 0, pxW, pxH);
        stampedCount = 0;
      }

      if (targetCount > stampedCount && totalPts > 0) {
        const radius = cell * 1.48;
        wctx.save();
        wctx.beginPath();
        for (let i = stampedCount; i < targetCount; i++) {
          const [nx, ny] = waypoints[i];
          const cx = nx * pxW;
          const cy = ny * pxH;
          wctx.moveTo(cx + radius, cy);
          wctx.arc(cx, cy, radius, 0, Math.PI * 2);
        }
        wctx.clip();
        wctx.drawImage(inkImg, 0, 0, pxW, pxH);
        wctx.restore();
        stampedCount = targetCount;
      }

      if (hasColor && colorReveal === 'brush') {
        // Luôn hiện phần nét mực đã vẽ trước
        if (targetCount > 0) {
          ctx.drawImage(workCanvas, 0, 0, w, h);
        }

        // Pha 2: Quét tô màu theo mặt cắt chéo mềm (tự nhiên hơn cắt rèm thẳng đứng)
        if (p > inkEndFrac) {
          const colU = clamp((p - inkEndFrac) / Math.max(0.01, 1 - inkEndFrac), 0, 1);
          const smoothCol = colU * colU * (3 - 2 * colU);
          const diagMax = w + h * 0.65;
          const cut = diagMax * smoothCol;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(cut, 0);
          ctx.lineTo(cut - h * 0.65, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(colorImg, 0, 0, w, h);
          ctx.restore();

          return sampleColorBrushTip(smoothCol, w, h);
        }

        return totalPts > 0 ? sampleContourTip(waypoints, strokeBreaksSet, inkU, w, h) : null;
      }

      if (hasColor && colorReveal === 'fade') {
        const smoothInk = inkU * inkU * (3 - 2 * inkU);
        ctx.save();
        ctx.globalAlpha *= smoothInk;
        ctx.drawImage(colorImg, 0, 0, w, h);
        ctx.restore();
        if (targetCount > 0) {
          ctx.save();
          ctx.globalAlpha *= 1 - smoothInk * 0.82;
          ctx.drawImage(workCanvas, 0, 0, w, h);
          ctx.restore();
        }
      } else if (targetCount > 0) {
        ctx.drawImage(workCanvas, 0, 0, w, h);
      }

      return totalPts > 0 ? sampleContourTip(waypoints, strokeBreaksSet, inkU, w, h) : null;
    }
  };
}

/**
 * Vẽ bàn tay H3 cầm bút dạ đen đang viết/vẽ trực tiếp lên bảng trắng (có xoay cổ tay & rung nhẹ tự nhiên)
 */
export function drawMarkerHand(ctx, screenX, screenY, globalTime = 0, alpha = 1, handConfig = {}, handAssets = null, poseMeta = null) {
  if (alpha <= 0.01) return;

  const style = handConfig?.style || 'illustrated';

  if (style === 'none' || !handAssets?.illustrated?.image) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = '#1E1C1A';
    ctx.strokeStyle = '#D9381E';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(screenX, screenY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  const asset = handAssets.illustrated;
  const lifted = Boolean(poseMeta?.lifted);
  const angle = Number(poseMeta?.angle || 0);
  const liftScale = lifted ? 1.03 : 1.0;

  // Rung vi mô tự nhiên khi ngòi bút đang tiếp xúc mặt bảng
  const jitterX = lifted ? 0 : Math.sin(globalTime * 38) * 1.1;
  const jitterY = lifted ? -6 : Math.cos(globalTime * 44) * 0.95;

  const effScale = asset.defaultScale * (handConfig?.scale || 1) * liftScale;
  const drawW = asset.width * effScale;
  const drawH = asset.height * effScale;
  const ox = asset.nibX * effScale;
  const oy = asset.nibY * effScale;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(screenX + jitterX, screenY + jitterY);
  if (Math.abs(angle) > 0.001) {
    ctx.rotate(angle);
  }
  ctx.shadowColor = lifted ? 'rgba(15, 23, 42, 0.18)' : 'rgba(15, 23, 42, 0.24)';
  ctx.shadowBlur = lifted ? 26 : 18;
  ctx.shadowOffsetX = lifted ? 15 : 10;
  ctx.shadowOffsetY = lifted ? 24 : 16;
  ctx.drawImage(asset.image, -ox, -oy, drawW, drawH);
  ctx.restore();
}
