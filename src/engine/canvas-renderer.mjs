import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { ASSETS_DIR, FONT_CATALOG, resolveFontFile } from '../core/config.mjs';
import { resolveAssetPath } from '../core/schema.mjs';
import { wrapVietnameseLines } from './captions.mjs';
import {
  applyEasing,
  boilSeed,
  clamp,
  computeEntranceTransform,
  computeIdleTransform,
  lerp,
  pseudoRand
} from './motion-fx.mjs';
import { drawBotMascotCard } from './bot-mascot.mjs';
import { createMidnightCapitalPainter } from './midnight-capital.mjs';
import {
  computeTradeRMeterBounds,
  drawLiveCandlestick,
  drawLiveEquity,
  drawTradeGrid100,
  evaluateLiveTradeMetrics
} from './live-charts.mjs';
import { drawChapterBumper, drawKaraokeCaptions, drawPersistentHud } from './overlays.mjs';
import { prepareSketchAsset } from './sketch-tracer.mjs';
import { drawSceneTransitionOverlay } from './transitions.mjs';
import {
  drawStyledCard,
  paintThemeBackground,
  resolveSemanticAccent,
  resolveThemePreset
} from './themes.mjs';
import {
  computeScreenShake,
  drawHighlighter,
  drawMysteryTradeCards,
  drawRMeter,
  drawRollingCounter,
  drawStampVerdict
} from './vfx.mjs';
import { createSketchRuntime, drawMarkerHand, loadHandAssets } from './whiteboard-hand.mjs';

