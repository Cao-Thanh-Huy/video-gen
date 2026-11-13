import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { ASSETS_DIR, FONT_CATALOG, resolveFontFile } from '../core/config.mjs';
import { resolveAssetPath, walkLayerTree } from '../core/schema.mjs';
import { drawCaptions, wrapVietnameseLines } from './captions.mjs';
import { prepareSketchAsset } from './sketch-tracer.mjs';
import { createSketchRuntime, drawMarkerHand, loadHandAssets } from './whiteboard-hand.mjs';

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const lerp = (a, b, u) => a + (b - a) * u;

let fontsRegistered = false;
export function ensureFontsRegistered() {
  if (fontsRegistered) return;
  for (const role of Object.keys(FONT_CATALOG)) {
    const { family, path: fontPath } = resolveFontFile(role);
    GlobalFonts.registerFromPath(fontPath, family);
  }
  fontsRegistered = true;
}

function applyEasing(u, mode = 'smooth') {
  const x = clamp(u, 0, 1);
  switch (mode) {
    case 'linear':
      return x;
    case 'out':
      return 1 - Math.pow(1 - x, 3);
    case 'in':
      return x * x * x;
    case 'bounce': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'smooth':
    default:
      return x * x * (3 - 2 * x);
  }
}

const NUMERIC_PROPS = ['x', 'y', 'w', 'h', 'scale', 'scaleX', 'scaleY', 'angle', 'alpha', 'progress'];

export function evaluateLayerAtTime(layer, localTime) {
  const state = { ...layer };
  const keys = layer.keys;
  if (!Array.isArray(keys) || !keys.length) return state;

  for (const prop of NUMERIC_PROPS) {
    const track = keys.filter(k => typeof k[prop] === 'number');
    if (!track.length) continue;
    if (localTime <= track[0].t) {
      state[prop] = track[0][prop];
      continue;
    }
    if (localTime >= track.at(-1).t) {
      state[prop] = track.at(-1)[prop];
      continue;
    }
    for (let i = 1; i < track.length; i++) {
      if (localTime <= track[i].t) {
        const a = track[i - 1];
        const b = track[i];
        const u = applyEasing((localTime - a.t) / Math.max(0.0001, b.t - a.t), b.easing || 'smooth');
        state[prop] = lerp(a[prop], b[prop], u);
        break;
      }
    }
  }

  return state;
}

function evaluateCamera(camera, localTime) {
  if (!camera?.keys?.length) return { x: 0, y: 0, zoom: 1 };
  const keys = camera.keys;
  if (localTime <= keys[0].t) return { x: keys[0].x || 0, y: keys[0].y || 0, zoom: keys[0].zoom || 1 };
  if (localTime >= keys.at(-1).t) return { x: keys.at(-1).x || 0, y: keys.at(-1).y || 0, zoom: keys.at(-1).zoom || 1 };
  for (let i = 1; i < keys.length; i++) {
    if (localTime <= keys[i].t) {
      const a = keys[i - 1];
      const b = keys[i];
      const u = applyEasing((localTime - a.t) / Math.max(0.0001, b.t - a.t), b.easing || 'smooth');
      return {
        x: lerp(a.x || 0, b.x || 0, u),
        y: lerp(a.y || 0, b.y || 0, u),
        zoom: lerp(a.zoom || 1, b.zoom || 1, u)
      };
    }
  }
  return { x: 0, y: 0, zoom: 1 };
}

function drawProgressivePath(ctx, points, lineWidth, color, progress = 1) {
  if (!points || points.length < 2 || progress <= 0) return null;
  const segLens = points.slice(1).map((pt, i) => Math.hypot(pt[0] - points[i][0], pt[1] - points[i][1]));
  const totalLen = segLens.reduce((a, b) => a + b, 0);
  const clamped = clamp(progress, 0, 1);
  let remaining = totalLen * clamped;
  let tipX = points[0][0];
  let tipY = points[0][1];

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);

  for (let i = 0; i < segLens.length && remaining > 0; i++) {
    const seg = Math.max(0.001, segLens[i]);
    const frac = Math.min(1, remaining / seg);
    tipX = lerp(points[i][0], points[i + 1][0], frac);
    tipY = lerp(points[i][1], points[i + 1][1], frac);
    ctx.lineTo(tipX, tipY);
    remaining -= seg;
  }
  ctx.stroke();
  ctx.restore();

  return clamped > 0.01 && clamped < 0.995 ? { localX: tipX, localY: tipY } : null;
}

