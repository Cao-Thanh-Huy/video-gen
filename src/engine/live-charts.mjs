import { FONT_CATALOG } from '../core/config.mjs';
import { applyEasing, boilSeed, clamp, lerp, pseudoRand } from './motion-fx.mjs';
import { drawStyledCard, resolveSemanticAccent } from './themes.mjs';
import { drawConfettiBurst, drawImpactFlash } from './vfx.mjs';

function formatPrice(val, digits = 2) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '0';
  return val.toFixed(Math.max(0, Math.min(5, digits)));
}

function formatHold(minutes = 0) {
  if (minutes > 0 && minutes < 1) {
    return `${Math.max(1, Math.round(minutes * 60))} giây`;
  }
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} giờ ${rem}p` : `${h} giờ`;
}

function formatMoveValue(val, moveUnit) {
  const num = Math.abs(Number(val || 0));
  if (moveUnit === 'giá') return String(Math.round(num));
  return num.toFixed(1);
}

function formatSignedUsd(val) {
  const n = Number(val || 0);
  const sign = n < 0 ? '-' : '+';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

export const EVENT_CANDLE_INDEX = 5;

export function getEventCandleProgress(candleCount = 16, eventIdx = EVENT_CANDLE_INDEX) {
  const safeCount = Math.max(2, candleCount);
  const safeIdx = clamp(eventIdx, 0, safeCount - 1);
  return (safeIdx + 0.85) / safeCount;
}

/**
 * Tính dải [minR, maxR] thật của thước đo R-Meter dựa trên khoảng cách Entry -> SL và Entry -> TP.
 */
export function computeTradeRMeterBounds(trade) {
  const entry = Number(trade?.entryPrice || 0);
  const slRef = Number(trade?.initialSl || trade?.sl || 0);
  const tp = Number(trade?.tp || 0);
  const actualR = Number(trade?.rMultiple || 0);
  const isWin = Number(trade?.netProfit || 0) >= 0;
  const exitReason = String(trade?.exitReason || '').toUpperCase();

  const riskDist = (slRef > 0 && entry > 0) ? Math.abs(entry - slRef) : 0;
  const plannedTpR = (tp > 0 && riskDist > 1e-9) ? Math.abs(tp - entry) / riskDist : null;

  const minR = Number((-Math.max(1.0, actualR < 0 ? Math.abs(actualR) : 1.0)).toFixed(2));
  let maxR;
  if (isWin && exitReason === 'TP' && actualR > 0) {
    // Khớp khít đích TP theo R ròng thực tế khi chạm TP để chấm xanh chạm đúng 100% đầu TP
    maxR = Number(actualR.toFixed(2));
  } else if (plannedTpR !== null && plannedTpR >= 0.4) {
    maxR = Number(Math.max(plannedTpR, actualR > 0 ? actualR : 0).toFixed(2));
  } else {
    maxR = Number(Math.max(1.5, actualR > 0 ? actualR : 2.0).toFixed(2));
  }
  return { minR, maxR };
}

/**
 * Tìm chỉ số cây nến sự kiện thực tế (quét MAE sâu nhất cho lệnh thắng, hoặc đỉnh MFE cao nhất cho lệnh thua)
 */
export function findTradeEventIndex(candles, trade) {
  if (!Array.isArray(candles) || candles.length < 3) return 0;
  const isWin = Number(trade?.netProfit || 0) >= 0;
  const isBuy = String(trade?.side || 'BUY').toUpperCase() === 'BUY';
  let bestIdx = 1;
  let extremeVal = isWin
    ? (isBuy ? Infinity : -Infinity)
    : (isBuy ? -Infinity : Infinity);

  for (let i = 1; i < candles.length - 1; i++) {
    const c = candles[i];
    if (isWin) {
      const adv = isBuy ? c.l : c.h;
      if ((isBuy && adv < extremeVal) || (!isBuy && adv > extremeVal)) {
        extremeVal = adv;
        bestIdx = i;
      }
    } else {
      const fav = isBuy ? c.h : c.l;
      if ((isBuy && fav > extremeVal) || (!isBuy && fav < extremeVal)) {
        extremeVal = fav;
        bestIdx = i;
      }
    }
  }
  return bestIdx;
}

/**
 * Biến đổi tuyến tính từng đoạn (Piecewise Time-Warp) để khớp CẢ 2 MỐC GIỌNG ĐỌC:
 * - Mốc 1 (dramaRatio): đúng tiếng "quét ngược" / "xanh nhẹ" -> nến chạm đúng đáy râu / đỉnh xanh (eventPos)
 * - Mốc 2 (1.0): đúng tiếng "chốt lời" / "cắt lỗ" -> nến cuối chạm đúng TP / SL
 */
export function warpTradeProgress(rawP, dramaRatio = null, eventP = getEventCandleProgress(16)) {
  const p = clamp(rawP, 0, 1);
  if (typeof dramaRatio !== 'number' || !Number.isFinite(dramaRatio) || dramaRatio <= 0.14 || dramaRatio >= 0.82) {
    return p;
  }
  if (p <= dramaRatio) {
    return (p / dramaRatio) * eventP;
  }
  return eventP + ((p - dramaRatio) / Math.max(0.001, 1 - dramaRatio)) * (1 - eventP);
}

/**
 * Ánh xạ ngược từ tiến độ nến (warpedP) về tiến độ thời gian thật (rawP) để bàn tay H3 khoanh đúng giây giọng đọc
 */
export function inverseWarpTradeProgress(targetP, dramaRatio = null, eventP = getEventCandleProgress(16)) {
  const tp = clamp(targetP, 0, 1);
  if (typeof dramaRatio !== 'number' || !Number.isFinite(dramaRatio) || dramaRatio <= 0.14 || dramaRatio >= 0.82) {
    return tp;
  }
  if (tp <= eventP) {
    return (tp / Math.max(0.001, eventP)) * dramaRatio;
  }
  return dramaRatio + ((tp - eventP) / Math.max(0.001, 1 - eventP)) * (1 - dramaRatio);
}

/**
 * Tạo chuỗi 16 cây nến OHLC tự nhiên & TUYỆT ĐỐI TÔN TRỌNG QUY TẮC TP/SL:
 * - Lệnh THẮNG (TP): KHÔNG BAO GIỜ có bất kỳ râu/thân nến nào chạm hoặc xuyên qua đường SL!
 *   Nếu có MAE (quét ngược), râu nến quét gần SL nhưng luôn giữ khoảng hở nhìn rõ so với SL.
 * - Lệnh THUA (SL): KHÔNG có nến nào chạm TP và chỉ duy nhất nến cuối (exitIdx) mới chạm SL.
 */
export function buildAnimatedCandles(trade, count = 16) {
  const rawWave = Array.isArray(trade?.inTradeWave) && trade.inTradeWave.length >= 2
    ? trade.inTradeWave
    : (Array.isArray(trade?.wave) && trade.wave.length >= 2
        ? trade.wave
        : (Array.isArray(trade?.candles) ? trade.candles : []));

  let valid = rawWave
    .filter(pt => pt && Number.isFinite(Number(pt.c ?? pt.close)))
    .map((pt, idx) => {
      const c = Number(pt.c ?? pt.close);
      const o = Number.isFinite(Number(pt.o ?? pt.open)) ? Number(pt.o ?? pt.open) : c;
      const h = Number.isFinite(Number(pt.h ?? pt.high)) ? Number(pt.h ?? pt.high) : Math.max(o, c);
      const l = Number.isFinite(Number(pt.l ?? pt.low)) ? Number(pt.l ?? pt.low) : Math.min(o, c);
      return { t: Number(pt.t ?? pt.time ?? idx), o, h, l, c };
    });

  // Nếu dữ liệu MT5 có mốc thời gian vào/thoát lệnh, cắt đúng đoạn nến nằm trong lệnh
  if (valid.length >= 4 && trade?.entryTimeMsc && trade?.exitTimeMsc && valid.every(b => b.t > 1e8)) {
    const entrySec = Math.floor(Number(trade.entryTimeMsc) / 1000);
    const exitSec = Math.ceil(Number(trade.exitTimeMsc) / 1000);
    const inside = valid.filter(b => b.t >= entrySec - 60 && b.t <= exitSec + 60);
    if (inside.length >= 2) valid = inside;
  }

  // Ưu tiên 100% dữ liệu nến OHLC thật từ MT5 (thường <= 20 nến)
  if (valid.length >= 2) {
    if (valid.length <= 24) return valid;
    const isBuy = String(trade?.side || 'BUY').toUpperCase() === 'BUY';
    let maeIdx = 0;
    let mfeIdx = 0;
    for (let i = 1; i < valid.length - 1; i++) {
      if ((isBuy && valid[i].l < valid[maeIdx].l) || (!isBuy && valid[i].h > valid[maeIdx].h)) maeIdx = i;
      if ((isBuy && valid[i].h > valid[mfeIdx].h) || (!isBuy && valid[i].l < valid[mfeIdx].l)) mfeIdx = i;
    }
    const keep = new Set([0, valid.length - 1, maeIdx, mfeIdx]);
    const others = [];
    for (let i = 0; i < valid.length; i++) if (!keep.has(i)) others.push(i);
    const room = Math.max(0, 20 - keep.size);
    for (let k = 0; k < room && others.length > 0; k++) {
      keep.add(others[Math.min(others.length - 1, Math.floor((k * others.length) / room))]);
    }
    return [...keep].sort((a, b) => a - b).map(i => valid[i]);
  }

  const entry = Number(trade?.entryPrice || 100);
  const exit = Number(trade?.exitPrice ?? entry);
  const sl = Number(trade?.sl || 0);
  const tp = Number(trade?.tp || 0);
  const isWin = Number(trade?.netProfit || 0) >= 0;
  const isBuy = String(trade?.side || 'BUY').toUpperCase() === 'BUY';
  const digits = Number(trade?.digits ?? 2);

  const refPrices = [entry, exit];
  if (sl > 0) refPrices.push(sl);
  if (tp > 0) refPrices.push(tp);
  const totalRange = Math.max(Math.max(...refPrices) - Math.min(...refPrices), Math.abs(entry) * 0.0018);
  const span = Math.max(Math.abs(exit - entry), totalRange * 0.35);

  // Khoảng cách an toàn tối thiểu để râu nến không bao giờ chạm/xuyên nhầm đường SL/TP
  const slSafeGap = totalRange * 0.032;
  const tpSafeGap = totalRange * 0.032;

  const mfePrice = Number(trade?.mfePrice);
  const maePrice = Number(trade?.maePrice);

  let midAnchor;
  if (isWin) {
    const rawMae = Number.isFinite(maePrice) && maePrice > 0
      ? maePrice
      : entry + (isBuy ? -1 : 1) * span * 0.34;
    if (sl > 0) {
      // Giữ thân nến quét ngược nằm trên SL ít nhất 2.2 * slSafeGap để râu còn chỗ quét sát SL mà không đâm thủng
      midAnchor = isBuy
        ? Math.max(rawMae + slSafeGap * 1.4, sl + slSafeGap * 2.4)
        : Math.min(rawMae - slSafeGap * 1.4, sl - slSafeGap * 2.4);
    } else {
      midAnchor = rawMae;
    }
  } else {
    const rawMfe = Number.isFinite(mfePrice) && mfePrice > 0
      ? mfePrice
      : entry + (isBuy ? 1 : -1) * span * 0.42;
    if (tp > 0) {
      midAnchor = isBuy
        ? Math.min(rawMfe, tp - tpSafeGap * 2.5)
        : Math.max(rawMfe, tp + tpSafeGap * 2.5);
    } else {
      midAnchor = rawMfe;
    }
  }

  const requestedCount = Number(trade?.inTradeCandleCount || trade?.candleCount || 0);
  const n = requestedCount >= 6 && requestedCount <= 22
    ? Math.round(requestedCount)
    : Math.max(8, Math.min(20, count));
  const eventPos = Math.max(2, Math.min(Math.round(n * 0.34), n - 3));
  const exitPos = n - 1;
  const seedBase = Number(trade?.tradeNo || 1) * 37 + Math.round(entry * 10);

  const closes = [];
  for (let i = 0; i < n; i++) {
    let val;
    if (i === 0) {
      val = entry;
    } else if (i <= eventPos) {
      const u = i / eventPos;
      // Thêm 1 nhịp dừng/hồi nhẹ tự nhiên giữa đường thay vì đi thẳng tắp
      const microWave = i === Math.floor(eventPos * 0.5)
        ? (entry - midAnchor) * 0.16
        : (pseudoRand(seedBase + i * 13) - 0.5) * span * 0.08 * Math.sin(u * Math.PI);
      val = lerp(entry, midAnchor, Math.pow(u, 0.94)) + microWave;
    } else {
      const u = (i - eventPos) / Math.max(1, exitPos - eventPos);
      // Thêm 2 nhịp tích lũy/pullback nhẹ giống cấu trúc sóng thị trường thật
      const pullback = Math.sin(u * Math.PI * 3.0) * span * 0.075 * Math.sin(u * Math.PI);
      const jitter = (pseudoRand(seedBase + i * 11) - 0.5) * span * 0.14 * Math.sin(u * Math.PI);
      val = lerp(midAnchor, exit, u) + pullback + jitter;
    }
    closes.push(val);
  }
  closes[0] = entry;
  closes[exitPos] = exit;

  const wickBase = totalRange * 0.045;
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = i === 0 ? entry - (exit - entry) * 0.04 : closes[i - 1];
    let c = closes[i];
    let h = Math.max(o, c) + wickBase * (0.35 + pseudoRand(seedBase + i * 7 + 1) * 0.75);
    let l = Math.min(o, c) - wickBase * (0.35 + pseudoRand(seedBase + i * 7 + 2) * 0.75);

    if (i === eventPos) {
      if (isWin && Number.isFinite(maePrice) && maePrice > 0) {
        if (isBuy) l = Math.min(l, maePrice);
        else h = Math.max(h, maePrice);
      } else if (!isWin && Number.isFinite(mfePrice) && mfePrice > 0) {
        if (isBuy) h = Math.max(h, mfePrice);
        else l = Math.min(l, mfePrice);
      }
    }

    // KHÓA CỨNG QUY TẮC GIAO DỊCH (Hard Invariants):
    if (isWin) {
      // Lệnh thắng tuyệt đối không bao giờ chạm/xuyên SL
      if (sl > 0) {
        const minGap = i === eventPos ? slSafeGap : slSafeGap * 1.9;
        if (isBuy) {
          l = Math.max(l, sl + minGap);
          c = Math.max(c, l + totalRange * 0.006);
        } else {
          h = Math.min(h, sl - minGap);
          c = Math.min(c, h - totalRange * 0.006);
        }
      }
      // Không chạm TP trước nến thoát lệnh cuối
      if (tp > 0 && i < exitPos) {
        if (isBuy) {
          h = Math.min(h, tp - tpSafeGap);
          c = Math.min(c, h);
        } else {
          l = Math.max(l, tp + tpSafeGap);
          c = Math.max(c, l);
        }
      }
    } else {
      // Lệnh thua tuyệt đối không chạm TP
      if (tp > 0) {
        if (isBuy) {
          h = Math.min(h, tp - tpSafeGap * 1.5);
          c = Math.min(c, h);
        } else {
          l = Math.max(l, tp + tpSafeGap * 1.5);
          c = Math.max(c, l);
        }
      }
      // Không chạm SL trước nến thoát lệnh cuối
      if (sl > 0 && i < exitPos) {
        if (isBuy) {
          l = Math.max(l, sl + slSafeGap * 1.3);
          c = Math.max(c, l);
        } else {
          h = Math.min(h, sl - slSafeGap * 1.3);
          c = Math.min(c, h);
        }
      }
    }

    if (i === exitPos) {
      c = exit;
      if (isWin) {
        if (isBuy) h = Math.max(h, exit);
        else l = Math.min(l, exit);
      } else {
        if (isBuy) l = Math.min(l, exit);
        else h = Math.max(h, exit);
      }
    }

    h = Math.max(h, o, c);
    l = Math.min(l, o, c);

    out.push({
      t: i,
      o: Number(o.toFixed(digits)),
      h: Number(h.toFixed(digits)),
      l: Number(l.toFixed(digits)),
      c: Number(c.toFixed(digits))
    });
  }
  return out;
}

/**
 * Tính P&L và R-multiple thực tế đang chạy (Floating P&L) khớp 100% theo vị trí cây nến hiện tại!
 * - Khi lệnh thắng đang bị quét ngược (MAE), Live P&L hiển thị ĐỎ âm thực tế trước khi lật XANH lên TP.
 * - Khi lệnh thua đang xanh đầu phiên (MFE), Live P&L hiển thị XANH dương trước khi quay đầu về ĐỎ chạm SL.
 */
export function evaluateLiveTradeMetrics(trade, rawProgress, { dramaRatio = null } = {}) {
  const candles = buildAnimatedCandles(trade);
  const eventIdx = findTradeEventIndex(candles, trade);
  const eventP = getEventCandleProgress(candles.length, eventIdx);
  const p = warpTradeProgress(rawProgress, dramaRatio, eventP);
  const netTarget = Number(trade?.netProfit || 0);
  const rTarget = Number(trade?.rMultiple || 0);
  const pipsTarget = Number(trade?.pipsMoved || 0);
  if (p <= 0.001) return { liveNet: 0, liveR: 0, livePips: 0, curPrice: Number(trade?.entryPrice || 0), eventP, warpedP: p };
  if (p >= 0.995) {
    return {
      liveNet: netTarget,
      liveR: rTarget,
      livePips: pipsTarget,
      curPrice: Number(trade?.exitPrice ?? trade?.entryPrice ?? 0),
      eventP,
      warpedP: p
    };
  }

  const entry = Number(trade?.entryPrice ?? candles[0].c);
  const exit = Number(trade?.exitPrice ?? candles.at(-1).c);
  const exitDelta = exit - entry;

  const visibleFloat = p * candles.length;
  const idx = Math.min(candles.length - 1, Math.floor(visibleFloat));
  const frac = applyEasing(clamp(visibleFloat - idx, 0, 1), 'out');
  const curCandle = candles[idx];
  const curPrice = lerp(curCandle.o, curCandle.c, frac);

  if (Math.abs(exitDelta) < 1e-9) {
    return { liveNet: netTarget * p, liveR: rTarget * p, livePips: pipsTarget * p, curPrice, eventP, warpedP: p };
  }

  // Tỷ lệ chuyển động thực tế so với quãng đường Entry -> Exit (có dấu âm khi đi ngược hướng exit)
  const ratio = (curPrice - entry) / exitDelta;
  const liveNet = netTarget * ratio;
  const liveR = rTarget * ratio;
  const livePips = pipsTarget * ratio;
  return { liveNet, liveR, livePips, curPrice, eventP, warpedP: p };
}

function drawMiniPill(ctx, cx, cy, text, color, theme, fontSize = 15) {
  ctx.save();
  ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
  const tw = ctx.measureText(text).width + 20;
  const th = Math.round(fontSize * 1.62);
  ctx.fillStyle = theme?.isDark ? '#0F172A' : '#FFFFFF';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2, cy - th / 2, tw, th, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

/**
 * Vẽ biểu đồ Nến Nhật chạy động (Live Animated Candlestick Chart) trực tiếp trên Canvas
 */
export function drawLiveCandlestick(ctx, layer, progress, localTime, globalTime, theme, vfxEnabled = true) {
  const w = layer.w || 740;
  const h = layer.h || 460;
  const trade = layer.trade || {};
  const isWin = Number(trade.netProfit || 0) >= 0;
  const isBuy = String(trade.side || 'BUY').toUpperCase() === 'BUY';
  const digits = Number(trade.digits ?? 2);
  const accent = isWin ? (theme?.green || '#15803D') : (theme?.red || '#DC2626');
  const boil = boilSeed(globalTime, theme?.roughBorder !== false, 6);

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 20,
    border: theme?.cardBorder || '#1E1C1A',
    lineWidth: 3.5,
    boil,
    pseudoRand
  });

  const padL = 22;
  const padR = 128;
  const padT = 62;
  const padB = 46;
  const plotX = padL;
  const plotY = padT;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // Header bar bên trong chart với P&L khớp thực tế theo cây nến đang chạy
  const lotStr = Number(trade.volume ?? trade.lot ?? 0.01).toFixed(2);
  const titleText = `${trade.symbol || 'MT5'} · ${trade.side || 'BUY'} ${lotStr} lot`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme?.ink || '#1E1C1A';
  ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(titleText, 24, 31);

  const candles = buildAnimatedCandles(trade);
  const eventIdx = findTradeEventIndex(candles, trade);
  const eventP = getEventCandleProgress(candles.length, eventIdx);
  const dramaRatio = layer.dramaRatio ?? null;
  const rawP = clamp(progress, 0, 1);
  const p = warpTradeProgress(rawP, dramaRatio, eventP);
  const { liveNet } = evaluateLiveTradeMetrics(trade, rawP, { dramaRatio });
  const pillText = rawP >= 0.96
    ? `${trade.exitReason || (isWin ? 'TP' : 'SL')} (${formatSignedUsd(trade.netProfit)})`
    : formatSignedUsd(liveNet);
  const pillCol = rawP >= 0.96
    ? accent
    : (liveNet >= 0 ? (theme?.green || '#15803D') : (theme?.red || '#DC2626'));
  drawMiniPill(ctx, w - 92, 31, pillText, pillCol, theme, 16);

  // Đường phân cách header
  ctx.strokeStyle = theme?.gridLine || '#E2E8F0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(18, padT - 6);
  ctx.lineTo(w - 18, padT - 6);
  ctx.stroke();

  const entryPrice = Number(trade.entryPrice ?? candles[0].c);
  const exitPrice = Number(trade.exitPrice ?? candles.at(-1).c);
  const sl = Number(trade.sl || 0);
  const tp = Number(trade.tp || 0);

  const allPrices = [entryPrice, exitPrice];
  candles.forEach(c => allPrices.push(c.h, c.l, c.o, c.c));
  if (sl > 0) allPrices.push(sl);
  if (tp > 0) allPrices.push(tp);

  const minP = Math.min(...allPrices);
  const maxP = Math.max(...allPrices);
  const span = Math.max(maxP - minP, Math.abs(entryPrice) * 0.0012);
  const yMin = minP - span * 0.15;
  const yMax = maxP + span * 0.15;
  const mapY = (price) => plotY + ((yMax - price) / (yMax - yMin)) * plotH;

  const yEntry = mapY(entryPrice);
  const yExit = mapY(exitPrice);

  // Vùng màu TP / SL mở dần theo mức xuất hiện đầu tiên
  const zoneReveal = applyEasing(clamp(p / 0.25, 0, 1), 'out');
  const profitTarget = tp > 0 ? tp : (isWin ? exitPrice : null);
  const riskStop = sl > 0 ? sl : (!isWin ? exitPrice : null);

  if (profitTarget !== null) {
    const yTp = mapY(profitTarget);
    ctx.fillStyle = theme?.greenSoft || 'rgba(34, 197, 94, 0.12)';
    ctx.fillRect(plotX, Math.min(yEntry, yTp), plotW * zoneReveal, Math.abs(yTp - yEntry));
  }
  if (riskStop !== null) {
    const ySl = mapY(riskStop);
    ctx.fillStyle = theme?.redSoft || 'rgba(239, 68, 68, 0.11)';
    ctx.fillRect(plotX, Math.min(yEntry, ySl), plotW * zoneReveal, Math.abs(ySl - yEntry));
  }

  // Các đường mức TP / Entry / SL
  const levelLines = [];
  if (tp > 0) levelLines.push({ y: mapY(tp), label: `TP ${formatPrice(tp, digits)}`, color: theme?.green || '#15803D' });
  levelLines.push({ y: yEntry, label: `Vào ${formatPrice(entryPrice, digits)}`, color: theme?.muted || '#64748B' });
  if (sl > 0) levelLines.push({ y: mapY(sl), label: `SL ${formatPrice(sl, digits)}`, color: theme?.red || '#DC2626' });
  levelLines.sort((a, b) => a.y - b.y);

  let lastTagY = -999;
  for (const lv of levelLines) {
    lv.drawY = clamp(Math.max(lv.y, lastTagY + 30), plotY + 16, plotY + plotH - 16);
    lastTagY = lv.drawY;
  }

  // Lưới ngang dịu nhẹ
  for (let i = 0; i <= 3; i++) {
    const gy = plotY + (i / 3) * plotH;
    ctx.save();
    ctx.strokeStyle = theme?.gridLine || '#CBD5E1';
    ctx.globalAlpha *= 0.45;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();
    ctx.restore();
  }

  // Vẽ đường mức TP/Entry/SL + nhãn trục phải
  for (const lv of levelLines) {
    ctx.save();
    ctx.strokeStyle = lv.color;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(plotX, lv.y);
    ctx.lineTo(plotX + plotW * zoneReveal, lv.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = lv.color;
    ctx.font = `700 14px "${FONT_CATALOG.sansBold.family}"`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(lv.label, plotX + plotW + 10, lv.drawY);
    ctx.restore();
  }

  // Tìm nến sự kiện (MAE / MFE) và nến thoát lệnh cuối cùng
  const entryIdx = 0;
  const exitIdx = candles.length - 1;
  let worstIdx = entryIdx;
  let worstPrice = candles[0].c;
  let bestIdx = entryIdx;
  let bestPrice = candles[0].c;
  for (let i = entryIdx + 1; i < exitIdx; i++) {
    const adv = isBuy ? candles[i].l : candles[i].h;
    const fav = isBuy ? candles[i].h : candles[i].l;
    if ((isBuy && adv < worstPrice) || (!isBuy && adv > worstPrice)) {
      worstPrice = adv;
      worstIdx = i;
    }
    if ((isBuy && fav > bestPrice) || (!isBuy && fav < bestPrice)) {
      bestPrice = fav;
      bestIdx = i;
    }
  }

  // Mọc từng cây nến Nhật OHLC động gọn gàng (không thêm chỉ báo phụ gây rối mắt)
  const slotW = plotW / Math.max(candles.length, 6);
  const candleW = clamp(slotW * 0.62, 12, 30);
  const getCx = (idx) => plotX + slotW * (idx + 0.5);
  const visibleFloat = p * candles.length;

  for (let i = 0; i < candles.length; i++) {
    const cProg = clamp(visibleFloat - i, 0, 1);
    if (cProg <= 0.001) break;

    const c = candles[i];
    const isForming = cProg < 0.99 && p < 0.99;
    const tickJitter = isForming ? Math.sin(globalTime * 22 + i * 3.1) * span * 0.006 : 0;
    const grow = applyEasing(cProg, 'out');
    const curC = lerp(c.o, c.c, grow) + tickJitter;
    const curH = Math.max(lerp(c.o, c.h, grow), curC);
    const curL = Math.min(lerp(c.o, c.l, grow), curC);

    const cx = getCx(i);
    const yO = mapY(c.o);
    const yC = mapY(curC);
    const yH = mapY(curH);
    const yL = mapY(curL);
    const isBull = curC >= c.o;

    ctx.save();
    if (theme?.isDark && isForming) {
      ctx.shadowColor = isBull ? (theme.bull || '#22C55E') : (theme.bear || '#EF4444');
      ctx.shadowBlur = 14;
    }

    // Râu nến
    ctx.strokeStyle = theme?.isDark ? '#CBD5E1' : (theme?.ink || '#1E1C1A');
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, yH);
    ctx.lineTo(cx, yL);
    ctx.stroke();

    // Thân nến
    ctx.fillStyle = isBull ? (theme?.bull || '#22C55E') : (theme?.bear || '#EF4444');
    ctx.strokeStyle = theme?.isDark ? 'rgba(255,255,255,0.28)' : (theme?.ink || '#1E1C1A');
    ctx.lineWidth = 1.9;
    const bodyTop = Math.min(yO, yC);
    const bodyH = Math.max(4.5, Math.abs(yC - yO));
    ctx.beginPath();
    ctx.roundRect(cx - candleW / 2, bodyTop, candleW, bodyH, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Điểm VÀO
  if (visibleFloat >= 0.4) {
    const xIn = getCx(entryIdx);
    const sky = theme?.sky || '#0284C7';
    ctx.fillStyle = sky;
    ctx.strokeStyle = theme?.cardBg || '#FFFFFF';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(xIn, yEntry, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const initUp = candles[Math.min(candles.length - 1, 2)].c >= entryPrice;
    const inTagY = clamp(yEntry + (initUp ? 28 : -28), plotY + 18, plotY + plotH - 18);
    drawMiniPill(ctx, clamp(xIn + 14, plotX + 42, plotX + plotW - 42), inTagY, 'VÀO', sky, theme, 14);
  }

  // Điểm sự kiện nổi bật (Quét ngược MAE sát SL nhưng KHÔNG chạm SL, hoặc Đỉnh xanh MFE thật sự vượt vùng Entry) + vòng pulse
  const bestInProfit = (isBuy ? bestPrice > entryPrice : bestPrice < entryPrice) &&
    Math.abs(bestPrice - entryPrice) >= span * 0.04;
  const exc = (isWin && Number(trade.maePips || 0) > 0 && worstIdx > entryIdx && worstIdx < exitIdx)
    ? {
        idx: worstIdx,
        price: worstPrice,
        color: theme?.amber || '#D97706',
        text: `Quét sát SL (-${formatMoveValue(trade.maePips, trade.moveUnit)} ${trade.moveUnit || 'pip'})`,
        preferBelow: isBuy
      }
    : (!isWin && Number(trade.mfePips || 0) > 0 && bestInProfit && bestIdx > entryIdx && bestIdx < exitIdx)
      ? {
          idx: bestIdx,
          price: bestPrice,
          color: '#0D9488',
          text: `Đỉnh xanh +${formatMoveValue(trade.mfePips, trade.moveUnit)} ${trade.moveUnit || 'pip'}`,
          preferBelow: !isBuy
        }
      : null;

  if (exc && visibleFloat >= exc.idx + 0.5) {
    const ex = getCx(exc.idx);
    const ey = mapY(exc.price);
    const annoProg = clamp((visibleFloat - (exc.idx + 0.5)) / 1.4, 0, 1);

    // Hiệu ứng Spotlight dịu thu hút mắt vào đúng cây nến quét râu trong khoảnh khắc kịch tính
    const spotElapsed = visibleFloat - (exc.idx + 0.4);
    if (vfxEnabled && spotElapsed > 0 && spotElapsed < 4.8) {
      const spotAlpha = Math.sin(clamp(spotElapsed / 4.8, 0, 1) * Math.PI) * 0.24;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(plotX, plotY, plotW, plotH, 10);
      ctx.clip();
      const grad = ctx.createRadialGradient(ex, ey, 34, ex, ey, 165);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, theme?.isDark ? `rgba(2, 6, 23, ${spotAlpha * 1.4})` : `rgba(30, 28, 26, ${spotAlpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(plotX, plotY, plotW, plotH);
      ctx.restore();
    }

    // Vòng khoanh tay bằng bút dạ trực tiếp quanh điểm quét râu / đỉnh xanh!
    if (annoProg > 0.02) {
      const steps = Math.max(2, Math.round(28 * annoProg));
      ctx.save();
      ctx.strokeStyle = exc.color;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const ang = -Math.PI * 0.6 + (k / 28) * Math.PI * 2.12;
        const wob = 1 + Math.sin(k * 0.9) * 0.06;
        const rx = 24 * wob;
        const ry = 20 * wob;
        const px = ex + Math.cos(ang) * rx;
        const py = ey + Math.sin(ang) * ry;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (vfxEnabled) {
      const pulsePhase = (globalTime * 1.45) % 1;
      ctx.save();
      ctx.strokeStyle = exc.color;
      ctx.globalAlpha *= (1 - pulsePhase) * 0.82;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(ex, ey, 9 + pulsePhase * 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = exc.color;
    ctx.strokeStyle = theme?.cardBg || '#FFFFFF';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(ex, ey, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Đặt nhãn + mũi tên vẽ tay chỉ từ nhãn tới điểm quét râu (hiện sau khi tay gần khoanh xong để không bị đầu bút che)
    if (annoProg >= 0.72) {
      const labelAlpha = applyEasing(clamp((annoProg - 0.72) / 0.28, 0, 1), 'out');
      const tagX = clamp(ex + 82, plotX + 126, plotX + plotW - 126);
      const tagY = clamp(ey + (exc.preferBelow ? 36 : -34), plotY + 20, plotY + plotH - 14);
      ctx.save();
      ctx.globalAlpha *= labelAlpha;
      ctx.strokeStyle = exc.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tagX - 38, tagY + (exc.preferBelow ? -11 : 11));
      ctx.quadraticCurveTo(ex + 16, tagY, ex + 8, ey + (exc.preferBelow ? 10 : -10));
      ctx.stroke();
      drawMiniPill(ctx, tagX, tagY, exc.text, exc.color, theme, 13.5);
      ctx.restore();
    }
  }

  // Mũi tên xu hướng vẽ tay dẫn mắt từ điểm đảo chiều tới đích TP/SL
  if (exc && visibleFloat > exc.idx + 3.2) {
    const trendProg = clamp((visibleFloat - (exc.idx + 3.2)) / Math.max(2, exitIdx - exc.idx - 2.5), 0, 1);
    const sx = getCx(exc.idx + 1);
    const sy = mapY(candles[exc.idx + 1].c) + (isWin === isBuy ? -26 : 26);
    const ex2 = getCx(exitIdx - 1);
    const ey2 = mapY(candles[exitIdx - 1].c) + (isWin === isBuy ? -26 : 26);
    const tx = lerp(sx, ex2, trendProg);
    const ty = lerp(sy, ey2, trendProg);

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha *= 0.72;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);
    if (trendProg > 0.35) {
      const ang = Math.atan2(ey2 - sy, ex2 - sx);
      ctx.beginPath();
      ctx.moveTo(tx - Math.cos(ang - 0.5) * 12, ty - Math.sin(ang - 0.5) * 12);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx - Math.cos(ang + 0.5) * 12, ty - Math.sin(ang + 0.5) * 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Điểm THOÁT + VFX ăn mừng TP / cảnh báo SL
  const xOut = getCx(exitIdx);
  if (visibleFloat >= exitIdx + 0.7) {
    ctx.fillStyle = accent;
    ctx.strokeStyle = theme?.cardBg || '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(xOut, yExit, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const outTagY = clamp(yExit + (exitPrice >= entryPrice ? -28 : 28), plotY + 18, plotY + plotH - 18);
    drawMiniPill(ctx, clamp(xOut - 18, plotX + 54, plotX + plotW - 54), outTagY, 'THOÁT', accent, theme, 14);
  }

  // Dòng metadata chân biểu đồ (hiển thị đúng khung TF, số cây nến thực tế & thời gian giữ lệnh)
  const tfLabel = trade.waveTimeframe || trade.timeframe || trade.tf || 'M5';
  const shownCandles = Number(trade.inTradeCandleCount || trade.candleCount || candles.length);
  ctx.fillStyle = theme?.muted || '#64748B';
  ctx.font = `600 15px "${FONT_CATALOG.sans.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Khung ${tfLabel} · ${shownCandles} nến · Giữ ${formatHold(trade.holdMinutes)}`, plotX, h - 20);

  ctx.textAlign = 'right';
  ctx.fillText(
    `Trượt giá: ${formatMoveValue(trade.slippagePips || 0, trade.moveUnit)} ${trade.moveUnit || 'pip'}`,
    plotX + plotW,
    h - 20
  );

  // Hiệu ứng TP/SL khi nến thoát lệnh hoàn tất
  const hitAt = (layer.from ?? 0) + (layer.drawDuration || 3.4) * 0.96;
  const sinceHit = localTime - hitAt;
  if (vfxEnabled && sinceHit > 0) {
    drawImpactFlash(ctx, 0, 0, w, h, sinceHit, accent, 20);
    if (isWin) {
      drawConfettiBurst(ctx, xOut, yExit, sinceHit, Number(trade.tradeNo || 1));
    }
  }

  // Trả về quỹ đạo ngòi bút khoanh vòng sự kiện trên biểu đồ khớp chính xác mốc dramaRatio theo giọng đọc!
  if (exc) {
    const drawDur = layer.drawDuration || 3.4;
    const layerFrom = layer.from ?? 0;
    const ex = getCx(exc.idx);
    const ey = mapY(exc.price);
    const rawStartU = inverseWarpTradeProgress((exc.idx + 0.5) / candles.length, dramaRatio, eventP);
    const rawEndU = inverseWarpTradeProgress(Math.min(0.92, (exc.idx + 1.9) / candles.length), dramaRatio, eventP);
    const tStart = layerFrom + rawStartU * drawDur;
    const tEnd = layerFrom + Math.max(rawStartU + 0.08, rawEndU) * drawDur;
    const circlePt = (u) => {
      const ang = -Math.PI * 0.6 + clamp(u, 0, 1) * Math.PI * 2.12;
      return { localX: ex + Math.cos(ang) * 24, localY: ey + Math.sin(ang) * 20 };
    };
    const curU = clamp((localTime - tStart) / Math.max(0.05, tEnd - tStart), 0, 1);
    return {
      handSpan: {
        tStart,
        tEnd,
        startLocal: circlePt(0),
        endLocal: circlePt(1),
        curLocal: circlePt(curU)
      }
    };
  }
  return null;
}

/**
 * Vẽ Đường Cong Vốn (Live Animated Equity Curve) chạy mượt + tô vùng xanh/đỏ động
 */
export function drawLiveEquity(ctx, layer, progress, globalTime, theme) {
  const w = layer.w || 680;
  const h = layer.h || 460;
  const eq = layer.equity || {};
  const initBal = Number(eq.initialBalance || 1000);
  const targetTrades = Number(eq.targetTrades || 100);
  const rawSeries = Array.isArray(eq.series) && eq.series.length >= 2
    ? eq.series.map(Number)
    : [initBal, initBal];
  const tradeCount = Math.max(0, rawSeries.length - 1);
  const boil = boilSeed(globalTime, theme?.roughBorder !== false, 6);

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 20,
    border: theme?.cardBorder || '#1E1C1A',
    lineWidth: 3.5,
    boil,
    pseudoRand
  });

  const p = applyEasing(clamp(progress, 0, 1), 'smooth');
  const exactPos = p * (rawSeries.length - 1);
  const segIdx = Math.min(rawSeries.length - 2, Math.floor(exactPos));
  const segFrac = exactPos - segIdx;
  const curBal = lerp(rawSeries[segIdx], rawSeries[segIdx + 1], segFrac);
  const netDelta = curBal - initBal;
  const isUp = netDelta >= 0;
  const accent = isUp ? (theme?.green || '#15803D') : (theme?.red || '#DC2626');

  // Header
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme?.ink || '#1E1C1A';
  ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(`ĐƯỜNG CONG VỐN · ${tradeCount}/${targetTrades} LỆNH`, 24, 31);

  const pct = initBal > 0 ? ((netDelta / initBal) * 100).toFixed(2) : '0.00';
  const sign = isUp ? '+' : '';
  drawMiniPill(ctx, w - 114, 31, `${formatSignedUsd(netDelta)} (${sign}${pct}%)`, accent, theme, 16);

  ctx.strokeStyle = theme?.gridLine || '#E2E8F0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(18, 56);
  ctx.lineTo(w - 18, 56);
  ctx.stroke();

  const plotX = 30;
  const plotY = 78;
  const plotW = w - 148;
  const plotH = h - 130;

  const minE = Math.min(...rawSeries, initBal);
  const maxE = Math.max(...rawSeries, initBal);
  const span = Math.max(maxE - minE, initBal * 0.015);
  const yMin = minE - span * 0.18;
  const yMax = maxE + span * 0.18;

  const innerPad = 16;
  const mapX = (idx) => plotX + innerPad + (idx / Math.max(1, rawSeries.length - 1)) * (plotW - innerPad * 2);
  const mapY = (val) => plotY + ((yMax - val) / (yMax - yMin)) * plotH;
  const yBase = mapY(initBal);

  // Grid & trục $
  ctx.font = `600 14px "${FONT_CATALOG.sans.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i++) {
    const r = i / 3;
    const val = yMax - r * (yMax - yMin);
    const gy = plotY + r * plotH;
    ctx.save();
    ctx.strokeStyle = theme?.gridLine || '#CBD5E1';
    ctx.globalAlpha *= 0.45;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();
    ctx.restore();
    if (Math.abs(gy - yBase) >= 26) {
      ctx.fillStyle = theme?.muted || '#64748B';
      ctx.fillText(`$${val.toFixed(0)}`, plotX + plotW + 10, gy);
    }
  }

  // Mốc gốc
  ctx.save();
  ctx.strokeStyle = theme?.muted || '#64748B';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(plotX, yBase);
  ctx.lineTo(plotX + plotW, yBase);
  ctx.stroke();
  ctx.restore();
  drawMiniPill(ctx, plotX + plotW + 56, clamp(yBase, plotY + 16, plotY + plotH - 16), `Gốc $${initBal.toFixed(0)}`, theme?.muted || '#64748B', theme, 13);

  // Vẽ đường cong tăng dần
  if (p > 0.005) {
    const pts = [];
    for (let i = 0; i <= segIdx; i++) {
      pts.push([mapX(i), mapY(rawSeries[i]), rawSeries[i]]);
    }
    const tipX = lerp(mapX(segIdx), mapX(segIdx + 1), segFrac);
    const tipY = mapY(curBal);
    pts.push([tipX, tipY, curBal]);

    // Tô vùng xanh trên mốc gốc / đỏ dưới mốc gốc
    for (const [clipY, clipH, fill] of [
      [plotY, Math.max(0, yBase - plotY), theme?.greenSoft || 'rgba(34, 197, 94, 0.16)'],
      [yBase, Math.max(0, plotY + plotH - yBase), theme?.redSoft || 'rgba(239, 68, 68, 0.15)']
    ]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotX, clipY, plotW, clipH);
      ctx.clip();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], yBase);
      pts.forEach(pt => ctx.lineTo(pt[0], pt[1]));
      ctx.lineTo(pts.at(-1)[0], yBase);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Nét đường cong
    ctx.save();
    ctx.strokeStyle = theme?.isDark ? accent : (theme?.ink || '#1E1C1A');
    ctx.lineWidth = 5.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
    ctx.stroke();
    ctx.restore();

    // Các chấm mốc lệnh
    for (let i = 0; i < pts.length; i++) {
      const isTip = i === pts.length - 1;
      const prevVal = i > 0 ? pts[i - 1][2] : initBal;
      const col = i === 0
        ? (theme?.muted || '#64748B')
        : (pts[i][2] >= prevVal ? (theme?.bull || '#22C55E') : (theme?.bear || '#EF4444'));
      ctx.fillStyle = col;
      ctx.strokeStyle = theme?.cardBg || '#FFFFFF';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(pts[i][0], pts[i][1], isTip ? 9.5 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Nhãn hiện tại chạy bám theo đầu đường cong (giữ khoảng thoáng với trục giá phải)
    const lblX = clamp(tipX - 38, plotX + 86, plotX + plotW - 56);
    const lblY = clamp(tipY - 30, plotY + 20, plotY + plotH - 20);
    drawMiniPill(ctx, lblX, lblY, `$${curBal.toFixed(2)}`, accent, theme, 15);
  }

  // Nhãn trục X
  ctx.fillStyle = theme?.muted || '#64748B';
  ctx.font = `600 15px "${FONT_CATALOG.sans.family}"`;
  ctx.textBaseline = 'middle';
  if (rawSeries.length <= 10) {
    ctx.textAlign = 'center';
    for (let i = 0; i < rawSeries.length; i++) {
      ctx.fillText(i === 0 ? 'Gốc' : `#${i}`, mapX(i), h - 22);
    }
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(`Khởi đầu #0 ($${initBal.toFixed(0)})`, plotX, h - 22);
    ctx.textAlign = 'right';
    ctx.fillText(`Mốc #${tradeCount}`, plotX + plotW, h - 22);
  }
}