let fontsRegistered = false;
export function ensureFontsRegistered() {
  if (fontsRegistered) return;
  for (const role of Object.keys(FONT_CATALOG)) {
    const { family, path: fontPath } = resolveFontFile(role);
    GlobalFonts.registerFromPath(fontPath, family);
  }
  fontsRegistered = true;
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
  if (clamped <= 0) return { localX: points[0][0], localY: points[0][1], angle: 0 };
  if (clamped >= 1) return { localX: points.at(-1)[0], localY: points.at(-1)[1], angle: 0 };
  let remaining = totalLen * clamped;
  for (let i = 0; i < segLens.length; i++) {
    const seg = Math.max(0.001, segLens[i]);
    if (remaining <= seg || i === segLens.length - 1) {
      const frac = Math.min(1, remaining / seg);
      const dx = points[i + 1][0] - points[i][0];
      const dy = points[i + 1][1] - points[i][1];
      return {
        localX: lerp(points[i][0], points[i + 1][0], frac),
        localY: lerp(points[i][1], points[i + 1][1], frac),
        angle: clamp(Math.atan2(dy, dx) * 0.1, -0.12, 0.12)
      };
    }
    remaining -= seg;
  }
  return { localX: points.at(-1)[0], localY: points.at(-1)[1], angle: 0 };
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

  const baseTheme = resolveThemePreset(project.theme);
  if (baseTheme.id === 'midnight-capital') {
    return createMidnightCapitalPainter(project);
  }
  let theme = baseTheme;
  const vfxEnabled = project.visualStyle?.vfx !== false;
  const wobbleEnabled = project.visualStyle?.wobble !== false && baseTheme.roughBorder !== false;

  const canvas = createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d');

  const imageCache = new Map();
  const sketchAssetCache = new Map();
  const sketchRuntimeMap = new WeakMap();
  const sketchCacheRoot = path.join(project.baseDir || process.cwd(), '.cache', 'sketches');
  const handAssets = await loadHandAssets();
  const paperTexPath = path.join(ASSETS_DIR, 'textures', 'paper.png');
  let paperTex = null;
  if (theme.paperTexture && !theme.isDark && fs.existsSync(paperTexPath)) {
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
            alpha: 1,
            angle: cur.angle || 0,
            lifted: true
          };
        }
      }
      return {
        x: cur.curPt.x,
        y: cur.curPt.y,
        alpha: 1,
        angle: cur.angle || 0,
        lifted: Boolean(cur.lifted)
      };
    }

    const enterTo = (sp, u) => {
      const sx = parkOffscreen ? sp.startPt.x + 85 : sp.startPt.x;
      const sy = parkOffscreen ? Math.min(plane.height + 110, sp.startPt.y + 260) : sp.startPt.y;
      return {
        x: lerp(sx, sp.startPt.x, u),
        y: lerp(sy, sp.startPt.y, u),
        alpha: parkOffscreen ? clamp(u * 1.35, 0, 1) : u,
        angle: 0,
        lifted: true
      };
    };

    const exitFrom = (sp, u) => ({
      x: lerp(sp.endPt.x, parkOffscreen ? sp.endPt.x + 105 : sp.endPt.x, u),
      y: lerp(sp.endPt.y, parkOffscreen ? plane.height + 115 : sp.endPt.y, u),
      alpha: 1 - u,
      angle: 0,
      lifted: true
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
      const lift = Math.min(26, dist * 0.05) * Math.sin(u * Math.PI);
      return {
        x: lerp(prev.endPt.x, next.startPt.x, u),
        y: lerp(prev.endPt.y, next.startPt.y, u) - lift,
        alpha: 1,
        angle: 0,
        lifted: true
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
    const curBoil = boilSeed(globalTime, wobbleEnabled, 6);

    for (let layerIdx = 0; layerIdx < (layers || []).length; layerIdx++) {
      const rawLayer = layers[layerIdx];
      const from = rawLayer.from ?? 0;
      const to = rawLayer.to ?? Infinity;
      const isHandLayer =
        (rawLayer.type === 'sketch_image' && typeof rawLayer.progress !== 'number') ||
        (rawLayer.type === 'text' && Boolean(rawLayer.handWrite) && typeof rawLayer.progress !== 'number') ||
        ((rawLayer.type === 'underline' || rawLayer.type === 'arrow' || rawLayer.type === 'circle_highlight') && typeof rawLayer.progress !== 'number');

      const isVisibleAtTime = shotLocalTime >= from && shotLocalTime <= to;
      if (!isVisibleAtTime && !(penSpans && isHandLayer)) continue;

      const s = evaluateLayerAtTime(rawLayer, shotLocalTime);
      const enterTf = computeEntranceTransform(rawLayer, shotLocalTime);
      const idleTf = computeIdleTransform(rawLayer, shotLocalTime, globalTime);
      const effAlpha = (s.alpha ?? 1) * enterTf.alpha;
      const shouldPaint = isVisibleAtTime && effAlpha > 0.001;
      if (!shouldPaint && !(penSpans && isHandLayer)) continue;

      ctx.save();
      ctx.globalAlpha *= effAlpha;
      const effScale = (s.scale ?? 1) * enterTf.scale * idleTf.scale;
      const baseX = (s.x || 0) + enterTf.dx + idleTf.dx;
      const baseY = (s.y || 0) + enterTf.dy + idleTf.dy;

      // Scale quanh tâm hộp nếu có w & h và dùng entrance/idle scale để hiệu ứng pop/pulse cân đối
      if (effScale !== 1 && s.w && s.h && (enterTf.scale !== 1 || idleTf.scale !== 1)) {
        const cx = baseX + s.w / 2;
        const cy = baseY + s.h / 2;
        ctx.translate(cx, cy);
        if (idleTf.rot) ctx.rotate(idleTf.rot);
        ctx.scale(effScale, effScale);
        ctx.translate(-s.w / 2, -s.h / 2);
      } else {
        ctx.translate(baseX, baseY);
        if (idleTf.rot) ctx.rotate(idleTf.rot);
        if (effScale !== 1) ctx.scale(effScale, effScale);
      }

      switch (s.type) {
        case 'highlighter': {
          if (shouldPaint) {
            const dur = s.drawDuration || 0.48;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - from) / dur, 0, 1);
            drawHighlighter(ctx, 0, 0, s.w || 260, s.h || 42, p, s.color || theme.highlight, s.skew ?? -0.06);
          }
          break;
        }
        case 'live_candlestick': {
          if (shouldPaint) {
            const dur = s.drawDuration || 3.4;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - from) / dur, 0, 1);
            const chartInfo = drawLiveCandlestick(ctx, s, p, shotLocalTime, globalTime, theme, vfxEnabled);
            if (penSpans && chartInfo?.handSpan) {
              const hs = chartInfo.handSpan;
              penSpans.push({
                tStart: hs.tStart,
                tEnd: hs.tEnd,
                startPt: toViewportPoint(hs.startLocal.localX, hs.startLocal.localY),
                endPt: toViewportPoint(hs.endLocal.localX, hs.endLocal.localY),
                curPt: toViewportPoint(hs.curLocal.localX, hs.curLocal.localY),
                angle: 0.05,
                lifted: false
              });
            }
          }
          break;
        }
        case 'live_equity': {
          if (shouldPaint) {
            const dur = s.drawDuration || 3.0;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - from) / dur, 0, 1);
            drawLiveEquity(ctx, s, p, globalTime, theme);
          }
          break;
        }
        case 'trade_grid_100': {
          if (shouldPaint) {
            drawTradeGrid100(ctx, s, shotLocalTime, globalTime, theme);
          }
          break;
        }
        case 'stamp_verdict': {
          if (shouldPaint) {
            const dur = s.stampDuration || 0.52;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - from) / dur, 0, 1);
            const w = s.w || 276;
            const h = s.h || 88;
            drawStampVerdict(ctx, w / 2, h / 2, {
              text: s.text || 'TP HIT',
              subtext: s.subtext || '',
              color: s.color || theme.green,
              progress: p,
              theme,
              width: w,
              height: h
            });
          }
          break;
        }
        case 'bot_mascot': {
          if (shouldPaint) {
            const dur = s.syncDuration || s.drawDuration || 3.4;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - (s.syncFrom ?? from)) / dur, 0, 1);
            drawBotMascotCard(ctx, s, p, shotLocalTime, globalTime, theme);
          }
          break;
        }
        case 'r_meter': {
          if (shouldPaint) {
            const dur = s.syncDuration || 3.4;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - (s.syncFrom ?? from)) / dur, 0, 1);
            const live = s.trade
              ? evaluateLiveTradeMetrics(s.trade, p, { dramaRatio: s.dramaRatio ?? null })
              : { liveR: s.liveR ?? 0 };
            const bounds = s.trade ? computeTradeRMeterBounds(s.trade) : { minR: -1.0, maxR: 2.0 };
            drawRMeter(ctx, s.w || 414, s.h || 68, {
              liveR: live.liveR,
              minR: s.minR ?? bounds.minR,
              maxR: s.maxR ?? bounds.maxR,
              globalTime,
              theme,
              boil: curBoil + layerIdx * 5
            });
          }
          break;
        }
        case 'mystery_hook': {
          if (shouldPaint) {
            drawMysteryTradeCards(ctx, s, shotLocalTime, globalTime, theme);
          }
          break;
        }
        case 'rolling_counter': {
          if (shouldPaint) {
            const dur = s.countDuration || 2.8;
            const p = typeof s.progress === 'number'
              ? s.progress
              : clamp((shotLocalTime - (s.syncFrom ?? from)) / dur, 0, 1);
            const liveMetrics = s.trade
              ? evaluateLiveTradeMetrics(s.trade, p, { dramaRatio: s.dramaRatio ?? null })
              : null;
            drawRollingCounter(ctx, s.w || 380, s.h || 148, {
              label: s.label,
              startValue: s.startValue ?? 0,
              endValue: s.endValue ?? 0,
              liveValue: liveMetrics ? liveMetrics.liveNet : null,
              liveSub: liveMetrics ? liveMetrics.liveR : null,
              livePrice: liveMetrics ? liveMetrics.curPrice : null,
              priceDigits: s.trade?.digits ?? 2,
              prefix: s.prefix ?? '$',
              suffix: s.suffix ?? '',
              decimals: s.decimals ?? 2,
              showSign: s.showSign ?? true,
              subStart: s.subStart,
              subEnd: s.subEnd,
              subSuffix: s.subSuffix ?? 'R',
              subNote: s.subNote || '',
              accent: s.accentColor,
              progress: p,
              theme,
              boil: curBoil + layerIdx * 7
            });
          }
          break;
        }
        case 'compare_panel': {
          if (shouldPaint) {
            const w = s.w || 540;
            const h = s.h || 440;
            const accent = resolveSemanticAccent(s.accentColor || (s.tone === 'bad' ? 'red' : 'green'), theme);
            const fill = s.tone === 'bad'
              ? (theme.isDark ? 'rgba(127, 29, 29, 0.28)' : '#FFF5F5')
              : (theme.isDark ? 'rgba(20, 83, 45, 0.28)' : '#F0FDF4');
            drawStyledCard(ctx, 0, 0, w, h, theme, {
              radius: 20,
              fill,
              border: accent,
              strip: accent,
              stripW: 11,
              lineWidth: 3.5,
              boil: curBoil + layerIdx * 11,
              pseudoRand
            });

            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillStyle = accent;
            ctx.font = `700 26px "${FONT_CATALOG.sansBold.family}"`;
            ctx.fillText(s.title || '', 30, 26);

            const items = Array.isArray(s.items) ? s.items : [];
            const stepDelay = s.itemStagger || 0.42;
            const itemGap = Math.min(72, Math.floor((h - 94) / Math.max(1, items.length)));
            items.forEach((txt, idx) => {
              const iStart = from + 0.35 + idx * stepDelay;
              const iu = clamp((shotLocalTime - iStart) / 0.36, 0, 1);
              if (iu <= 0.01) return;
              const easeU = applyEasing(iu, 'out');
              const iy = 78 + idx * itemGap;
              ctx.save();
              ctx.globalAlpha *= easeU;
              if (s.highlightIndex === idx) {
                drawHighlighter(ctx, 26, iy - 4, w - 58, 34, clamp((shotLocalTime - iStart - 0.25) / 0.45, 0, 1), theme.highlight);
              }
              ctx.fillStyle = theme.ink;
              ctx.font = `600 21px "${FONT_CATALOG.hand.family}"`;
              const prefix = s.tone === 'bad' ? '✕  ' : '✓  ';
              const lines = wrapVietnameseLines(ctx, `${prefix}${txt}`, w - 56);
              lines.slice(0, 2).forEach((ln, li) => {
                ctx.fillText(ln, 30, iy + li * 28);
              });
              ctx.restore();
            });
          }
          break;
        }
        case 'step_card': {
          if (shouldPaint) {
            const w = s.w || 356;
            const h = s.h || 340;
            const accent = resolveSemanticAccent(s.accentColor || 'sky', theme);
            drawStyledCard(ctx, 0, 0, w, h, theme, {
              radius: 20,
              border: accent,
              strip: accent,
              stripW: 10,
              lineWidth: 3.5,
              boil: curBoil + layerIdx * 9,
              pseudoRand
            });

            // Huy hiệu số thứ tự 01 / 02 / 03
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.roundRect(28, 26, 60, 42, 12);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(s.stepNumber || '01'), 58, 48);

            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillStyle = theme.ink;
            ctx.font = `700 24px "${FONT_CATALOG.sansBold.family}"`;
            const tLines = wrapVietnameseLines(ctx, s.title || '', w - 54);
            tLines.slice(0, 2).forEach((ln, li) => {
              ctx.fillText(ln, 28, 86 + li * 31);
            });

            if (s.body) {
              ctx.fillStyle = theme.muted;
              ctx.font = `600 20px "${FONT_CATALOG.hand.family}"`;
              const bLines = wrapVietnameseLines(ctx, s.body, w - 54);
              const bStartY = 86 + Math.min(2, tLines.length) * 32 + 12;
              bLines.slice(0, 4).forEach((ln, li) => {
                ctx.fillText(ln, 28, bStartY + li * 28);
              });
            }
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

            // Trong dark mode, đặt nền giấy trắng mềm bo góc dưới tranh minh họa vẽ tay để nét mực rõ đẹp
            if (shouldPaint && theme.isDark) {
              ctx.save();
              ctx.fillStyle = 'rgba(250, 248, 243, 0.96)';
              ctx.beginPath();
              ctx.roundRect(-10, -10, w + 20, h + 20, 20);
              ctx.fill();
              ctx.restore();
            }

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
                curPt: toViewportPoint(curLocal.localX, curLocal.localY),
                angle: curLocal.angle || 0,
                lifted: Boolean(curLocal.lifted)
              });
            }
          }
          break;
        }
        case 'text': {
          const isRevealed = typeof s.revealAt === 'number' && s.revealText && shotLocalTime >= s.revealAt;
          const activeText = isRevealed ? s.revealText : s.text;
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
          const allLines = wrapVietnameseLines(ctx, activeText, s.w || 900);
          const lh = fontSize * 1.32;
          const textColor = resolveSemanticAccent((isRevealed && s.revealColor) ? s.revealColor : (s.color || theme.ink), theme);

          if (isRevealed && shouldPaint) {
            // Đổi sang tiêu đề chốt kết quả ngay đúng giây chạm TP/SL với hiệu ứng pop bật rõ nét
            const revU = clamp((shotLocalTime - s.revealAt) / 0.34, 0, 1);
            const popScale = 0.88 + 0.12 * applyEasing(revU, 'out-back');
            ctx.save();
            ctx.translate(0, fontSize * 0.5);
            ctx.scale(popScale, popScale);
            ctx.translate(0, -fontSize * 0.5);
            ctx.fillStyle = textColor;
            ctx.textAlign = s.align || 'left';
            allLines.forEach((line, idx) => {
              ctx.fillText(line, 0, idx * lh);
            });
            ctx.restore();
            break;
          }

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
              ctx.fillStyle = textColor;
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
                curPt: toViewportPoint(curLocal.localX, curLocal.localY),
                angle: 0.04,
                lifted: false
              });
            }
          } else if (shouldPaint) {
            ctx.fillStyle = textColor;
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

          const isRed = s.kind === 'alert' || s.accentColor === '#DC2626' || s.accentColor === 'red';
          const isGreen = s.accentColor === '#15803D' || s.accentColor === 'green';
          const isAmber = s.accentColor === '#D97706' || s.accentColor === 'amber';

          const calloutPalette = isRed
            ? {
                fill: theme.isDark ? 'rgba(127, 29, 29, 0.36)' : '#FEF2F2',
                border: theme.red,
                strip: theme.red,
                text: theme.isDark ? '#FECACA' : '#991B1B'
              }
            : isGreen
              ? {
                  fill: theme.isDark ? 'rgba(20, 83, 45, 0.36)' : '#F0FDF4',
                  border: theme.green,
                  strip: theme.green,
                  text: theme.isDark ? '#BBF7D0' : '#14532D'
                }
              : isAmber
                ? {
                    fill: theme.isDark ? 'rgba(120, 53, 15, 0.36)' : '#FFFBEB',
                    border: theme.amber,
                    strip: theme.amber,
                    text: theme.isDark ? '#FDE68A' : '#92400E'
                  }
                : {
                    fill: theme.isDark ? 'rgba(30, 41, 59, 0.85)' : '#F8FAFC',
                    border: theme.cardBorder,
                    strip: theme.sky,
                    text: theme.ink
                  };

          drawStyledCard(ctx, boxX, 0, boxW, boxH, theme, {
            radius: 20,
            fill: s.fill || calloutPalette.fill,
            border: s.strokeColor || calloutPalette.border,
            strip: (s.tailDir === 'none' || s.accentColor)
              ? ((s.accentColor && s.accentColor !== '#1E1C1A') ? resolveSemanticAccent(s.accentColor, theme) : calloutPalette.strip)
              : null,
            stripW: 10,
            lineWidth: 3.8,
            shadowBlur: 12,
            shadowAlpha: 0.10,
            boil: curBoil + layerIdx * 5,
            pseudoRand
          });

          ctx.fillStyle = s.fill || calloutPalette.fill;
          ctx.strokeStyle = s.strokeColor || calloutPalette.border;
          ctx.lineWidth = 3.8;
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
          const isRev = typeof s.revealAt === 'number' && s.revealColor && shotLocalTime >= s.revealAt;
          const col = resolveSemanticAccent(isRev ? s.revealColor : (s.color || theme.accent), theme);
          const flashExtra = isRev ? Math.max(0, 1 - (shotLocalTime - s.revealAt) / 0.35) * 2.5 : 0;
          const curLocal = shouldPaint
            ? drawProgressivePath(ctx, pts, (s.lineWidth || 7) + flashExtra, col, p)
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
              curPt: toViewportPoint(curLocal.localX, curLocal.localY),
              angle: curLocal.angle || 0,
              lifted: false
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
          const col = resolveSemanticAccent(s.color || theme.accent, theme);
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
              curPt: toViewportPoint(curLocal.localX, curLocal.localY),
              angle: curLocal.angle || 0,
              lifted: false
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
          const col = resolveSemanticAccent(s.color || theme.accent, theme);
          const curLocal = shouldPaint
            ? drawProgressivePath(ctx, pts, s.lineWidth || 6, col, p)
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
              curPt: toViewportPoint(curLocal.localX, curLocal.localY),
              angle: curLocal.angle || 0,
              lifted: false
            });
          }
          break;
        }
        case 'stat_card': {
          const w = s.w || 320;
          const h = s.h || 150;
          const accent = resolveSemanticAccent(s.accentColor || theme.accent, theme);

          drawStyledCard(ctx, 0, 0, w, h, theme, {
            radius: 18,
            border: accent,
            strip: accent,
            stripW: 12,
            lineWidth: 3.6,
            shadowBlur: 14,
            shadowAlpha: 0.12,
            boil: curBoil + layerIdx * 13,
            pseudoRand
          });

          const isTall = h >= 185;
          const isHero = w >= 900 && h >= 205;
          const isNarrow = w <= 360;
          const padX = isHero ? 38 : (isNarrow ? 24 : (isTall ? 32 : 28));
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.font = `600 ${isHero ? 30 : (isNarrow ? 17 : (isTall ? 25 : 22))}px "${FONT_CATALOG.sans.family}"`;
          ctx.fillStyle = theme.muted;
          ctx.fillText(s.label, padX, isHero ? 24 : (isNarrow ? 18 : (isTall ? 22 : 20)));

          ctx.font = `700 ${isHero ? 68 : (isNarrow ? 40 : (isTall ? 54 : 50))}px "${FONT_CATALOG.sansBold.family}"`;
          ctx.fillStyle = accent;
          ctx.fillText(s.value, padX, isHero ? 64 : (isNarrow ? 48 : (isTall ? 58 : 52)));

          if (s.subtext) {
            ctx.font = `600 ${isHero ? 27 : (isNarrow ? 17 : (isTall ? 24 : 20))}px "${FONT_CATALOG.sans.family}"`;
            ctx.fillStyle = theme.muted;
            ctx.fillText(s.subtext, padX, isHero ? 148 : (isNarrow ? 106 : (isTall ? 132 : 114)));
          }
          break;
        }
        case 'cta_card': {
          const w = s.w || 1100;
          const h = s.h || 220;
          const accent = resolveSemanticAccent(s.accentColor || theme.accent || '#DC2626', theme);
          const isCompact = w < 760;
          const radius = isCompact ? 22 : 24;

          drawStyledCard(ctx, 0, 0, w, h, theme, {
            radius,
            fill: s.fill || theme.cardBg,
            border: accent,
            strip: accent,
            stripW: 10,
            lineWidth: 4.0,
            shadowBlur: 16,
            shadowAlpha: 0.12,
            boil: curBoil + layerIdx * 17,
            pseudoRand
          });

          const clickAt = typeof s.clickAt === 'number' ? s.clickAt : null;
          const isClicked = clickAt !== null && shotLocalTime >= clickAt;
          const sinceClick = isClicked ? shotLocalTime - clickAt : -1;
          const activeBtnColor = isClicked ? (theme.green || '#15803D') : accent;

          const ageSinceShow = Math.max(0, shotLocalTime - from - 0.4);
          let btnBeat = (s.pulseButton !== false && ageSinceShow > 0 && !isClicked)
            ? 1 + 0.045 * Math.sin(ageSinceShow * 6.2)
            : 1;
          if (isClicked && sinceClick < 0.35) {
            // Hiệu ứng bấm lún xuống rồi nảy bung lên khi click!
            btnBeat = sinceClick < 0.12
              ? lerp(1, 0.90, sinceClick / 0.12)
              : lerp(0.90, 1.0, applyEasing((sinceClick - 0.12) / 0.23, 'out-back'));
          }

          const drawPillBtn = (pillX, pillY, pillW, pillH, iconR, fontSize) => {
            const btnCx = pillX + pillW / 2;
            const btnCy = pillY + pillH / 2;

            // Vòng sóng ripple & tia sáng vàng bung quanh nút đúng khoảnh khắc bấm Follow!
            if (isClicked && sinceClick < 0.85) {
              const rU = clamp(sinceClick / 0.65, 0, 1);
              ctx.save();
              ctx.strokeStyle = '#FACC15';
              ctx.globalAlpha *= (1 - rU) * 0.85;
              ctx.lineWidth = 3.5;
              ctx.beginPath();
              ctx.roundRect(pillX - rU * 18, pillY - rU * 12, pillW + rU * 36, pillH + rU * 24, (pillH + rU * 24) / 2);
              ctx.stroke();

              // 8 tia sáng vàng nhỏ bung ra
              for (let ray = 0; ray < 8; ray++) {
                const ang = (ray / 8) * Math.PI * 2;
                const d1 = 16 + rU * 28;
                const d2 = d1 + 10 * (1 - rU);
                ctx.beginPath();
                ctx.moveTo(btnCx + Math.cos(ang) * (pillW * 0.45 + d1 * 0.5), btnCy + Math.sin(ang) * (pillH * 0.5 + d1 * 0.4));
                ctx.lineTo(btnCx + Math.cos(ang) * (pillW * 0.45 + d2 * 0.8), btnCy + Math.sin(ang) * (pillH * 0.5 + d2 * 0.7));
                ctx.stroke();
              }
              ctx.restore();
            }

            ctx.save();
            ctx.translate(btnCx, btnCy);
            ctx.scale(btnBeat, btnBeat);
            ctx.translate(-btnCx, -btnCy);

            ctx.fillStyle = activeBtnColor;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
            ctx.fill();

            const iconCx = pillX + Math.round(pillH * 0.44);
            const iconCy = pillY + pillH / 2;
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(iconCx, iconCy, iconR, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = activeBtnColor;
            ctx.lineWidth = isCompact ? 3.5 : 4.2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            if (isClicked) {
              // Dấu tick xanh đã Follow!
              const r = Math.round(iconR * 0.5);
              ctx.beginPath();
              ctx.moveTo(iconCx - r, iconCy + 1);
              ctx.lineTo(iconCx - r * 0.2, iconCy + r * 0.85);
              ctx.lineTo(iconCx + r * 1.05, iconCy - r * 0.75);
              ctx.stroke();
            } else {
              const cross = Math.round(iconR * 0.48);
              ctx.beginPath();
              ctx.moveTo(iconCx - cross, iconCy);
              ctx.lineTo(iconCx + cross, iconCy);
              ctx.moveTo(iconCx, iconCy - cross);
              ctx.lineTo(iconCx, iconCy + cross);
              ctx.stroke();
            }

            ctx.fillStyle = '#FFFFFF';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
            const rawBtn = s.buttonText || 'Theo dõi kênh';
            const clickedLabel = /đăng\s*ký/i.test(rawBtn)
              ? 'Đã đăng ký!'
              : (/theo\s*dõi/i.test(rawBtn) ? 'Đã theo dõi!' : 'Đã Follow!');
            ctx.fillText(isClicked ? clickedLabel : rawBtn, iconCx + iconR + 12, iconCy + 1);
            ctx.restore();

            // Con trỏ chuột trượt từ góc dưới phải vào bấm nút Follow đúng lời đọc!
            if (clickAt !== null && shotLocalTime >= clickAt - 0.55 && shotLocalTime <= clickAt + 0.95) {
              const arriveU = applyEasing(clamp((shotLocalTime - (clickAt - 0.55)) / 0.52, 0, 1), 'out');
              const leaveU = shotLocalTime > clickAt + 0.55 ? clamp((shotLocalTime - (clickAt + 0.55)) / 0.40, 0, 1) : 0;
              const curX = lerp(pillX + pillW + 45, btnCx + 18, arriveU);
              const curY = lerp(pillY + pillH + 34, btnCy + 6, arriveU);
              const pressScale = (isClicked && sinceClick < 0.16) ? 0.86 : 1.0;

              ctx.save();
              ctx.globalAlpha *= (1 - leaveU) * clamp(arriveU * 2.5, 0, 1);
              ctx.translate(curX, curY);
              ctx.scale(pressScale, pressScale);
              ctx.fillStyle = '#FFFFFF';
              ctx.strokeStyle = '#1E1C1A';
              ctx.lineWidth = 2.6;
              ctx.lineJoin = 'round';
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.lineTo(0, 26);
              ctx.lineTo(7, 20);
              ctx.lineTo(13, 30);
              ctx.lineTo(18, 27);
              ctx.lineTo(12, 17);
              ctx.lineTo(21, 17);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
          };

          if (isCompact) {
            const btnFont = 22;
            ctx.font = `700 ${btnFont}px "${FONT_CATALOG.sansBold.family}"`;
            const btnTextWidth = ctx.measureText(s.buttonText || 'Follow kênh').width;
            const pillH = Math.min(52, Math.max(42, Math.round(h * 0.28)));
            const pillW = Math.min(w - 48, Math.max(210, btnTextWidth + 78));
            const pillX = (w - pillW) / 2;

            const textMaxW = w - 40;
            const centerTxtX = (w + 8) / 2;
            const titleText = s.title || 'Theo dõi tập tiếp theo';
            ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
            const titleLines = wrapVietnameseLines(ctx, titleText, textMaxW).slice(0, 2);
            ctx.font = `600 17px "${FONT_CATALOG.sans.family}"`;
            const subLines = s.subtext ? wrapVietnameseLines(ctx, s.subtext, textMaxW).slice(0, 1) : [];

            const gapToBtn = 12;
            const stackH = titleLines.length * 27 + (subLines.length ? 24 : 0) + gapToBtn + pillH;
            let curY = Math.max(12, Math.round((h - stackH) / 2));

            ctx.textBaseline = 'top';
            ctx.textAlign = 'center';
            ctx.fillStyle = theme.ink;
            ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
            for (const line of titleLines) {
              ctx.fillText(line, centerTxtX, curY);
              curY += 27;
            }
            if (subLines[0]) {
              ctx.fillStyle = theme.muted;
              ctx.font = `600 17px "${FONT_CATALOG.sans.family}"`;
              ctx.fillText(subLines[0], centerTxtX, curY + 2);
              curY += 24;
            }

            drawPillBtn(pillX, curY + gapToBtn, pillW, pillH, 12, btnFont);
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
            ctx.fillStyle = theme.ink;
            ctx.font = `700 38px "${FONT_CATALOG.sansBold.family}"`;
            const titleLines = wrapVietnameseLines(ctx, titleText, textMaxW);
            let curY = s.subtext ? 34 : (h - titleLines.length * 46) / 2;
            titleLines.slice(0, 2).forEach((line) => {
              ctx.fillText(line, 36, curY);
              curY += 46;
            });

            if (s.subtext) {
              ctx.fillStyle = theme.muted;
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

    // 1. Nền theo Theme (hỗ trợ override riêng từng shot, VD: Cold Open Dark Fintech -> Bảng trắng Whiteboard Pro)
    const shotTheme = shot?.theme ? resolveThemePreset(shot.theme) : baseTheme;
    theme = shotTheme;
    paintThemeBackground(ctx, plane, theme, paperTex, shot?.background || null);

    let handPose = null;

    // 2. Vẽ các vùng trên bảng trắng Infinite Whiteboard + Camera + Screen-Shake
    if (shot) {
      const localTime = Math.max(0, globalTime - shot.start);
      const cam = evaluateCamera(shot.camera, localTime);
      const shake = vfxEnabled ? computeScreenShake(shot.vfxEvents, localTime) : { dx: 0, dy: 0 };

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
      ctx.translate(plane.width / 2 + shake.dx, plane.height / 2 + shake.dy);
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
          drawZoneConnector(ctx, project.shots[k - 1].boardZone || { x: 0, y: 0 }, kz, theme.accent, 1, plane);
        }

        if (visible) {
          const prevTheme = prevShot.theme ? resolveThemePreset(prevShot.theme) : baseTheme;
          theme = prevTheme;
          ctx.save();
          ctx.translate(kz.x, kz.y);
          renderLayerList(prevShot.layers, Math.max(0, prevShot.end - prevShot.start), prevShot.end, null);
          ctx.restore();
          theme = shotTheme;
        }
      }

      if (shotIdx > 0 && shot.connectorFromPrev) {
        const connDur = 0.34;
        const connProg = applyEasing(localTime / connDur, 'smooth');
        const connInfo = drawZoneConnector(ctx, prevZone, curZone, theme.accent, connProg, plane);
        if (connInfo) {
          penSpans.push({
            tStart: 0,
            tEnd: connDur,
            startPt: toViewportPoint(connInfo.startPt.localX, connInfo.startPt.localY),
            endPt: toViewportPoint(connInfo.endPt.localX, connInfo.endPt.localY),
            curPt: toViewportPoint(connInfo.curPt.localX, connInfo.curPt.localY),
            angle: connInfo.curPt?.angle || 0,
            lifted: false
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

    // 3. Bàn tay H3 cầm bút dạ vẽ bảng trắng (xoay cổ tay + nhấc bút + khớp nét contour)
    if (handPose && handPose.alpha > 0.01) {
      drawMarkerHand(ctx, handPose.x, handPose.y, globalTime, handPose.alpha, project.handConfig, handAssets, handPose);
    }

    // 4. Hiệu ứng chuyển cảnh bảng trắng + HUD tiến độ + Số dư liên tục + Phụ đề Kinetic Karaoke
    if (shot) {
      drawSceneTransitionOverlay(ctx, plane, shot, shotIdx, Math.max(0, globalTime - shot.start), theme);
    }
    drawPersistentHud(ctx, plane, project, shot, globalTime, theme);
    if (!project.accountTimeline) {
      drawChapterBumper(ctx, plane, shot, globalTime, theme);
    }
    drawKaraokeCaptions(ctx, plane, project, shot, globalTime, theme);

    return canvas;
  };
}