function drawZoneConnector(ctx, fromZone, toZone, color, progress = 1) {
  if (!fromZone || !toZone || progress <= 0) return null;
  const dx = toZone.x - fromZone.x;
  const dy = toZone.y - fromZone.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 10) return null;

  const ux = dx / dist;
  const uy = dy / dist;
  const cx1 = fromZone.x + 640;
  const cy1 = fromZone.y + 360;
  const cx2 = toZone.x + 640;
  const cy2 = toZone.y + 360;

  // Đặt đầu & cuối mũi tên nằm gọn trong hành lang ngoài mép khung 1280x720 để không bị thò mẩu đỏ khi đứng yên tại zone
  const edgeOffset = Math.min(
    dist * 0.48,
    1 / Math.max(Math.abs(ux) / 656, Math.abs(uy) / 376)
  );
  const p0x = cx1 + ux * edgeOffset;
  const p0y = cy1 + uy * edgeOffset;
  const p2x = cx2 - ux * edgeOffset;
  const p2y = cy2 - uy * edgeOffset;
  const nx = -uy;
  const ny = ux;
  const ctrlX = (p0x + p2x) / 2 + nx * 36;
  const ctrlY = (p0y + p2y) / 2 + ny * 36;

  const curvePts = Array.from({ length: 18 }, (_, i) => {
    const t = i / 17;
    const inv = 1 - t;
    return [
      inv * inv * p0x + 2 * inv * t * ctrlX + t * t * p2x,
      inv * inv * p0y + 2 * inv * t * ctrlY + t * t * p2y
    ];
  });

  const tip = drawProgressivePath(ctx, curvePts, 6, color, progress);
  if (progress >= 0.94) {
    const prevPt = curvePts[curvePts.length - 2];
    const endPt = curvePts[curvePts.length - 1];
    const ang = Math.atan2(endPt[1] - prevPt[1], endPt[0] - prevPt[0]);
    const headLen = 15;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(endPt[0] - Math.cos(ang - 0.48) * headLen, endPt[1] - Math.sin(ang - 0.48) * headLen);
    ctx.lineTo(endPt[0], endPt[1]);
    ctx.lineTo(endPt[0] - Math.cos(ang + 0.48) * headLen, endPt[1] - Math.sin(ang + 0.48) * headLen);
    ctx.stroke();
    ctx.restore();
  }
  return tip;
}

