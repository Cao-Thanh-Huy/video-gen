import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
import { hashFile, saveJsonAtomic } from '../core/cache.mjs';

const clamp = (v, min = 0, max = 255) => Math.max(min, Math.min(max, v));

const NEIGHBORS_8 = [
  [1, 0], [1, 1], [0, 1], [-1, 1],
  [-1, 0], [-1, -1], [0, -1], [1, -1]
];

function writeRgbaPng(rgba, width, height, outPath) {
  const outCanvas = createCanvas(width, height);
  const octx = outCanvas.getContext('2d');
  octx.putImageData(new ImageData(rgba, width, height), 0, 0);
  fs.writeFileSync(outPath, outCanvas.toBuffer('image/png'));
}

/**
 * Sắp xếp các ô mực theo đường nét liên thông (Connected-Component Contour Chaining)
 * thay vì quét rèm ngang thuần túy, giúp bàn tay vẽ đúng theo từng đường nét thật của tranh.
 */
function orderCellsByContourStrokes(activeCells, gW, gH) {
  if (activeCells.length <= 1) {
    return { ordered: activeCells, strokeBreaks: [] };
  }

  const grid = new Int32Array(gW * gH).fill(-1);
  for (let i = 0; i < activeCells.length; i++) {
    const [gx, gy] = activeCells[i];
    grid[gy * gW + gx] = i;
  }

  // 1. Gom các thành phần liên thông 8-hướng (Connected Components)
  const visitedComp = new Uint8Array(activeCells.length);
  const components = [];
  const queue = [];

  for (let i = 0; i < activeCells.length; i++) {
    if (visitedComp[i]) continue;
    visitedComp[i] = 1;
    queue.length = 0;
    queue.push(i);
    const comp = [];
    let minX = gW;
    let minY = gH;

    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      comp.push(idx);
      const [cx, cy] = activeCells[idx];
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;

      for (const [dx, dy] of NEIGHBORS_8) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= gW || ny < 0 || ny >= gH) continue;
        const nIdx = grid[ny * gW + nx];
        if (nIdx >= 0 && !visitedComp[nIdx]) {
          visitedComp[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }

    components.push({
      indices: comp,
      size: comp.length,
      anchorScore: minX * 0.65 + minY * 0.35
    });
  }

  // Ưu tiên nét lớn trước (khung viền chính), trong nhóm tương đương thì đi từ trên-trái sang phải-dưới
  components.sort((a, b) => {
    const majorA = a.size >= 24 ? 0 : 1;
    const majorB = b.size >= 24 ? 0 : 1;
    if (majorA !== majorB) return majorA - majorB;
    return a.anchorScore - b.anchorScore;
  });

  // 2. Trong từng thành phần, nối nét liên tục ưu tiên giữ hướng mượt (directional stroke walk)
  const used = new Uint8Array(activeCells.length);
  const ordered = [];
  const strokeBreaks = [];

  for (const comp of components) {
    // Sắp xếp ứng viên khởi đầu theo trên-trái trước
    comp.indices.sort((ia, ib) => {
      const a = activeCells[ia];
      const b = activeCells[ib];
      return (a[0] + a[1] * 0.8) - (b[0] + b[1] * 0.8);
    });

    let remaining = comp.indices.length;
    let cursor = 0;
    let lastX = -1;
    let lastY = -1;

    while (remaining > 0) {
      // Chọn điểm bắt đầu nét mới gần vị trí bút hiện tại nhất (nếu đã vẽ trong component)
      let startIdx = -1;
      if (lastX >= 0 && comp.indices.length <= 600) {
        let bestDist = Infinity;
        for (const idx of comp.indices) {
          if (used[idx]) continue;
          const [cx, cy] = activeCells[idx];
          const d = (cx - lastX) * (cx - lastX) + (cy - lastY) * (cy - lastY);
          if (d < bestDist) {
            bestDist = d;
            startIdx = idx;
          }
        }
      } else {
        while (cursor < comp.indices.length && used[comp.indices[cursor]]) cursor++;
        if (cursor < comp.indices.length) startIdx = comp.indices[cursor];
      }

      if (startIdx < 0) break;

      if (ordered.length > 0) {
        const [sx, sy] = activeCells[startIdx];
        const prev = ordered[ordered.length - 1];
        const jumpDist = Math.hypot(sx - prev[0], sy - prev[1]);
        if (jumpDist > 4) {
          strokeBreaks.push(ordered.length);
        }
      }

      let curIdx = startIdx;
      let dirX = 1;
      let dirY = 0;

      while (curIdx >= 0) {
        used[curIdx] = 1;
        remaining--;
        const pt = activeCells[curIdx];
        ordered.push(pt);
        lastX = pt[0];
        lastY = pt[1];

        // Tìm ô kề 8-hướng chưa vẽ, ưu tiên đi tiếp cùng hướng mượt nhất
        let bestNext = -1;
        let bestScore = -Infinity;
        for (const [dx, dy] of NEIGHBORS_8) {
          const nx = lastX + dx;
          const ny = lastY + dy;
          if (nx < 0 || nx >= gW || ny < 0 || ny >= gH) continue;
          const nIdx = grid[ny * gW + nx];
          if (nIdx >= 0 && !used[nIdx]) {
            const len = Math.hypot(dx, dy);
            const dot = (dx * dirX + dy * dirY) / len;
            const score = dot * 2.0 - len * 0.25;
            if (score > bestScore) {
              bestScore = score;
              bestNext = nIdx;
            }
          }
        }

        // Nếu cụt ở bán kính 1, thử nhảy ngắn bán kính 2 để giữ nét liền mạch
        if (bestNext < 0) {
          let bestDist2 = Infinity;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
              const nx = lastX + dx;
              const ny = lastY + dy;
              if (nx < 0 || nx >= gW || ny < 0 || ny >= gH) continue;
              const nIdx = grid[ny * gW + nx];
              if (nIdx >= 0 && !used[nIdx]) {
                const d2 = dx * dx + dy * dy;
                if (d2 < bestDist2) {
                  bestDist2 = d2;
                  bestNext = nIdx;
                }
              }
            }
          }
        }

        if (bestNext >= 0) {
          const [nx, ny] = activeCells[bestNext];
          const vx = nx - lastX;
          const vy = ny - lastY;
          const vLen = Math.hypot(vx, vy) || 1;
          dirX = vx / vLen;
          dirY = vy / vLen;
        }
        curIdx = bestNext;
      }
    }
  }

  return { ordered, strokeBreaks };
}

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
  const key = `${srcHash}-${safeW}x${safeH}-v8`;
  const sketchDir = cacheRoot || path.join(path.dirname(imgPath), '.sketch-cache');
  fs.mkdirSync(sketchDir, { recursive: true });

  const inkPath = path.join(sketchDir, `${key}-ink.png`);
  const colorPath = path.join(sketchDir, `${key}-color.png`);
  const metaPath = path.join(sketchDir, `${key}.json`);

  if (fs.existsSync(inkPath) && fs.existsSync(colorPath) && fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return { inkPath, colorPath, meta };
  }

  const srcImg = await loadImage(imgPath);
  let cropX = 0;
  let cropY = 0;
  let cropW = srcImg.width;
  let cropH = srcImg.height;
  const probeScale = Math.min(1, 320 / Math.max(srcImg.width, srcImg.height));
  const probeW = Math.max(16, Math.round(srcImg.width * probeScale));
  const probeH = Math.max(16, Math.round(srcImg.height * probeScale));
  const probeCanvas = createCanvas(probeW, probeH);
  const pctx = probeCanvas.getContext('2d');
  pctx.fillStyle = '#FFFFFF';
  pctx.fillRect(0, 0, probeW, probeH);
  pctx.drawImage(srcImg, 0, 0, probeW, probeH);
  const probeData = pctx.getImageData(0, 0, probeW, probeH).data;

  let bMinX = probeW;
  let bMinY = probeH;
  let bMaxX = -1;
  let bMaxY = -1;
  for (let py = 0; py < probeH; py++) {
    for (let px = 0; px < probeW; px++) {
      const off = (py * probeW + px) * 4;
      const r = probeData[off];
      const g = probeData[off + 1];
      const b = probeData[off + 2];
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      if (minC <= 242 || maxC - minC >= 12) {
        if (px < bMinX) bMinX = px;
        if (px > bMaxX) bMaxX = px;
        if (py < bMinY) bMinY = py;
        if (py > bMaxY) bMaxY = py;
      }
    }
  }
  if (bMaxX > bMinX && bMaxY > bMinY) {
    const bwFrac = (bMaxX - bMinX + 1) / probeW;
    const bhFrac = (bMaxY - bMinY + 1) / probeH;
    if (bwFrac < 0.84 || bhFrac < 0.84) {
      const padFrac = 0.04;
      const sx1 = Math.max(0, Math.floor((bMinX / probeW - padFrac) * srcImg.width));
      const sy1 = Math.max(0, Math.floor((bMinY / probeH - padFrac) * srcImg.height));
      const sx2 = Math.min(srcImg.width, Math.ceil(((bMaxX + 1) / probeW + padFrac) * srcImg.width));
      const sy2 = Math.min(srcImg.height, Math.ceil(((bMaxY + 1) / probeH + padFrac) * srcImg.height));
      if (sx2 - sx1 > 20 && sy2 - sy1 > 20) {
        cropX = sx1;
        cropY = sy1;
        cropW = sx2 - sx1;
        cropH = sy2 - sy1;
      }
    }
  }

  const srcCanvas = createCanvas(pxW, pxH);
  const sctx = srcCanvas.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.fillStyle = '#FFFFFF';
  sctx.fillRect(0, 0, pxW, pxH);
  const scale = Math.min(pxW / cropW, pxH / cropH);
  const drawW = cropW * scale;
  const drawH = cropH * scale;
  sctx.drawImage(srcImg, cropX, cropY, cropW, cropH, (pxW - drawW) / 2, (pxH - drawH) / 2, drawW, drawH);
  const { data } = sctx.getImageData(0, 0, pxW, pxH);

  const totalPx = pxW * pxH;
  const lum = new Float32Array(totalPx);
  const chromaArr = new Uint8Array(totalPx);
  const colorRgba = new Uint8ClampedArray(totalPx * 4);
  const inkRgba = new Uint8ClampedArray(totalPx * 4);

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
    chromaArr[i] = chroma;

    let alpha = 255;
    if (minC > 246 && chroma < 10) {
      alpha = 0;
    } else if (minC > 236 && chroma < 12) {
      alpha = clamp(Math.round(((246 - minC) / 10) * 255));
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

      const ch = chromaArr[y * pxW + x];
      const edgeInk = L < 228 ? (G - 52) * 2.2 : 0;
      const darkInk = ch < 42 ? (138 - L) * 2.8 : 0;
      const inkA = clamp(Math.round(Math.max(darkInk, edgeInk, 0)));

      inkRgba[off] = 28;
      inkRgba[off + 1] = 26;
      inkRgba[off + 2] = 24;
      inkRgba[off + 3] = inkA;
    }
  }

  // 3. Gom ô 6x6 px có mực và nối chuỗi đường nét liên thông (Contour Strokes)
  const cell = 6;
  const gW = Math.ceil(pxW / cell);
  const gH = Math.ceil(pxH / cell);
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
        activeCells.push([gx, gy]);
      }
    }
  }

  const { ordered, strokeBreaks } = orderCellsByContourStrokes(activeCells, gW, gH);

  const waypoints = ordered.map(([gx, gy]) => [
    Number(((gx + 0.5) / gW).toFixed(4)),
    Number(((gy + 0.5) / gH).toFixed(4))
  ]);

  // Giữ trường guideY để tương thích ngược
  const buckets = 28;
  const sumY = new Float64Array(buckets);
  const sumW = new Float64Array(buckets);
  for (const [nx, ny] of waypoints) {
    const b = Math.min(buckets - 1, Math.max(0, Math.floor(nx * buckets)));
    const w = (ny >= 0.16 && ny <= 0.88) ? 1.0 : 0.18;
    sumY[b] += ny * w;
    sumW[b] += w;
  }
  let rawY = Array.from({ length: buckets }, (_, b) => (sumW[b] > 0 ? sumY[b] / sumW[b] : -1));
  for (let b = 0; b < buckets; b++) {
    if (rawY[b] < 0) rawY[b] = b > 0 ? rawY[b - 1] : 0.5;
  }
  for (let b = buckets - 2; b >= 0; b--) {
    if (sumW[b] === 0) rawY[b] = rawY[b + 1];
  }
  for (let pass = 0; pass < 3; pass++) {
    rawY = rawY.map((v, i) => {
      const prev = rawY[Math.max(0, i - 1)];
      const next = rawY[Math.min(buckets - 1, i + 1)];
      return Math.max(0.22, Math.min(0.78, prev * 0.25 + v * 0.5 + next * 0.25));
    });
  }
  const guideY = rawY.map(v => Number(v.toFixed(4)));

  writeRgbaPng(inkRgba, pxW, pxH, inkPath);
  writeRgbaPng(colorRgba, pxW, pxH, colorPath);

  const meta = {
    version: 8,
    traceMode: 'contour',
    pxW,
    pxH,
    cell,
    waypoints,
    strokeBreaks,
    guideY
  };
  saveJsonAtomic(metaPath, meta);
  return { inkPath, colorPath, meta };
}
