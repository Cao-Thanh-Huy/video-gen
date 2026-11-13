import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { hashFile, saveJsonAtomic } from '../core/cache.mjs';

const clamp = (v, min = 0, max = 255) => Math.max(min, Math.min(max, v));

/**
 * Chuyển đổi ảnh minh họa thành lớp mực đen + lớp màu tô + chuỗi tọa độ nét vẽ (Contour Waypoints)
 * Dùng cache trên đĩa theo SHA-256 của ảnh gốc + kích thước hiển thị để render tức thì từ lần sau.
 */
export async function prepareSketchAsset(imgPath, targetW = 460, targetH = 345, cacheRoot) {
  const safeW = Math.max(120, Math.round(targetW || 460));
  const safeH = Math.max(120, Math.round(targetH || Math.round(safeW * 0.75)));
  const pxW = Math.max(160, Math.round(safeW * 1.5));
  const pxH = Math.max(160, Math.round(safeH * 1.5));

  const srcHash = hashFile(imgPath).slice(0, 16);
  const key = `${srcHash}-${safeW}x${safeH}-v1`;
  const sketchDir = cacheRoot || path.join(path.dirname(imgPath), '.sketch-cache');
  fs.mkdirSync(sketchDir, { recursive: true });

  const inkPath = path.join(sketchDir, `${key}-ink.png`);
  const colorPath = path.join(sketchDir, `${key}-color.png`);
  const metaPath = path.join(sketchDir, `${key}.json`);

  if (fs.existsSync(inkPath) && fs.existsSync(colorPath) && fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return { inkPath, colorPath, meta };
  }

  const { data } = await sharp(imgPath)
    .resize(pxW, pxH, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const totalPx = pxW * pxH;
  const lum = new Float32Array(totalPx);
  const colorRgba = Buffer.allocUnsafe(totalPx * 4);
  const inkRgba = Buffer.allocUnsafe(totalPx * 4);

  // 1. Tính độ sáng L và tách nền giấy trắng mượt khỏi lớp màu tô
  for (let i = 0; i < totalPx; i++) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;

    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const chroma = maxC - minC;

    let alpha = 255;
    if (minC > 242 && chroma < 15) {
      alpha = 0;
    } else if (minC > 222 && chroma < 22) {
      alpha = clamp(Math.round(((242 - minC) / 20) * 255));
    }

    colorRgba[off] = r;
    colorRgba[off + 1] = g;
    colorRgba[off + 2] = b;
    colorRgba[off + 3] = alpha;
  }

  // 2. Tách lớp nét bút mực đen bằng ngưỡng độ tối + biên Sobel 3x3
  for (let y = 0; y < pxH; y++) {
    for (let x = 0; x < pxW; x++) {
      const i = y * pxW + x;
      const off = i * 4;
      const L = lum[i];

      let G = 0;
      if (x > 0 && x < pxW - 1 && y > 0 && y < pxH - 1) {
        const tl = lum[(y - 1) * pxW + (x - 1)];
        const tc = lum[(y - 1) * pxW + x];
        const tr = lum[(y - 1) * pxW + (x + 1)];
        const ml = lum[y * pxW + (x - 1)];
        const mr = lum[y * pxW + (x + 1)];
        const bl = lum[(y + 1) * pxW + (x - 1)];
        const bc = lum[(y + 1) * pxW + x];
        const br = lum[(y + 1) * pxW + (x + 1)];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        G = Math.hypot(gx, gy);
      }

      const edgeInk = L < 228 ? (G - 52) * 2.2 : 0;
      const darkInk = (138 - L) * 2.8;
      const inkA = clamp(Math.round(Math.max(darkInk, edgeInk, 0)));

      inkRgba[off] = 28;
      inkRgba[off + 1] = 26;
      inkRgba[off + 2] = 24;
      inkRgba[off + 3] = inkA;
    }
  }

  // 3. Gom ô 6x6 px có mực và nối đường nét liên tục (Nearest-Neighbor Contour Following)
  const cell = 6;
  const gW = Math.ceil(pxW / cell);
  const gH = Math.ceil(pxH / cell);
  const active = new Uint8Array(gW * gH);
  const visited = new Uint8Array(gW * gH);
  const activeCells = [];

  for (let gy = 0; gy < gH; gy++) {
    const y0 = gy * cell;
    const y1 = Math.min(pxH, y0 + cell);
    for (let gx = 0; gx < gW; gx++) {
      const x0 = gx * cell;
      const x1 = Math.min(pxW, x0 + cell);
      let sumA = 0;
      let cnt = 0;
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          sumA += inkRgba[(py * pxW + px) * 4 + 3];
          cnt++;
        }
      }
      if (cnt > 0 && sumA / cnt >= 18) {
        const gIdx = gy * gW + gx;
        active[gIdx] = 1;
        activeCells.push([gx, gy, gIdx]);
      }
    }
  }

  const waypoints = [];
  if (activeCells.length > 0) {
    let curX = activeCells[0][0];
    let curY = activeCells[0][1];
    visited[activeCells[0][2]] = 1;
    let remaining = activeCells.length - 1;

    waypoints.push([
      Number(((curX + 0.5) / gW).toFixed(4)),
      Number(((curY + 0.5) / gH).toFixed(4))
    ]);

    while (remaining > 0) {
      let nextX = -1;
      let nextY = -1;
      let nextIdx = -1;
      let bestDist = Infinity;

      // Tìm trong 8 ô lân cận trước để đi theo đường nét liên tục
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = curX + dx;
          const ny = curY + dy;
          if (nx < 0 || nx >= gW || ny < 0 || ny >= gH) continue;
          const idx = ny * gW + nx;
          if (active[idx] && !visited[idx]) {
            const d2 = dx * dx + dy * dy;
            if (d2 < bestDist) {
              bestDist = d2;
              nextX = nx;
              nextY = ny;
              nextIdx = idx;
            }
          }
        }
      }

      // Nới rộng bán kính 8 ô nếu vừa vẽ xong một đoạn nét
      if (nextIdx === -1) {
        const minY = Math.max(0, curY - 8);
        const maxY = Math.min(gH - 1, curY + 8);
        const minX = Math.max(0, curX - 8);
        const maxX = Math.min(gW - 1, curX + 8);
        for (let ny = minY; ny <= maxY; ny++) {
          for (let nx = minX; nx <= maxX; nx++) {
            const idx = ny * gW + nx;
            if (active[idx] && !visited[idx]) {
              const d2 = (nx - curX) ** 2 + (ny - curY) ** 2;
              if (d2 < bestDist) {
                bestDist = d2;
                nextX = nx;
                nextY = ny;
                nextIdx = idx;
              }
            }
          }
        }
      }

      // Nếu cụm nét cũ đã hoàn tất, nhảy sang cụm nét gần/cao nhất còn lại
      if (nextIdx === -1) {
        for (let k = 0; k < activeCells.length; k++) {
          const [ax, ay, aIdx] = activeCells[k];
          if (visited[aIdx]) continue;
          const score = Math.abs(ay - curY) * 1.2 + Math.abs(ax - curX);
          if (score < bestDist) {
            bestDist = score;
            nextX = ax;
            nextY = ay;
            nextIdx = aIdx;
          }
        }
      }

      if (nextIdx === -1) break;
      visited[nextIdx] = 1;
      curX = nextX;
      curY = nextY;
      remaining--;

      waypoints.push([
        Number(((curX + 0.5) / gW).toFixed(4)),
        Number(((curY + 0.5) / gH).toFixed(4))
      ]);
    }
  }

  await Promise.all([
    sharp(inkRgba, { raw: { width: pxW, height: pxH, channels: 4 } }).png().toFile(inkPath),
    sharp(colorRgba, { raw: { width: pxW, height: pxH, channels: 4 } }).png().toFile(colorPath)
  ]);

  const meta = { pxW, pxH, cell, waypoints };
  saveJsonAtomic(metaPath, meta);
  return { inkPath, colorPath, meta };
}