function applyRetroTvFinish(ctx, sourceCanvas, width, height, intensity = 0.45) {
  if (!intensity || intensity <= 0) return;
  ctx.save();
  ctx.resetTransform();

  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.11 * intensity;
  ctx.drawImage(sourceCanvas, Math.max(1, Math.round(width / 960)), 0);

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = `rgba(0, 0, 0, ${(0.12 * intensity).toFixed(3)})`;
  const step = Math.max(3, Math.round(height / 240));
  for (let y = 0; y < height; y += step) {
    ctx.fillRect(0, y, width, 1);
  }

  const vig = ctx.createRadialGradient(width / 2, height / 2, width * 0.22, width / 2, height / 2, width * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, `rgba(0,0,0,${(0.32 * intensity).toFixed(3)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawStudioDebugOverlay(ctx, plane) {
  ctx.save();
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.22)';
  ctx.fillStyle = 'rgba(37, 99, 235, 0.68)';
  ctx.lineWidth = 1;
  ctx.font = `600 16px "${FONT_CATALOG.sans.family}"`;

  for (let x = 0; x <= plane.width; x += 160) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, plane.height);
    ctx.stroke();
    if (x > 0 && x < plane.width) ctx.fillText(String(x), x + 4, 18);
  }
  for (let y = 0; y <= plane.height; y += 160) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(plane.width, y);
    ctx.stroke();
    if (y > 0 && y < plane.height) ctx.fillText(String(y), 6, y - 4);
  }

  // Vùng an toàn phụ đề phía dưới
  const safeY = plane.height - (plane.isPortrait ? 380 : 160);
  ctx.strokeStyle = 'rgba(225, 29, 72, 0.45)';
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(40, safeY);
  ctx.lineTo(plane.width - 40, safeY);
  ctx.stroke();
  ctx.fillStyle = 'rgba(225, 29, 72, 0.8)';
  ctx.fillText('Vùng an toàn Phụ đề (Caption Safe Zone)', 46, safeY - 8);
  ctx.restore();
}

/**
 * Khởi tạo bộ vẽ khung hình (Frame Painter) cho toàn bộ dự án
 */
export async function createProjectPainter(project) {
  ensureFontsRegistered();

  const canvas = createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d');
  const postCopy = project.theme.retroTv > 0 ? createCanvas(project.width, project.height) : null;

  // Nạp sẵn tất cả ảnh vào bộ nhớ RAM một lần duy nhất
  const imageCache = new Map();
  const sketchAssetCache = new Map();
  const sketchRuntimeMap = new WeakMap();
  const sketchCacheRoot = path.join(project.baseDir || process.cwd(), '.cache', 'sketches');
  const handAssets = await loadHandAssets();
  const paperTexPath = path.join(ASSETS_DIR, 'textures', 'paper.png');
  let paperTex = null;
  if (project.theme.paperTexture && fs.existsSync(paperTexPath)) {
    paperTex = await loadImage(paperTexPath);
  }

  for (const shot of project.shots) {
    for (const layer of walkLayerTree(shot.layers)) {
      if (layer.type === 'image') {
        const full = resolveAssetPath(project.baseDir, layer.path);
        if (!imageCache.has(full)) imageCache.set(full, await loadImage(full));
      } else if (layer.type === 'sketch_image') {
        const full = resolveAssetPath(project.baseDir, layer.path);
        const baseImg = imageCache.get(full) || await loadImage(full);
        if (!imageCache.has(full)) imageCache.set(full, baseImg);
        const w = Math.round(layer.w || 460);
        const h = Math.round(layer.h || (w * baseImg.height) / baseImg.width);
        const key = `${full}:${w}x${h}`;
        let assetEntry = sketchAssetCache.get(key);
        if (!assetEntry) {
          const asset = await prepareSketchAsset(full, w, h, sketchCacheRoot);
          const [inkImg, colorImg] = await Promise.all([loadImage(asset.inkPath), loadImage(asset.colorPath)]);
          assetEntry = { w, h, meta: asset.meta, inkImg, colorImg };
          sketchAssetCache.set(key, assetEntry);
        }
        sketchRuntimeMap.set(
          layer,
          createSketchRuntime(assetEntry.meta, assetEntry.inkImg, assetEntry.colorImg, {
            colorReveal: layer.colorReveal || 'brush'
          })
        );
      }
    }
  }

  const plane = project.plane;
  const unitScale = project.width / plane.width;
  const handState = { x: plane.width + 120, y: plane.height + 140, engaged: false, idleTime: 0, alpha: 0, lastTime: -1 };

  function toViewportPoint(localX, localY) {
    const m = ctx.getTransform();
    return {
      x: (m.a * localX + m.c * localY + m.e) / unitScale,
      y: (m.b * localX + m.d * localY + m.f) / unitScale
    };
  }

  function renderLayerList(layers, shotLocalTime, globalTime, capturePen = false) {
    let activeScreenPen = null;

    for (const rawLayer of layers || []) {
      const from = rawLayer.from ?? 0;
      const to = rawLayer.to ?? Infinity;
      if (shotLocalTime < from || shotLocalTime > to) continue;

      const s = evaluateLayerAtTime(rawLayer, shotLocalTime);
      if ((s.alpha ?? 1) <= 0.001) continue;

      ctx.save();
      ctx.globalAlpha *= s.alpha ?? 1;
      ctx.translate((s.x || 0) + (s.pivotX || 0), (s.y || 0) + (s.pivotY || 0));
      if (s.angle) ctx.rotate(s.angle);
      const sx = (s.scale ?? 1) * (s.scaleX ?? 1);
      const sy = (s.scale ?? 1) * (s.scaleY ?? 1);
      if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
      if (s.pivotX || s.pivotY) ctx.translate(-(s.pivotX || 0), -(s.pivotY || 0));

      switch (s.type) {
        case 'group': {
          const childPen = renderLayerList(s.children, shotLocalTime, globalTime, capturePen);
          if (capturePen && childPen) activeScreenPen = childPen;
          break;
        }
        case 'image': {
          const full = resolveAssetPath(project.baseDir, s.path);
          const img = imageCache.get(full);
          if (img) {
            const w = s.w || 240;
            const h = s.h || (w * img.height) / img.width;
            if (s.blendMode && s.blendMode !== 'source-over') {
              ctx.globalCompositeOperation = s.blendMode;
            }
            if (s.shadow) {
              ctx.shadowColor = 'rgba(0,0,0,0.18)';
              ctx.shadowBlur = 16;
              ctx.shadowOffsetY = 6;
            }
            if (s.rounded > 0) {
              ctx.beginPath();
              ctx.roundRect(0, 0, w, h, s.rounded);
              ctx.clip();
            }
            ctx.drawImage(img, 0, 0, w, h);
          }
          break;
        }
        case 'sketch_image': {
          const full = resolveAssetPath(project.baseDir, s.path);
          const baseImg = imageCache.get(full);
          const w = Math.round(s.w || 460);
          const h = Math.round(s.h || (baseImg ? (w * baseImg.height) / baseImg.width : w * 0.75));
          let runtime = sketchRuntimeMap.get(rawLayer);
          if (!runtime) {
            const assetEntry = sketchAssetCache.get(`${full}:${w}x${h}`);
            if (assetEntry) {
              runtime = createSketchRuntime(assetEntry.meta, assetEntry.inkImg, assetEntry.colorImg);
              sketchRuntimeMap.set(rawLayer, runtime);
            }
          }
          if (runtime) {
            const p = typeof rawLayer.progress === 'number' || (Array.isArray(rawLayer.keys) && rawLayer.keys.some(k => typeof k.progress === 'number'))
              ? (s.progress ?? 1)
              : clamp((shotLocalTime - from) / (s.drawDuration || 2.8), 0, 1);
            const tip = runtime.renderSketchLayer(ctx, p, w, h);
            if (capturePen && tip) {
              activeScreenPen = toViewportPoint(tip.localX, tip.localY);
            }
          }
          break;
        }
        case 'text': {
          const fontFam = FONT_CATALOG[s.font || 'hand']?.family || FONT_CATALOG.hand.family;
          const fontSize = s.size || 52;
          ctx.font = `700 ${fontSize}px "${fontFam}"`;
          ctx.textBaseline = 'top';
          const writeProg = s.handWrite
            ? (typeof rawLayer.progress === 'number' && rawLayer.progress < 1
                ? s.progress
                : clamp((shotLocalTime - from) / (s.writeDuration || 1.2), 0, 1))
            : (s.progress ?? 1);
          const allLines = wrapVietnameseLines(ctx, s.text, s.w || 900);
          const lh = fontSize * 1.32;

          if (s.handWrite) {
            const lineWidths = allLines.map(l => Math.max(1, ctx.measureText(l).width));
            const totalW = lineWidths.reduce((a, b) => a + b, 0);
            const targetW = totalW * clamp(writeProg, 0, 1);
            if (targetW > 0.5) {
              if (s.boxColor) {
                const widest = Math.max(...lineWidths);
                const pad = s.boxPadding ?? 16;
                const boxX = s.align === 'center' ? -widest / 2 - pad : s.align === 'right' ? -widest - pad : -pad;
                ctx.fillStyle = s.boxColor;
                ctx.beginPath();
                ctx.roundRect(boxX, -pad * 0.65, widest + pad * 2, allLines.length * lh + pad * 1.3, 12);
                ctx.fill();
              }
              ctx.fillStyle = s.color || project.theme.ink;
              ctx.textAlign = s.align || 'left';
              let acc = 0;
              let tipX = 0;
              let tipY = fontSize * 0.58;

              for (let idx = 0; idx < allLines.length; idx++) {
                const lw = lineWidths[idx];
                const rem = targetW - acc;
                if (rem <= 0) break;
                const revW = Math.min(lw, rem);
                const leftX = s.align === 'center' ? -lw / 2 : s.align === 'right' ? -lw : 0;

                ctx.save();
                ctx.beginPath();
                ctx.rect(leftX - 8, idx * lh - fontSize * 0.35, revW + 14, lh + fontSize * 0.45);
                ctx.clip();
                ctx.fillText(allLines[idx], 0, idx * lh);
                ctx.restore();

                tipX = leftX + revW;
                tipY = idx * lh + fontSize * 0.58 + Math.sin(globalTime * 42) * (fontSize * 0.14);
                acc += lw;
              }

              if (capturePen && writeProg > 0.01 && writeProg < 0.995) {
                activeScreenPen = toViewportPoint(tipX, tipY);
              }
            }
          } else {
            const visibleChars = s.typewriter
              ? Math.max(0, Math.ceil(s.text.length * clamp(writeProg, 0, 1)))
              : s.text.length;
            const visibleStr = s.text.slice(0, visibleChars);
            if (visibleStr) {
              const lines = wrapVietnameseLines(ctx, visibleStr, s.w || 900);
              if (s.boxColor) {
                const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
                const pad = s.boxPadding ?? 16;
                const boxX = s.align === 'center' ? -widest / 2 - pad : s.align === 'right' ? -widest - pad : -pad;
                ctx.fillStyle = s.boxColor;
                ctx.beginPath();
                ctx.roundRect(boxX, -pad * 0.65, widest + pad * 2, lines.length * lh + pad * 1.3, 12);
                ctx.fill();
              }
              ctx.fillStyle = s.color || project.theme.ink;
              ctx.textAlign = s.align || 'left';
              lines.forEach((line, idx) => {
                ctx.fillText(line, 0, idx * lh);
              });
            }
          }
          break;
        }
        case 'callout': {
          const fontFam = FONT_CATALOG.hand.family;
          const fontSize = s.size || 30;
          ctx.font = `700 ${fontSize}px "${fontFam}"`;
          ctx.textBaseline = 'top';
          const pad = 22;
          const lines = wrapVietnameseLines(ctx, s.text, (s.w || 340) - pad * 2);
          const lh = fontSize * 1.34;
          const boxW = Math.min(s.w || 340, Math.max(140, Math.max(...lines.map(l => ctx.measureText(l).width)) + pad * 2));
          const boxH = lines.length * lh + pad * 1.8;

          ctx.fillStyle = s.kind === 'alert' ? '#FEF2F2' : (s.fill || '#FFFFFF');
          ctx.strokeStyle = s.kind === 'alert' ? '#DC2626' : project.theme.ink;
          ctx.lineWidth = 4;
          ctx.shadowColor = 'rgba(0,0,0,0.10)';
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 4;

          ctx.beginPath();
          ctx.roundRect(0, 0, boxW, boxH, 20);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.stroke();

          // Đuôi bong bóng thoại hoặc bóng suy nghĩ
          if (s.kind === 'thought') {
            const tx = s.tailDir === 'bottom-right' ? boxW - 42 : 42;
            for (const [dx, dy, r] of [[0, 14, 8], [-10, 30, 5]]) {
              ctx.beginPath();
              ctx.arc(tx + dx, boxH + dy, r, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          } else if (s.tailDir !== 'none') {
            const tx = s.tailDir === 'bottom-right' ? boxW - 56 : 36;
            ctx.beginPath();
            ctx.moveTo(tx, boxH - 2);
            ctx.lineTo(tx + (s.tailDir === 'bottom-right' ? 24 : -18), boxH + 26);
            ctx.lineTo(tx + 24, boxH - 2);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }

          ctx.fillStyle = s.kind === 'alert' ? '#B91C1C' : (s.color || '#1E1C1A');
          ctx.textAlign = 'center';
          lines.forEach((line, idx) => {
            ctx.fillText(line, boxW / 2, pad * 0.85 + idx * lh);
          });
          break;
        }
        case 'line': {
          const tip = drawProgressivePath(ctx, s.points, s.lineWidth || 6, s.color || project.theme.accent, s.progress ?? 1);
          if (capturePen && tip) activeScreenPen = toViewportPoint(tip.localX, tip.localY);
          break;
        }
        case 'underline': {
          const w = s.w || 220;
          const pts = [[0, 2], [w * 0.3, -2], [w * 0.65, 3], [w, -1]];
          const tip = drawProgressivePath(ctx, pts, s.lineWidth || 7, s.color || project.theme.accent, s.progress ?? 1);
          if (capturePen && tip) activeScreenPen = toViewportPoint(tip.localX, tip.localY);
          break;
        }
        case 'arrow': {
          const w = s.w || 220;
          const curvePts = Array.from({ length: 24 }, (_, i) => {
            const u = i / 23;
            return [w * u, -24 * Math.sin(u * Math.PI)];
          });
          const col = s.color || project.theme.accent;
          const lw = s.lineWidth || 6;
          const tip = drawProgressivePath(ctx, curvePts, lw, col, s.progress ?? 1);
          if (capturePen && tip) activeScreenPen = toViewportPoint(tip.localX, tip.localY);
          if ((s.progress ?? 1) > 0.92) {
            drawProgressivePath(ctx, [[w - 22, -12], [w, 0], [w - 18, 16]], lw, col, 1);
          }
          break;
        }
        case 'circle_highlight': {
          const rx = (s.w || 220) / 2;
          const ry = (s.h || 90) / 2;
          const pts = Array.from({ length: 36 }, (_, i) => {
            const ang = -Math.PI * 0.55 + (i / 35) * (Math.PI * 2.12);
            const wobble = 1 + Math.sin(i * 0.7) * 0.03;
            return [rx + Math.cos(ang) * rx * wobble, ry + Math.sin(ang) * ry * wobble];
          });
          const tip = drawProgressivePath(ctx, pts, s.lineWidth || 6, s.color || project.theme.accent, s.progress ?? 1);
          if (capturePen && tip) activeScreenPen = toViewportPoint(tip.localX, tip.localY);
          break;
        }
        case 'stat_card': {
          const w = s.w || 320;
          const h = s.h || 150;
          const accent = s.accentColor || project.theme.accent;
          const isDark = ['#111317', '#121418', '#18120E'].includes(project.theme.background);

          ctx.shadowColor = 'rgba(0,0,0,0.12)';
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 6;
          ctx.fillStyle = isDark ? '#1E232B' : '#FFFFFF';
          ctx.strokeStyle = accent;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(0, 0, w, h, 18);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.stroke();

          // Thanh nhấn phía trái
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.roundRect(0, 0, 12, h, [18, 0, 0, 18]);
          ctx.fill();

          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.font = `600 22px "${FONT_CATALOG.sans.family}"`;
          ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
          ctx.fillText(s.label, 28, 20);

          ctx.font = `700 48px "${FONT_CATALOG.sansBold.family}"`;
          ctx.fillStyle = accent;
          ctx.fillText(s.value, 28, 52);

          if (s.subtext) {
            ctx.font = `600 18px "${FONT_CATALOG.sans.family}"`;
            ctx.fillStyle = isDark ? '#CBD5E1' : '#475569';
            ctx.fillText(s.subtext, 28, 112);
          }
          break;
        }
        case 'rect':
        case 'ellipse':
        case 'path': {
          ctx.beginPath();
          if (s.type === 'rect') {
            ctx.roundRect(0, 0, s.w || 160, s.h || 100, s.radius || 0);
          } else if (s.type === 'ellipse') {
            const rw = (s.w || 160) / 2;
            const rh = (s.h || 100) / 2;
            ctx.ellipse(rw, rh, rw, rh, 0, 0, Math.PI * 2);
          } else if (Array.isArray(s.commands)) {
            for (const [op, ...vals] of s.commands) {
              if (op === 'M') ctx.moveTo(vals[0], vals[1]);
              else if (op === 'L') ctx.lineTo(vals[0], vals[1]);
              else if (op === 'Q') ctx.quadraticCurveTo(vals[0], vals[1], vals[2], vals[3]);
              else if (op === 'C') ctx.bezierCurveTo(vals[0], vals[1], vals[2], vals[3], vals[4], vals[5]);
              else if (op === 'Z') ctx.closePath();
            }
          }
          if (s.fill && s.fill !== 'none') {
            ctx.fillStyle = s.fill;
            ctx.fill();
          }
          if (s.stroke && s.stroke !== 'none' && (s.lineWidth ?? 4) > 0) {
            ctx.strokeStyle = s.stroke;
            ctx.lineWidth = s.lineWidth ?? 4;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
          break;
        }
      }

      ctx.restore();
    }

    return activeScreenPen;
  }

  return function paintFrame(globalTime, { showGrid = false, includeCaptions = true } = {}) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, project.width, project.height);
    ctx.scale(unitScale, unitScale);

    const shotIdxFound = project.shots.findIndex(s => globalTime >= s.start && globalTime < s.end);
    const shotIdx = shotIdxFound >= 0 ? shotIdxFound : project.shots.length - 1;
    const shot = project.shots[shotIdx];

    // 1. Nền giấy / bảng
    ctx.fillStyle = shot?.background || project.theme.background;
    ctx.fillRect(0, 0, plane.width, plane.height);

    if (paperTex) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(paperTex, 0, 0, plane.width, plane.height);
      ctx.restore();
    }

    if (project.theme.grid) {
      ctx.save();
      const isDark = ['#111317', '#121418', '#18120E'].includes(project.theme.background);
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(71, 85, 105, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 32; x < plane.width; x += 64) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plane.height);
      }
      for (let y = 32; y < plane.height; y += 64) {
        ctx.moveTo(0, y);
        ctx.lineTo(plane.width, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    let screenPen = null;

    // 2. Vẽ các layer (Chế độ Standard theo từng shot hoặc Chế độ Infinite Whiteboard kiểu Web5Ngay)
    if (shot) {
      const localTime = Math.max(0, globalTime - shot.start);
      const cam = evaluateCamera(shot.camera, localTime);

      if (project.mode === 'whiteboard') {
        const curZone = shot.boardZone || { x: 0, y: 0, zoom: 1 };
        const prevZone = shotIdx > 0 ? (project.shots[shotIdx - 1].boardZone || { x: 0, y: 0, zoom: 1 }) : curZone;
        const panDur = 0.65;
        const panU = shotIdx > 0 ? applyEasing(localTime / panDur, 'smooth') : 1;

        const zx = lerp(prevZone.x || 0, curZone.x || 0, panU);
        const zy = lerp(prevZone.y || 0, curZone.y || 0, panU);
        const zz = lerp(prevZone.zoom || 1, curZone.zoom || 1, panU);

        const effZoom = Math.max(0.1, zz * (cam.zoom || 1));
        const worldCenterX = zx + plane.width / 2 + (cam.x || 0);
        const worldCenterY = zy + plane.height / 2 + (cam.y || 0);

        const halfW = plane.width / (2 * effZoom);
        const halfH = plane.height / (2 * effZoom);
        const viewLeft = worldCenterX - halfW;
        const viewRight = worldCenterX + halfW;
        const viewTop = worldCenterY - halfH;
        const viewBottom = worldCenterY + halfH;

        ctx.save();
        ctx.translate(plane.width / 2, plane.height / 2);
        ctx.scale(effZoom, effZoom);
        ctx.translate(-worldCenterX, -worldCenterY);

        // Vẽ các vùng đã hoàn thành trước đó còn nằm trong tầm nhìn camera (cộng mũi tên nối)
        for (let k = 0; k < shotIdx; k++) {
          const prevShot = project.shots[k];
          const kz = prevShot.boardZone || { x: 0, y: 0 };
          const margin = 200;
          const visible =
            kz.x + plane.width + margin >= viewLeft &&
            kz.x - margin <= viewRight &&
            kz.y + plane.height + margin >= viewTop &&
            kz.y - margin <= viewBottom;

          if (k > 0 && prevShot.connectorFromPrev) {
            drawZoneConnector(ctx, project.shots[k - 1].boardZone || { x: 0, y: 0 }, kz, project.theme.accent, 1);
          }

          if (visible) {
            ctx.save();
            ctx.translate(kz.x, kz.y);
            renderLayerList(prevShot.layers, Math.max(0, prevShot.end - prevShot.start), prevShot.end, false);
            ctx.restore();
          }
        }

        // Vẽ mũi tên nối từ zone trước sang zone hiện tại
        if (shotIdx > 0 && shot.connectorFromPrev) {
          const connProg = clamp(localTime / 0.6, 0, 1);
          const connTip = drawZoneConnector(ctx, prevZone, curZone, project.theme.accent, connProg);
          if (connTip) {
            screenPen = toViewportPoint(connTip.localX, connTip.localY);
          }
        }

        // Vẽ nội dung zone hiện tại & lấy tọa độ ngòi bút đang vẽ
        ctx.save();
        ctx.translate(curZone.x || 0, curZone.y || 0);
        const curPen = renderLayerList(shot.layers, localTime, globalTime, true);
        if (curPen) screenPen = curPen;
        ctx.restore();

        ctx.restore();
      } else {
        ctx.save();
        if (cam.zoom !== 1 || cam.x !== 0 || cam.y !== 0) {
          ctx.translate(plane.width / 2, plane.height / 2);
          ctx.scale(cam.zoom, cam.zoom);
          ctx.translate(-plane.width / 2 - cam.x, -plane.height / 2 - cam.y);
        }

        const curPen = renderLayerList(shot.layers, localTime, globalTime, true);
        if (curPen) screenPen = curPen;
        ctx.restore();

        // Hiệu ứng chuyển cảnh đầu mỗi shot (0.22s đầu tiên)
        if (shot.transition && shot.transition !== 'cut' && localTime < 0.24 && shot.start > 0) {
          const u = 1 - localTime / 0.24;
          ctx.save();
          if (shot.transition === 'flash') {
            ctx.fillStyle = `rgba(255, 255, 255, ${(u * 0.65).toFixed(3)})`;
            ctx.fillRect(0, 0, plane.width, plane.height);
          } else if (shot.transition === 'fade') {
            ctx.fillStyle = project.theme.background;
            ctx.globalAlpha = u;
            ctx.fillRect(0, 0, plane.width, plane.height);
          }
          ctx.restore();
        }
      }
    }

    // 2.5. Hậu kỳ CRT Retro TV (nếu có) & Phụ đề Tiếng Việt (đặt trước lớp bàn tay để tay không bị phụ đề đè cắt)
    if (postCopy && project.theme.retroTv > 0) {
      const pctx = postCopy.getContext('2d');
      pctx.clearRect(0, 0, project.width, project.height);
      pctx.drawImage(canvas, 0, 0);
      applyRetroTvFinish(ctx, postCopy, project.width, project.height, project.theme.retroTv);
      ctx.resetTransform();
      ctx.scale(unitScale, unitScale);
    }

    if (includeCaptions) {
      const capFont = FONT_CATALOG[project.captionConfig?.font || 'sansBold']?.family || FONT_CATALOG.sansBold.family;
      drawCaptions(ctx, project, globalTime, capFont);
    }

    // 3. Bàn tay cầm bút dạ vẽ bảng trắng (luôn trượt rút ra mép dưới-phải, tuyệt đối không làm mờ bóng ma)
    const dt = handState.lastTime >= 0 ? globalTime - handState.lastTime : -1;
    const isSequential = dt > 0 && dt < 0.15;
    const parkOffscreen = project.handConfig?.parkOffscreen !== false;

    if (screenPen) {
      handState.idleTime = 0;
      if (isSequential) {
        if (!handState.engaged && parkOffscreen) {
          handState.x = screenPen.x + 180;
          handState.y = plane.height + 140;
          handState.engaged = true;
        } else if (!handState.engaged) {
          handState.x = screenPen.x;
          handState.y = screenPen.y;
          handState.engaged = true;
        }
        handState.x = lerp(handState.x, screenPen.x, 0.52);
        handState.y = lerp(handState.y, screenPen.y, 0.52);
      } else {
        handState.x = screenPen.x;
        handState.y = screenPen.y;
        handState.engaged = true;
      }
      handState.alpha = 1;
    } else if (isSequential && handState.engaged) {
      if (parkOffscreen) {
        handState.idleTime += dt;
        if (handState.idleTime < 0.14) {
          handState.x += dt * 45;
          handState.y += dt * 65;
        } else {
          handState.x += dt * 520;
          handState.y += dt * 1350;
          if (handState.y > plane.height + 80 || handState.x > plane.width + 140) {
            handState.engaged = false;
            handState.alpha = 0;
          }
        }
      } else {
        handState.alpha = Math.max(0, handState.alpha - dt * 5);
        if (handState.alpha <= 0.01) handState.engaged = false;
      }
    } else {
      handState.engaged = false;
      handState.alpha = 0;
    }
    handState.lastTime = globalTime;

    if (handState.engaged && handState.alpha > 0.01) {
      drawMarkerHand(ctx, handState.x, handState.y, globalTime, handState.alpha, project.handConfig, handAssets);
    }

    // 4. Lưới tọa độ hỗ trợ căn chỉnh trong Local Web Studio
    if (showGrid) {
      drawStudioDebugOverlay(ctx, plane);
    }

    return canvas;
  };
}
