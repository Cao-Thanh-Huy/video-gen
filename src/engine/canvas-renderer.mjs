import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { ASSETS_DIR, FONT_CATALOG, resolveFontFile } from '../core/config.mjs';
import { resolveAssetPath } from '../core/schema.mjs';
import { wrapVietnameseLines } from './captions.mjs';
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

const NUMERIC_PROPS = ['x', 'y', 'w', 'h', 'scale', 'alpha', 'progress'];

function sampleTrack(keys, prop, localTime, fallback) {
  const track = keys.filter(k => typeof k[prop] === 'number');
  if (!track.length) return fallback;
  if (localTime <= track[0].t) return track[0][prop];
  if (localTime >= track.at(-1).t) return track.at(-1)[prop];
  for (let i = 1; i < track.length; i++) {
    if (localTime <= track[i].t) {
      const a = track[i - 1];
      const b = track[i];
      const u = applyEasing((localTime - a.t) / Math.max(0.0001, b.t - a.t), b.easing || 'smooth');
      return lerp(a[prop], b[prop], u);
    }
  }
  return fallback;
}

export function evaluateLayerAtTime(layer, localTime) {
  const state = { ...layer };
  const keys = layer.keys;
  if (!Array.isArray(keys) || !keys.length) return state;

  for (const prop of NUMERIC_PROPS) {
    state[prop] = sampleTrack(keys, prop, localTime, state[prop]);
  }
  return state;
}

function evaluateCamera(camera, localTime) {
  const keys = camera?.keys;
  if (!keys?.length) return { x: 0, y: 0, zoom: 1 };
  return {
    x: sampleTrack(keys, 'x', localTime, 0),
    y: sampleTrack(keys, 'y', localTime, 0),
    zoom: sampleTrack(keys, 'zoom', localTime, 1)
  };
}

function samplePathPoint(points, progress = 1) {
  if (!points || points.length < 2) return null;
  const segLens = points.slice(1).map((pt, i) => Math.hypot(pt[0] - points[i][0], pt[1] - points[i][1]));
  const totalLen = segLens.reduce((a, b) => a + b, 0);
  const clamped = clamp(progress, 0, 1);
  if (clamped <= 0) return { localX: points[0][0], localY: points[0][1] };
  if (clamped >= 1) return { localX: points.at(-1)[0], localY: points.at(-1)[1] };
  let remaining = totalLen * clamped;
  for (let i = 0; i < segLens.length; i++) {
    const seg = Math.max(0.001, segLens[i]);
    if (remaining <= seg || i === segLens.length - 1) {
      const frac = Math.min(1, remaining / seg);
      return {
        localX: lerp(points[i][0], points[i + 1][0], frac),
        localY: lerp(points[i][1], points[i + 1][1], frac)
      };
    }
    remaining -= seg;
  }
  return { localX: points.at(-1)[0], localY: points.at(-1)[1] };
}

function drawProgressivePath(ctx, points, lineWidth, color, progress = 1) {
  if (!points || points.length < 2) return null;
  const clamped = clamp(progress, 0, 1);
  if (clamped > 0) {
    const segLens = points.slice(1).map((pt, i) => Math.hypot(pt[0] - points[i][0], pt[1] - points[i][1]));
    const totalLen = segLens.reduce((a, b) => a + b, 0);
    let remaining = totalLen * clamped;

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
      ctx.lineTo(lerp(points[i][0], points[i + 1][0], frac), lerp(points[i][1], points[i + 1][1], frac));
      remaining -= seg;
    }
    ctx.stroke();
    ctx.restore();
  }
  return samplePathPoint(points, clamped);
}

