import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ASSETS_DIR } from '../core/config.mjs';

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));

let cachedManifestMtime = 0;
let cachedHandAssets = null;

/**
 * Nạp bộ ảnh bàn tay cầm bút tách nền PNG từ assets/hands/hands-manifest.json
 */
export async function loadHandAssets() {
  const manifestPath = path.join(ASSETS_DIR, 'hands', 'hands-manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  const mtime = fs.statSync(manifestPath).mtimeMs;
  if (cachedHandAssets && mtime === cachedManifestMtime) {
    return cachedHandAssets;
  }

  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const assets = {};
  for (const item of raw.hands || []) {
    const imgPath = path.join(ASSETS_DIR, 'hands', item.file);
    if (fs.existsSync(imgPath)) {
      assets[item.style] = {
        ...item,
        image: await loadImage(imgPath)
      };
    }
  }
  cachedHandAssets = assets;
  cachedManifestMtime = mtime;
  return assets;
}

/**
 * Tạo bộ đệm vẽ từng nét mực tăng dần theo thứ tự đường nét (Contour Waypoints)
 * Hỗ trợ tô màu bằng vệt quẹt bút dạ ('brush'), mờ dần ('fade') hoặc chỉ nét mực ('none').
 */
export function createSketchRuntime(sketchMeta, inkImg, colorImg, options = {}) {
  const { pxW, pxH, cell, waypoints } = sketchMeta;
  const colorReveal = options.colorReveal || 'brush';
  const workCanvas = createCanvas(pxW, pxH);
  const wctx = workCanvas.getContext('2d');
  let stampedCount = 0;

  return {
    reset() {
      wctx.clearRect(0, 0, pxW, pxH);
      stampedCount = 0;
    },

    /**
     * Vẽ sketch_image tại progress [0..1], trả về tọa độ ngòi bút cục bộ { localX, localY } nếu đang vẽ/tô nét
     */
    renderSketchLayer(ctx, progress, w, h) {
      const p = clamp(progress ?? 1, 0, 1);
      const hasColor = Boolean(colorImg) && colorReveal !== 'none';
      const inkCutoff = !hasColor ? 1.0 : colorReveal === 'brush' ? 0.78 : 0.76;
      const colorStart = colorReveal === 'brush' ? 0.78 : 0.70;
      const inkProg = clamp(p / inkCutoff, 0, 1);
      const colorProg = hasColor ? clamp((p - colorStart) / (1 - colorStart), 0, 1) : 0;
      const totalPts = waypoints.length;
      const targetCount = Math.floor(inkProg * totalPts);

      if (targetCount < stampedCount) {
        wctx.clearRect(0, 0, pxW, pxH);
        stampedCount = 0;
      }

      if (targetCount > stampedCount && totalPts > 0) {
        const radius = cell * 1.55;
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

      if (colorProg > 0.001 && hasColor) {
        ctx.save();
        if (colorReveal === 'brush' && colorProg < 0.999) {
          // Quét lộ lớp màu theo vệt cọ chéo từ trên-trái xuống dưới-phải
          const diagMax = w + h + 40;
          const d = colorProg * diagMax;
          ctx.beginPath();
          ctx.moveTo(-20, -20);
          ctx.lineTo(Math.min(w + 20, d + 20), -20);
          const steps = 10;
          for (let s = 0; s <= steps; s++) {
            const frac = s / steps;
            const px = (d + 20) * (1 - frac) - 20 * frac;
            const py = -20 * (1 - frac) + (d + 20) * frac;
            const jag = Math.sin(s * 2.4 + colorProg * 14) * 16;
            ctx.lineTo(px + jag, py - jag * 0.6);
          }
          ctx.lineTo(-20, Math.min(h + 20, d + 20));
          ctx.closePath();
          ctx.clip();
        } else if (colorReveal === 'fade') {
          ctx.globalAlpha *= colorProg;
        }
        ctx.drawImage(colorImg, 0, 0, w, h);
        ctx.restore();
      }

      if (targetCount > 0) {
        ctx.save();
        ctx.globalAlpha *= 1 - colorProg * (colorReveal === 'brush' ? 0.25 : 0.45);
        ctx.drawImage(workCanvas, 0, 0, w, h);
        ctx.restore();
      }

      if (p > 0.01 && inkProg < 0.995 && totalPts > 0) {
        const idx = Math.max(0, Math.min(totalPts - 1, targetCount - 1));
        return {
          localX: waypoints[idx][0] * w,
          localY: waypoints[idx][1] * h
        };
      }

      if (hasColor && colorReveal === 'brush' && colorProg > 0.01 && colorProg < 0.96) {
        // Nhịp bàn tay quẹt tô màu chéo 4 đường ngang qua trọng tâm hình vẽ
        const dFrac = 0.15 + colorProg * 0.72;
        const zig = Math.sin(colorProg * Math.PI * 6) * 0.22;
        const lx = clamp(dFrac + zig, 0.14, 0.86) * w;
        const ly = clamp(dFrac - zig, 0.14, 0.86) * h;
        return { localX: lx, localY: ly };
      }

      return null;
    }
  };
}

/**
 * Vẽ bàn tay phải cầm bút dạ đen đang viết/vẽ trực tiếp lên bảng trắng (hệ tọa độ màn hình 1280x720)
 * Hỗ trợ ảnh PNG tách nền người thật ('real-casual', 'real-suit', 'illustrated'), chế độ tối giản ('none'), và dự phòng vector cũ.
 */
export function drawMarkerHand(ctx, screenX, screenY, globalTime = 0, alpha = 1, handConfig = {}, handAssets = null) {
  if (alpha <= 0.01) return;

  const style = handConfig?.style || 'illustrated';
  const jitterX = Math.sin(globalTime * 34) * 1.4;
  const jitterY = Math.cos(globalTime * 27) * 1.0;

  if (style === 'none') {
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

  const asset = style !== 'legacy-vector' ? handAssets?.[style] : null;
  if (asset?.image) {
    const effScale = (asset.defaultScale || 1) * (handConfig?.scale || 1);
    const drawW = asset.width * effScale;
    const drawH = asset.height * effScale;
    const ox = asset.nibX * effScale;
    const oy = asset.nibY * effScale;

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(screenX + jitterX, screenY + jitterY);
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 10;
    ctx.shadowOffsetY = 16;
    ctx.drawImage(asset.image, -ox, -oy, drawW, drawH);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(screenX + jitterX, screenY + jitterY);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Bóng đổ mềm xuống mặt bảng trắng tạo chiều sâu nổi
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.17)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 10;
  ctx.shadowOffsetY = 14;

  // Khối cổ tay & tay áo vest xanh navy kéo dài vượt ra khỏi mép dưới/phải khung hình
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(114, 108);
  ctx.lineTo(620, 510);
  ctx.lineTo(555, 600);
  ctx.lineTo(74, 178);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Tay áo sơ mi trắng
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(96, 94);
  ctx.lineTo(132, 120);
  ctx.lineTo(94, 186);
  ctx.lineTo(60, 160);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Viền tay áo vest
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(118, 110);
  ctx.lineTo(620, 510);
  ctx.lineTo(555, 600);
  ctx.lineTo(78, 180);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Ngón út & ngón đeo nhẫn khép dưới lòng bàn tay
  const fingerDark = '#E4B28C';
  const skinBase = '#F3C6A2';
  const skinStroke = '#B9835A';

  for (const [cx, cy, rx, ry, rot] of [
    [66, 94, 24, 13, 0.35],
    [54, 72, 26, 13, 0.42]
  ]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = fingerDark;
    ctx.strokeStyle = skinStroke;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Mu bàn tay nối xuống cổ tay
  ctx.fillStyle = skinBase;
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(42, 46);
  ctx.bezierCurveTo(68, 30, 100, 62, 108, 104);
  ctx.bezierCurveTo(110, 134, 86, 166, 62, 152);
  ctx.bezierCurveTo(42, 140, 34, 92, 42, 46);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Thân bút dạ bảng trắng (từ ngòi (0,0) chéo lên hướng bàn tay)
  ctx.save();
  ctx.rotate(Math.atan2(92, 118)); // góc ~38 độ

  // Ngòi dạ nhọn đen tại (0, 0)
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(14, -4.5);
  ctx.lineTo(14, 4.5);
  ctx.closePath();
  ctx.fill();

  // Cổ bút xám bạc
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(13, -5);
  ctx.lineTo(32, -8.5);
  ctx.lineTo(32, 8.5);
  ctx.lineTo(13, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Thân bút đen nhám + sọc phản quang trắng
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(31, -10.5, 112, 21, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.roundRect(40, -6.5, 86, 4.2, 2);
  ctx.fill();

  // Nắp đuôi bút đỏ nổi bật nhẹ
  ctx.fillStyle = '#D9381E';
  ctx.beginPath();
  ctx.roundRect(134, -10.5, 14, 21, [0, 5, 5, 0]);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Ngón trỏ đặt dọc lên thân bút
  ctx.fillStyle = skinBase;
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(22, 12);
  ctx.bezierCurveTo(38, 0, 74, 12, 92, 42);
  ctx.bezierCurveTo(96, 54, 80, 62, 66, 52);
  ctx.bezierCurveTo(48, 38, 28, 34, 18, 26);
  ctx.bezierCurveTo(13, 21, 16, 15, 22, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Móng tay nhẹ ngón trỏ
  ctx.fillStyle = '#FDE6D2';
  ctx.beginPath();
  ctx.ellipse(25, 19, 5.5, 3.2, 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Ngón cái tì giữ mặt bên thân bút
  ctx.fillStyle = skinBase;
  ctx.strokeStyle = skinStroke;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(20, 34);
  ctx.bezierCurveTo(30, 28, 50, 44, 60, 72);
  ctx.bezierCurveTo(64, 88, 44, 98, 32, 82);
  ctx.bezierCurveTo(22, 68, 12, 42, 20, 34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}