/**
 * Bảng lưới 10×10 theo dõi trực quan 100 lệnh (xanh = thắng, đỏ = thua, xám = chưa tới)
 */
export function drawTradeGrid100(ctx, layer, localTime, globalTime, theme) {
  const w = layer.w || 460;
  const h = layer.h || 260;
  const from = layer.from ?? 0;
  const results = Array.isArray(layer.results) ? layer.results : [];
  const totalSlots = Math.min(100, Math.max(10, Number(layer.targetTrades || 100)));
  const boil = boilSeed(globalTime, theme?.roughBorder !== false, 6);
  const accent = resolveSemanticAccent(layer.accentColor || 'sky', theme);

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 18,
    border: accent,
    strip: accent,
    stripW: 10,
    lineWidth: 3.2,
    boil,
    pseudoRand
  });

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = theme?.ink || '#1E1C1A';
  ctx.font = `700 18px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(layer.title || `BẢNG THEO DÕI ${totalSlots} LỆNH (${results.length}/${totalSlots})`, 24, 16);

  const cols = 10;
  const rows = Math.ceil(totalSlots / cols);
  const availH = h - 62;
  const showSideStats = w >= 390;
  const gridAvailW = showSideStats ? Math.round(w * 0.57) : (w - 44);
  const cellGap = 4;
  const cellSize = Math.max(
    10,
    Math.min(
      Math.floor((gridAvailW - cellGap * (cols - 1)) / cols),
      Math.floor((availH - cellGap * (rows - 1)) / rows)
    )
  );
  const gx0 = 24;
  const gy0 = 48;

  for (let idx = 0; idx < totalSlots; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const cx = gx0 + c * (cellSize + cellGap);
    const cy = gy0 + r * (cellSize + cellGap);

    if (idx < results.length) {
      const popDelay = from + 0.25 + idx * 0.14;
      const popRaw = clamp((localTime - popDelay) / 0.32, 0, 1);
      const popScale = popRaw > 0 ? applyEasing(popRaw, 'out-back') : 0;
      const res = String(results[idx]).toUpperCase();
      const col = res === 'W'
        ? (theme?.bull || '#22C55E')
        : res === 'L'
          ? (theme?.bear || '#EF4444')
          : (theme?.amber || '#D97706');

      if (popScale > 0.01) {
        ctx.save();
        ctx.translate(cx + cellSize / 2, cy + cellSize / 2);
        ctx.scale(popScale, popScale);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(-cellSize / 2, -cellSize / 2, cellSize, cellSize, 3.5);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = theme?.isDark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.09)';
        ctx.beginPath();
        ctx.roundRect(cx, cy, cellSize, cellSize, 3.5);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = theme?.isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)';
      ctx.beginPath();
      ctx.roundRect(cx, cy, cellSize, cellSize, 3.5);
      ctx.fill();
    }
  }

  if (showSideStats && Array.isArray(layer.stats) && layer.stats.length > 0) {
    const sx = gx0 + cols * (cellSize + cellGap) + 20;
    const stepY = Math.min(64, Math.floor(availH / Math.max(1, layer.stats.length)));
    layer.stats.slice(0, 3).forEach((st, i) => {
      const sy = gy0 + i * stepY;
      ctx.fillStyle = resolveSemanticAccent(st.color || 'green', theme);
      ctx.font = `700 24px "${FONT_CATALOG.sansBold.family}"`;
      ctx.fillText(st.value, sx, sy);
      ctx.fillStyle = theme?.muted || '#64748B';
      ctx.font = `600 13px "${FONT_CATALOG.sans.family}"`;
      ctx.fillText(st.label, sx, sy + 28);
    });
  }
}