function drawZoneConnector(ctx, fromZone, toZone, color, progress = 1, plane = null) {
  if (!fromZone || !toZone) return null;
  const dx = toZone.x - fromZone.x;
  const dy = toZone.y - fromZone.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 10) return null;

  const halfW = (plane?.width || 1280) / 2;
  const halfH = (plane?.height || 720) / 2;
  const edgeX = halfW + 16;
  const edgeY = halfH + 16;

  const ux = dx / dist;
  const uy = dy / dist;
  const cx1 = fromZone.x + halfW;
  const cy1 = fromZone.y + halfH;
  const cx2 = toZone.x + halfW;
  const cy2 = toZone.y + halfH;

  // Đặt đầu & cuối mũi tên nằm gọn trong hành lang ngoài mép khung plane để không bị thò mẩu đỏ khi đứng yên tại zone
  const edgeOffset = Math.min(
    dist * 0.48,
    1 / Math.max(Math.abs(ux) / edgeX, Math.abs(uy) / edgeY)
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

  const curTip = progress > 0 ? drawProgressivePath(ctx, curvePts, 6, color, progress) : samplePathPoint(curvePts, 0);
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
  return {
    curPt: curTip,
    startPt: { localX: curvePts[0][0], localY: curvePts[0][1] },
    endPt: { localX: curvePts[curvePts.length - 1][0], localY: curvePts[curvePts.length - 1][1] }
  };
}

function drawAccentCard(ctx, x, y, w, h, {
  radius = 20,
  fill = '#FFFFFF',
  border = '#DC2626',
  strip = null,
  stripW = 10,
  lineWidth = 4,
  shadowBlur = 14,
  shadowAlpha = 0.12
} = {}) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = border;
  ctx.lineWidth = lineWidth;
  ctx.shadowColor = `rgba(0,0,0,${shadowAlpha})`;
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetY = 5;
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
  ctx.restore();
}

/**
 * Tách nét & lưu cache trước toàn bộ sketch_image trên luồng chính để các worker song song dùng lại tức thì
 */
