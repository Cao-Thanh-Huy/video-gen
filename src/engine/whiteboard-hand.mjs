import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ASSETS_DIR } from '../core/config.mjs';

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));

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

function sampleGuideY(guideY, u) {
  if (!guideY?.length) return 0.5;
  if (guideY.length === 1) return guideY[0];
  const pos = clamp(u, 0, 1) * (guideY.length - 1);
  const i = Math.min(guideY.length - 2, Math.floor(pos));
  const f = pos - i;
  return guideY[i] + (guideY[i + 1] - guideY[i]) * f;
}

/**
 * Tạo bộ đệm vẽ từng nét mực tăng dần theo thứ tự từ trái sang phải + khóa ngòi bút khớp 1:1
 * Hỗ trợ tô màu cuốn chiếu sát sau ngòi bút ('brush'), mờ dần ('fade') hoặc chỉ nét mực ('none').
 */
export function createSketchRuntime(sketchMeta, inkImg, colorImg, options = {}) {
  const { pxW, pxH, cell, waypoints, guideY } = sketchMeta;
  const colorReveal = options.colorReveal || 'brush';
  const workCanvas = createCanvas(pxW, pxH);
  const wctx = workCanvas.getContext('2d');
  let stampedCount = 0;

  return {
    getTipAt(progress, w, h) {
      const p = clamp(progress ?? 1, 0, 1);
      const frontX = p * p * (3 - 2 * p);
      return {
        localX: frontX * w,
        localY: sampleGuideY(guideY, frontX) * h
      };
    },

    renderSketchLayer(ctx, progress, w, h) {
      const p = clamp(progress ?? 1, 0, 1);
      const hasColor = Boolean(colorImg) && colorReveal !== 'none';
      const totalPts = waypoints.length;

      if (p <= 0.0005) return null;
      if (p >= 0.9995) {
        ctx.drawImage(hasColor ? colorImg : inkImg, 0, 0, w, h);
        return null;
      }

      const frontX = p * p * (3 - 2 * p);

      if (stampedCount > totalPts || (stampedCount > 0 && waypoints[stampedCount - 1][0] > frontX)) {
        wctx.clearRect(0, 0, pxW, pxH);
        stampedCount = 0;
      }

      let targetCount = stampedCount;
      while (targetCount < totalPts && waypoints[targetCount][0] <= frontX) {
        targetCount++;
      }

      if (targetCount > stampedCount && totalPts > 0) {
        const radius = cell * 1.45;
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
        wctx.beginPath();
        wctx.rect(0, 0, Math.min(pxW, frontX * pxW + cell * 0.75), pxH);
        wctx.clip();
        wctx.drawImage(inkImg, 0, 0, pxW, pxH);
        wctx.restore();
        stampedCount = targetCount;
      }

      if (hasColor && colorReveal === 'brush') {
        const colorFrac = clamp(frontX - 0.16 * (1 - p), 0, frontX);
        if (colorFrac > 0.001) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, w * colorFrac, h);
          ctx.clip();
          ctx.drawImage(colorImg, 0, 0, w, h);
          ctx.restore();
        }
        if (targetCount > 0) {
          const inkLeft = Math.max(0, w * colorFrac - 4);
          ctx.save();
          ctx.beginPath();
          ctx.rect(inkLeft, 0, w - inkLeft, h);
          ctx.clip();
          ctx.drawImage(workCanvas, 0, 0, w, h);
          ctx.restore();
        }
      } else if (hasColor && colorReveal === 'fade') {
        ctx.save();
        ctx.globalAlpha *= frontX;
        ctx.drawImage(colorImg, 0, 0, w, h);
        ctx.restore();
        if (targetCount > 0) {
          ctx.save();
          ctx.globalAlpha *= 1 - frontX * 0.85;
          ctx.drawImage(workCanvas, 0, 0, w, h);
          ctx.restore();
        }
      } else if (targetCount > 0) {
        ctx.drawImage(workCanvas, 0, 0, w, h);
      }

      return totalPts > 0
        ? { localX: frontX * w, localY: sampleGuideY(guideY, frontX) * h }
        : null;
    }
  };
}

/**
 * Vẽ bàn tay H3 cầm bút dạ đen đang viết/vẽ trực tiếp lên bảng trắng (hệ tọa độ màn hình 1280x720)
 */
export function drawMarkerHand(ctx, screenX, screenY, globalTime = 0, alpha = 1, handConfig = {}, handAssets = null) {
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
  const effScale = asset.defaultScale * (handConfig?.scale || 1);
  const drawW = asset.width * effScale;
  const drawH = asset.height * effScale;
  const ox = asset.nibX * effScale;
  const oy = asset.nibY * effScale;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(screenX, screenY);
  ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 10;
  ctx.shadowOffsetY = 16;
  ctx.drawImage(asset.image, -ox, -oy, drawW, drawH);
  ctx.restore();
}