export async function prepareProjectSketches(project) {
  const sketchCacheRoot = path.join(project.baseDir || process.cwd(), '.cache', 'sketches');
  const seen = new Set();

  for (const shot of project.shots || []) {
    for (const layer of shot.layers || []) {
      if (layer.type !== 'sketch_image' || !layer.path) continue;
      const full = resolveAssetPath(project.baseDir, layer.path);
      const w = Math.round(layer.w || 460);
      let h = layer.h ? Math.round(layer.h) : 0;
      if (!h) {
        const img = await loadImage(full);
        const aspect = img.width && img.height ? (img.height / img.width) : 0.75;
        h = Math.round(w * aspect);
      }
      const key = `${full}:${w}x${h}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await prepareSketchAsset(full, w, h, sketchCacheRoot);
    }
  }
}

/**
 * Khởi tạo bộ vẽ khung hình (Frame Painter) cho toàn bộ dự án
 */
export async function createProjectPainter(project) {
  ensureFontsRegistered();

  const canvas = createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d');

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
    for (const layer of shot.layers) {
      if (layer.type === 'sketch_image') {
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

  function toViewportPoint(localX, localY) {
    const m = ctx.getTransform();
    return {
      x: (m.a * localX + m.c * localY + m.e) / unitScale,
      y: (m.b * localX + m.d * localY + m.f) / unitScale
    };
  }

  function resolveHandPose(penSpans, localTime) {
    const spans = (penSpans || []).filter(Boolean).sort((a, b) => a.tStart - b.tStart);
    if (!spans.length) return null;

    const parkOffscreen = project.handConfig?.parkOffscreen !== false;
    const entryDur = 0.26;
    const exitDur = 0.42;
    const maxBridgeGap = 1.15;

    let activeIdx = -1;
    for (let i = 0; i < spans.length; i++) {
      if (localTime >= spans[i].tStart - 1e-6 && localTime <= spans[i].tEnd + 1e-6) {
        activeIdx = i;
      }
    }

    if (activeIdx >= 0) {
      const cur = spans[activeIdx];
      if (activeIdx > 0 && spans[activeIdx - 1].tEnd > cur.tStart) {
        const dtSince = localTime - cur.tStart;
        if (dtSince < 0.12) {
          const u = applyEasing(dtSince / 0.12, 'smooth');
          return {
            x: lerp(spans[activeIdx - 1].curPt.x, cur.curPt.x, u),
            y: lerp(spans[activeIdx - 1].curPt.y, cur.curPt.y, u),
            alpha: 1
          };
        }
      }
      return { x: cur.curPt.x, y: cur.curPt.y, alpha: 1 };
    }

    const enterTo = (sp, u) => {
      const sx = parkOffscreen ? sp.startPt.x + 85 : sp.startPt.x;
      const sy = parkOffscreen ? Math.min(plane.height + 110, sp.startPt.y + 260) : sp.startPt.y;
      return {
        x: lerp(sx, sp.startPt.x, u),
        y: lerp(sy, sp.startPt.y, u),
        alpha: parkOffscreen ? clamp(u * 1.35, 0, 1) : u
      };
    };

    const exitFrom = (sp, u) => ({
      x: lerp(sp.endPt.x, parkOffscreen ? sp.endPt.x + 105 : sp.endPt.x, u),
      y: lerp(sp.endPt.y, parkOffscreen ? plane.height + 115 : sp.endPt.y, u),
      alpha: 1 - u
    });

    const first = spans[0];
    if (localTime < first.tStart) {
      const dtBefore = first.tStart - localTime;
      return dtBefore <= entryDur ? enterTo(first, applyEasing(1 - dtBefore / entryDur, 'out')) : null;
    }

    const last = spans[spans.length - 1];
    let prev = null;
    for (const sp of spans) {
      if (sp.tEnd < localTime && (!prev || sp.tEnd > prev.tEnd)) prev = sp;
    }
    const next = spans.find(sp => sp.tStart > localTime) || null;

    if (!next) {
      const sinceLast = localTime - (prev ? prev.tEnd : last.tEnd);
      return sinceLast <= exitDur ? exitFrom(prev || last, applyEasing(sinceLast / exitDur, 'in')) : null;
    }

    if (!prev) {
      const dtBefore = next.tStart - localTime;
      return dtBefore <= entryDur ? enterTo(next, applyEasing(1 - dtBefore / entryDur, 'out')) : null;
    }

    const gap = next.tStart - prev.tEnd;
    if (gap <= maxBridgeGap) {
      const u = applyEasing((localTime - prev.tEnd) / Math.max(0.001, gap), 'smooth');
      const dist = Math.hypot(next.startPt.x - prev.endPt.x, next.startPt.y - prev.endPt.y);
      const lift = Math.min(22, dist * 0.045) * Math.sin(u * Math.PI);
      return {
        x: lerp(prev.endPt.x, next.startPt.x, u),
        y: lerp(prev.endPt.y, next.startPt.y, u) - lift,
        alpha: 1
      };
    }

    if (localTime - prev.tEnd <= exitDur) {
      return exitFrom(prev, applyEasing((localTime - prev.tEnd) / exitDur, 'in'));
    }
    if (next.tStart - localTime <= entryDur) {
      return enterTo(next, applyEasing(1 - (next.tStart - localTime) / entryDur, 'out'));
    }
    return null;
  }

  function progressWindow(rawLayer, defaultDur) {
    const pTrack = (rawLayer.keys || []).filter(k => typeof k.progress === 'number');
    if (pTrack.length >= 2) {
      return [pTrack[0].t, pTrack[pTrack.length - 1].t];
    }
    const from = rawLayer.from ?? 0;
    return [from, from + defaultDur];
  }

  function renderLayerList(layers, shotLocalTime, globalTime, penSpans = null) {
    for (const rawLayer of layers || []) {
      const from = rawLayer.from ?? 0;
      const to = rawLayer.to ?? Infinity;
      const isHandLayer =
        (rawLayer.type === 'sketch_image' && typeof rawLayer.progress !== 'number') ||
        (rawLayer.type === 'text' && Boolean(rawLayer.handWrite) && typeof rawLayer.progress !== 'number') ||
        ((rawLayer.type === 'underline' || rawLayer.type === 'arrow' || rawLayer.type === 'circle_highlight') && typeof rawLayer.progress !== 'number');

      const isVisibleAtTime = shotLocalTime >= from && shotLocalTime <= to;
      if (!isVisibleAtTime && !(penSpans && isHandLayer)) continue;

      const s = evaluateLayerAtTime(rawLayer, shotLocalTime);
      const shouldPaint = isVisibleAtTime && (s.alpha ?? 1) > 0.001;
      if (!shouldPaint && !(penSpans && isHandLayer)) continue;

      ctx.save();
      ctx.globalAlpha *= s.alpha ?? 1;
      ctx.translate(s.x || 0, s.y || 0);
      if ((s.scale ?? 1) !== 1) ctx.scale(s.scale, s.scale);

      switch (s.type) {
        case 'sketch_image': {
          const full = resolveAssetPath(project.baseDir, s.path);
          const baseImg = imageCache.get(full);
          const w = Math.round(s.w || 460);
          const h = Math.round(s.h || (baseImg ? (w * baseImg.height) / baseImg.width : w * 0.75));
          let runtime = sketchRuntimeMap.get(rawLayer);
          if (!runtime) {
            const assetEntry = sketchAssetCache.get(`${full}:${w}x${h}`);
            if (assetEntry) {
              runtime = createSketchRuntime(assetEntry.meta, assetEntry.inkImg, assetEntry.colorImg, {
                colorReveal: s.colorReveal || 'brush'
              });
              sketchRuntimeMap.set(rawLayer, runtime);
            }
          }
          if (runtime) {
            const hasProgKeys = Array.isArray(rawLayer.keys) && rawLayer.keys.some(k => typeof k.progress === 'number');
            const dur = s.drawDuration || 2.8;
            const p = (typeof rawLayer.progress === 'number' || hasProgKeys)
              ? (s.progress ?? 1)
              : clamp((shotLocalTime - from) / dur, 0, 1);
            const tip = shouldPaint ? runtime.renderSketchLayer(ctx, p, w, h) : null;
            if (penSpans && isHandLayer) {
              const [tStart, tEnd] = progressWindow(rawLayer, dur);
              const startLocal = runtime.getTipAt(0, w, h);
              const endLocal = runtime.getTipAt(1, w, h);
              const curLocal = tip || runtime.getTipAt(p, w, h);
              penSpans.push({
                tStart,
                tEnd,
                startPt: toViewportPoint(startLocal.localX, startLocal.localY),
                endPt: toViewportPoint(endLocal.localX, endLocal.localY),
                curPt: toViewportPoint(curLocal.localX, curLocal.localY)
              });
            }
          }
          break;
        }
        case 'text': {
          const fontFam = FONT_CATALOG[s.font || 'hand']?.family || FONT_CATALOG.hand.family;
          const fontSize = s.size || 52;
          ctx.font = `700 ${fontSize}px "${fontFam}"`;
          ctx.textBaseline = 'top';
          const dur = s.writeDuration || 1.2;
          const rawProg = s.handWrite
            ? (typeof rawLayer.progress === 'number' && rawLayer.progress < 1
                ? s.progress
                : clamp((shotLocalTime - from) / dur, 0, 1))
            : (s.progress ?? 1);
          const writeProg = s.handWrite ? applyEasing(rawProg, 'smooth') : rawProg;
          const allLines = wrapVietnameseLines(ctx, s.text, s.w || 900);
          const lh = fontSize * 1.32;

          if (s.handWrite) {
            const lineWidths = allLines.map(l => Math.max(1, ctx.measureText(l).width));
            const totalW = lineWidths.reduce((a, b) => a + b, 0);
            const lineLeft = idx => (s.align === 'center' ? -lineWidths[idx] / 2 : s.align === 'right' ? -lineWidths[idx] : 0);
            const textTipAt = (u) => {
              const target = totalW * clamp(u, 0, 1);
              let acc = 0;
              let tipX = lineLeft(0);
              let tipY = fontSize * 0.58;
              for (let idx = 0; idx < allLines.length; idx++) {
                const lw = lineWidths[idx];
                const rem = target - acc;
                if (rem <= 0 && idx > 0) break;
                const revW = clamp(rem, 0, lw);
                tipX = lineLeft(idx) + revW;
                tipY = idx * lh + fontSize * 0.58;
                if (idx > 0 && revW < 24 && rem > 0) {
                  const blend = revW / 24;
                  const prevEndX = lineLeft(idx - 1) + lineWidths[idx - 1];
                  const prevEndY = (idx - 1) * lh + fontSize * 0.58;
                  tipX = lerp(prevEndX, tipX, blend);
                  tipY = lerp(prevEndY, tipY, blend);
                }
                if (rem <= lw) break;
                acc += lw;
              }
              return { localX: tipX, localY: tipY };
            };

            const targetW = totalW * clamp(writeProg, 0, 1);
            if (shouldPaint && targetW > 0.5) {
              ctx.fillStyle = s.color || project.theme.ink;
              ctx.textAlign = s.align || 'left';
              let acc = 0;
              for (let idx = 0; idx < allLines.length; idx++) {
                const lw = lineWidths[idx];
                const rem = targetW - acc;
                if (rem <= 0) break;
                const revW = Math.min(lw, rem);
                ctx.save();
                ctx.beginPath();
                ctx.rect(lineLeft(idx) - 8, idx * lh - fontSize * 0.35, revW + 14, lh + fontSize * 0.45);
                ctx.clip();
                ctx.fillText(allLines[idx], 0, idx * lh);
                ctx.restore();
                acc += lw;
              }
            }

            if (penSpans && isHandLayer && allLines.length > 0) {
              const [tStart, tEnd] = progressWindow(rawLayer, dur);
              const startLocal = textTipAt(0);
              const endLocal = textTipAt(1);
              const curLocal = textTipAt(writeProg);
              penSpans.push({
                tStart,
                tEnd,
                startPt: toViewportPoint(startLocal.localX, startLocal.localY),
                endPt: toViewportPoint(endLocal.localX, endLocal.localY),
                curPt: toViewportPoint(curLocal.localX, curLocal.localY)
              });
            }
          } else if (shouldPaint) {
            ctx.fillStyle = s.color || project.theme.ink;
            ctx.textAlign = s.align || 'left';
            allLines.forEach((line, idx) => {
              ctx.fillText(line, 0, idx * lh);
            });
          }
          break;
        }
        case 'callout': {
          const fontFam = FONT_CATALOG.hand.family;
          const fontSize = s.size || 30;
          ctx.font = `700 ${fontSize}px "${fontFam}"`;
          ctx.textBaseline = 'top';
          const pad = fontSize >= 32 ? 26 : 22;
          const maxW = s.w || 340;
          const lines = wrapVietnameseLines(ctx, s.text, maxW - pad * 2 - 8);
          const lh = fontSize * 1.34;
          const measuredMax = Math.max(0, ...lines.map(l => ctx.measureText(l).width));
          const boxW = s.fullWidth ? maxW : Math.min(maxW, Math.max(160, measuredMax + pad * 2 + 8));
          const boxH = lines.length * lh + pad * 1.72;
          const boxX = (s.align === 'center' && !s.fullWidth) ? (maxW - boxW) / 2 : 0;

          const calloutPalette =
            (s.kind === 'alert' || s.accentColor === '#DC2626')
              ? { fill: '#FEF2F2', border: '#DC2626', strip: '#DC2626', text: '#991B1B' }
              : s.accentColor === '#15803D'
                ? { fill: '#F0FDF4', border: '#15803D', strip: '#15803D', text: '#14532D' }
                : s.accentColor === '#D97706'
                  ? { fill: '#FFFBEB', border: '#D97706', strip: '#D97706', text: '#92400E' }
                  : { fill: '#F8FAFC', border: '#334155', strip: '#0284C7', text: '#1E1C1A' };

          drawAccentCard(ctx, boxX, 0, boxW, boxH, {
            radius: 20,
            fill: s.fill || calloutPalette.fill,
            border: s.strokeColor || calloutPalette.border,
            strip: (s.tailDir === 'none' || s.accentColor)
              ? ((s.accentColor && s.accentColor !== '#1E1C1A') ? s.accentColor : calloutPalette.strip)
              : null,
            stripW: 10,
            lineWidth: 4,
            shadowBlur: 12,
            shadowAlpha: 0.10
          });

          ctx.fillStyle = s.fill || calloutPalette.fill;
          ctx.strokeStyle = s.strokeColor || calloutPalette.border;
          ctx.lineWidth = 4;
          if (s.kind === 'thought') {
            const tx = s.tailDir === 'bottom-right' ? boxX + boxW - 42 : boxX + 42;
            for (const [dx, dy, r] of [[0, 14, 8], [-10, 30, 5]]) {
              ctx.beginPath();
              ctx.arc(tx + dx, boxH + dy, r, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          } else if (s.tailDir !== 'none') {
            const tx = s.tailDir === 'bottom-right' ? boxX + boxW - 56 : boxX + 36;
            ctx.beginPath();
            ctx.moveTo(tx, boxH - 2);
            ctx.lineTo(tx + (s.tailDir === 'bottom-right' ? 24 : -18), boxH + 26);
            ctx.lineTo(tx + 24, boxH - 2);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }

          ctx.fillStyle = s.color || calloutPalette.text;
          ctx.textAlign = 'center';
          lines.forEach((line, idx) => {
            ctx.fillText(line, boxX + 4 + (boxW - 4) / 2, pad * 0.84 + idx * lh);
          });
          break;
        }
        case 'underline': {
          const w = s.w || 220;
          const pts = [[0, 2], [w * 0.3, -2], [w * 0.65, 3], [w, -1]];
          const p = s.progress ?? 1;
          const curLocal = shouldPaint
            ? drawProgressivePath(ctx, pts, s.lineWidth || 7, s.color || project.theme.accent, p)
            : samplePathPoint(pts, p);
          if (penSpans && isHandLayer && curLocal) {
            const [tStart, tEnd] = progressWindow(rawLayer, 0.5);
            const startLocal = samplePathPoint(pts, 0);
            const endLocal = samplePathPoint(pts, 1);
            penSpans.push({
              tStart,
              tEnd,
              startPt: toViewportPoint(startLocal.localX, startLocal.localY),
              endPt: toViewportPoint(endLocal.localX, endLocal.localY),
              curPt: toViewportPoint(curLocal.localX, curLocal.localY)
            });
          }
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
          const p = s.progress ?? 1;
          const curLocal = shouldPaint
            ? drawProgressivePath(ctx, curvePts, lw, col, p)
            : samplePathPoint(curvePts, p);
          if (shouldPaint && p > 0.92) {
            drawProgressivePath(ctx, [[w - 22, -12], [w, 0], [w - 18, 16]], lw, col, 1);
          }
          if (penSpans && isHandLayer && curLocal) {
            const [tStart, tEnd] = progressWindow(rawLayer, 0.45);
            const startLocal = samplePathPoint(curvePts, 0);
            const endLocal = samplePathPoint(curvePts, 1);
            penSpans.push({
              tStart,
              tEnd,
              startPt: toViewportPoint(startLocal.localX, startLocal.localY),
              endPt: toViewportPoint(endLocal.localX, endLocal.localY),
              curPt: toViewportPoint(curLocal.localX, curLocal.localY)
            });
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
          const p = s.progress ?? 1;
          const curLocal = shouldPaint
            ? drawProgressivePath(ctx, pts, s.lineWidth || 6, s.color || project.theme.accent, p)
            : samplePathPoint(pts, p);
          if (penSpans && isHandLayer && curLocal) {
            const [tStart, tEnd] = progressWindow(rawLayer, 0.6);
            const startLocal = samplePathPoint(pts, 0);
            const endLocal = samplePathPoint(pts, 1);
            penSpans.push({
              tStart,
              tEnd,
              startPt: toViewportPoint(startLocal.localX, startLocal.localY),
              endPt: toViewportPoint(endLocal.localX, endLocal.localY),
              curPt: toViewportPoint(curLocal.localX, curLocal.localY)
            });
          }
          break;
        }
        case 'stat_card': {
          const w = s.w || 320;
          const h = s.h || 150;
          const accent = s.accentColor || project.theme.accent;

          drawAccentCard(ctx, 0, 0, w, h, {
            radius: 18,
            fill: '#FFFFFF',
            border: accent,
            strip: accent,
            stripW: 12,
            lineWidth: 4,
            shadowBlur: 14,
            shadowAlpha: 0.12
          });

          const isTall = h >= 185;
          const isHero = w >= 900 && h >= 205;
          const padX = isHero ? 38 : (isTall ? 32 : 28);
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.font = `600 ${isHero ? 30 : (isTall ? 25 : 22)}px "${FONT_CATALOG.sans.family}"`;
          ctx.fillStyle = '#64748B';
          ctx.fillText(s.label, padX, isHero ? 24 : (isTall ? 22 : 20));

          ctx.font = `700 ${isHero ? 68 : (isTall ? 54 : 50)}px "${FONT_CATALOG.sansBold.family}"`;
          ctx.fillStyle = accent;
          ctx.fillText(s.value, padX, isHero ? 64 : (isTall ? 58 : 52));

          if (s.subtext) {
            ctx.font = `600 ${isHero ? 27 : (isTall ? 24 : 20)}px "${FONT_CATALOG.sans.family}"`;
            ctx.fillStyle = '#475569';
            ctx.fillText(s.subtext, padX, isHero ? 148 : (isTall ? 132 : 114));
          }
          break;
        }
        case 'cta_card': {
          const w = s.w || 1100;
          const h = s.h || 220;
          const accent = s.accentColor || project.theme.accent || '#DC2626';
          const isCompact = w < 760;
          const radius = isCompact ? 22 : 24;

          drawAccentCard(ctx, 0, 0, w, h, {
            radius,
            fill: s.fill || '#FFFFFF',
            border: accent,
            strip: accent,
            stripW: 10,
            lineWidth: 4.5,
            shadowBlur: 16,
            shadowAlpha: 0.12
          });

          const drawPillBtn = (pillX, pillY, pillW, pillH, iconR, fontSize) => {
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
            ctx.fill();

            const iconCx = pillX + Math.round(pillH * 0.44);
            const iconCy = pillY + pillH / 2;
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(iconCx, iconCy, iconR, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = accent;
            ctx.lineWidth = isCompact ? 3.5 : 4.2;
            ctx.lineCap = 'round';
            const cross = Math.round(iconR * 0.48);
            ctx.beginPath();
            ctx.moveTo(iconCx - cross, iconCy);
            ctx.lineTo(iconCx + cross, iconCy);
            ctx.moveTo(iconCx, iconCy - cross);
            ctx.lineTo(iconCx, iconCy + cross);
            ctx.stroke();

            ctx.fillStyle = '#FFFFFF';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
            ctx.fillText(s.buttonText || 'Follow kênh', iconCx + iconR + 12, iconCy + 1);
          };

          if (isCompact) {
            const btnFont = 23;
            ctx.font = `700 ${btnFont}px "${FONT_CATALOG.sansBold.family}"`;
            const btnTextWidth = ctx.measureText(s.buttonText || 'Follow kênh').width;
            const pillH = 52;
            const pillW = Math.min(w - 48, Math.max(216, btnTextWidth + 78));
            const pillX = (w - pillW) / 2;

            const textMaxW = w - 40;
            const centerTxtX = (w + 8) / 2;
            const titleText = s.title || 'Theo dõi tập tiếp theo';
            ctx.font = `700 23px "${FONT_CATALOG.sansBold.family}"`;
            const titleLines = wrapVietnameseLines(ctx, titleText, textMaxW).slice(0, 2);
            ctx.font = `600 18px "${FONT_CATALOG.sans.family}"`;
            const subLines = s.subtext ? wrapVietnameseLines(ctx, s.subtext, textMaxW).slice(0, 1) : [];

            const gapToBtn = 14;
            const stackH = titleLines.length * 29 + (subLines.length ? 26 : 0) + gapToBtn + pillH;
            let curY = Math.max(16, Math.round((h - stackH) / 2));

            ctx.textBaseline = 'top';
            ctx.textAlign = 'center';
            ctx.fillStyle = project.theme.ink || '#1E1C1A';
            ctx.font = `700 23px "${FONT_CATALOG.sansBold.family}"`;
            for (const line of titleLines) {
              ctx.fillText(line, centerTxtX, curY);
              curY += 29;
            }
            if (subLines[0]) {
              ctx.fillStyle = '#475569';
              ctx.font = `600 18px "${FONT_CATALOG.sans.family}"`;
              ctx.fillText(subLines[0], centerTxtX, curY + 3);
              curY += 26;
            }

            drawPillBtn(pillX, curY + gapToBtn, pillW, pillH, 13, btnFont);
          } else {
            ctx.font = `700 32px "${FONT_CATALOG.sansBold.family}"`;
            const btnTextWidth = ctx.measureText(s.buttonText || 'Follow kênh').width;
            const pillW = Math.min(w * 0.42, Math.max(250, btnTextWidth + 104));
            const pillH = Math.min(92, h - 56);
            const pillX = w - pillW - 30;
            const pillY = (h - pillH) / 2;

            drawPillBtn(pillX, pillY, pillW, pillH, 19, 31);

            const textMaxW = pillX - 52;
            const titleText = s.title || 'Theo dõi tập tiếp theo';
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            ctx.fillStyle = project.theme.ink || '#1E1C1A';
            ctx.font = `700 38px "${FONT_CATALOG.sansBold.family}"`;
            const titleLines = wrapVietnameseLines(ctx, titleText, textMaxW);
            let curY = s.subtext ? 34 : (h - titleLines.length * 46) / 2;
            titleLines.slice(0, 2).forEach((line) => {
              ctx.fillText(line, 36, curY);
              curY += 46;
            });

            if (s.subtext) {
              ctx.fillStyle = '#475569';
              ctx.font = `600 26px "${FONT_CATALOG.sans.family}"`;
              const subLines = wrapVietnameseLines(ctx, s.subtext, textMaxW);
              curY += 8;
              subLines.slice(0, 2).forEach((line) => {
                ctx.fillText(line, 36, curY);
                curY += 34;
              });
            }
          }
          break;
        }
      }

      ctx.restore();
    }
  }

  return function paintFrame(globalTime) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, project.width, project.height);
    ctx.scale(unitScale, unitScale);

    const shotIdxFound = project.shots.findIndex(s => globalTime >= s.start && globalTime < s.end);
    const shotIdx = shotIdxFound >= 0 ? shotIdxFound : project.shots.length - 1;
    const shot = project.shots[shotIdx];

    // 1. Nền giấy bảng trắng
    ctx.fillStyle = shot?.background || project.theme.background;
    ctx.fillRect(0, 0, plane.width, plane.height);

    if (paperTex) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(paperTex, 0, 0, plane.width, plane.height);
      ctx.restore();
    }

    let handPose = null;

    // 2. Vẽ các vùng trên bảng trắng Infinite Whiteboard kiểu Web5Ngay
    if (shot) {
      const localTime = Math.max(0, globalTime - shot.start);
      const cam = evaluateCamera(shot.camera, localTime);

      const curZone = shot.boardZone || { x: 0, y: 0, zoom: 1 };
      const prevZone = shotIdx > 0 ? (project.shots[shotIdx - 1].boardZone || { x: 0, y: 0, zoom: 1 }) : curZone;
      const panDur = 0.44;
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

      const penSpans = [];

      ctx.save();
      ctx.translate(plane.width / 2, plane.height / 2);
      ctx.scale(effZoom, effZoom);
      ctx.translate(-worldCenterX, -worldCenterY);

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
          drawZoneConnector(ctx, project.shots[k - 1].boardZone || { x: 0, y: 0 }, kz, project.theme.accent, 1, plane);
        }

        if (visible) {
          ctx.save();
          ctx.translate(kz.x, kz.y);
          renderLayerList(prevShot.layers, Math.max(0, prevShot.end - prevShot.start), prevShot.end, null);
          ctx.restore();
        }
      }

      if (shotIdx > 0 && shot.connectorFromPrev) {
        const connDur = 0.34;
        const connProg = applyEasing(localTime / connDur, 'smooth');
        const connInfo = drawZoneConnector(ctx, prevZone, curZone, project.theme.accent, connProg, plane);
        if (connInfo) {
          penSpans.push({
            tStart: 0,
            tEnd: connDur,
            startPt: toViewportPoint(connInfo.startPt.localX, connInfo.startPt.localY),
            endPt: toViewportPoint(connInfo.endPt.localX, connInfo.endPt.localY),
            curPt: toViewportPoint(connInfo.curPt.localX, connInfo.curPt.localY)
          });
        }
      }

      ctx.save();
      ctx.translate(curZone.x || 0, curZone.y || 0);
      renderLayerList(shot.layers, localTime, globalTime, penSpans);
      ctx.restore();

      ctx.restore();
      handPose = resolveHandPose(penSpans, localTime);
    }

    // 3. Bàn tay H3 cầm bút dạ vẽ bảng trắng (phi trạng thái, khớp 1:1 với mực)
    if (handPose && handPose.alpha > 0.01) {
      drawMarkerHand(ctx, handPose.x, handPose.y, globalTime, handPose.alpha, project.handConfig, handAssets);
    }

    return canvas;
  };
}
