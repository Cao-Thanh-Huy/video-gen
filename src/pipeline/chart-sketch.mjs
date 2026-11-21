import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { ensureFontsRegistered } from '../engine/canvas-renderer.mjs';

const INK = '#1E1C1A';
const MUTED = '#57534E';
const GRID = '#CBD5E1';
const BULL_FILL = '#22C55E';
const BEAR_FILL = '#EF4444';
const GREEN = '#15803D';
const RED = '#DC2626';
const AMBER = '#D97706';
const SKY = '#0284C7';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function formatPrice(val, digits = 2) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '0';
  return val.toFixed(Math.max(0, Math.min(5, digits)));
}

function formatHold(minutes = 0) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} giờ ${rem}p` : `${h} giờ`;
}

function formatTimeShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatMoveValue(val, moveUnit) {
  const num = Math.abs(Number(val || 0));
  if (moveUnit === 'giá') return String(Math.round(num));
  return num.toFixed(1);
}

function drawHandBox(ctx, x, y, w, h, lineWidth = 4, radius = 18) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = INK;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawDashedLine(ctx, x1, y, x2, color, lineWidth = 2.5, dash = [10, 8]) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawTag(ctx, x, y, text, color, { align = 'left', fontSize = 23, fill = '#FFFFFF' } = {}) {
  ctx.save();
  ctx.font = `700 ${fontSize}px "StickmanHand"`;
  const metrics = ctx.measureText(text);
  const padX = 14;
  const w = metrics.width + padX * 2;
  const h = Math.round(fontSize * 1.56);
  const rx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  const ry = y - h / 2;

  ctx.fillStyle = fill;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rx + w / 2, y + 1);
  ctx.restore();
  return { x: rx, y: ry, w, h };
}

function synthesizeFallbackCandles(trade, count = 8) {
  const entry = Number(trade.entryPrice || 100);
  const exit = Number(trade.exitPrice || entry);
  const pullDir = String(trade.side || 'BUY').toUpperCase() === 'BUY' ? -1 : 1;
  const span = Math.max(Math.abs(exit - entry), Math.abs(entry) * 0.0018);
  const anchors = [entry, entry + pullDir * span * 0.3, (entry + exit) / 2, exit];
  const tIn = Math.floor(Date.parse(trade.entryTimeIso || '') / 1000) || 1700000000;
  const tOut = Math.floor(Date.parse(trade.exitTimeIso || '') / 1000) || (tIn + 1800);
  const digits = Number(trade.digits ?? 2);
  const spread = span * 0.14;

  let prev = entry;
  return Array.from({ length: count }, (_, i) => {
    const u = i / Math.max(1, count - 1);
    const pos = u * (anchors.length - 1);
    const k = Math.min(anchors.length - 2, Math.floor(pos));
    const c = anchors[k] + (anchors[k + 1] - anchors[k]) * (pos - k);
    const o = prev;
    prev = c;
    return {
      t: tIn + Math.round((tOut - tIn) * u),
      o: Number(o.toFixed(digits)),
      h: Number((Math.max(o, c) + spread).toFixed(digits)),
      l: Number((Math.min(o, c) - spread).toFixed(digits)),
      c: Number(c.toFixed(digits))
    };
  });
}

function buildWavePoints(trade) {
  const rawWave = Array.isArray(trade.wave) ? trade.wave : [];
  const pts = rawWave
    .filter(pt => pt && Number.isFinite(Number(pt.c ?? pt.close)))
    .map((pt, idx) => {
      const c = Number(pt.c ?? pt.close);
      const o = Number.isFinite(Number(pt.o ?? pt.open)) ? Number(pt.o ?? pt.open) : c;
      const h = Number.isFinite(Number(pt.h ?? pt.high)) ? Number(pt.h ?? pt.high) : Math.max(o, c);
      const l = Number.isFinite(Number(pt.l ?? pt.low)) ? Number(pt.l ?? pt.low) : Math.min(o, c);
      return {
        t: Number(pt.t ?? pt.time ?? idx),
        o,
        h,
        l,
        c
      };
    });

  if (pts.length >= 4) return pts;
  return synthesizeFallbackCandles(trade, 14);
}

function withChartCard(width, height, title, titleFont, rightTag, outPath, drawBody) {
  ensureFontsRegistered();
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const padX = 16;
  const padY = 14;
  const cardW = width - padX * 2;
  const cardH = height - padY * 2;
  drawHandBox(ctx, padX, padY, cardW, cardH, 4.5, 22);

  const headerBottom = padY + 86;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = titleFont;
  ctx.fillStyle = INK;
  ctx.fillText(title, padX + 26, padY + 44);

  drawTag(ctx, padX + cardW - 24, padY + 44, rightTag.text, rightTag.color, {
    align: 'right',
    fontSize: rightTag.fontSize,
    fill: rightTag.fill
  });

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(padX + 18, headerBottom);
  ctx.lineTo(padX + cardW - 18, headerBottom);
  ctx.stroke();

  drawBody(ctx, { padX, padY, cardW, cardH, headerBottom });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
  return outPath;
}

/**
 * Vẽ ảnh biểu đồ Nến Nhật OHLC thực tế (1026x768) cho từng lệnh MT5.
 */
export function renderTradeWavePng(trade, outPath, { width = 1026, height = 768 } = {}) {
  const isWin = Number(trade.netProfit || 0) >= 0;
  const accent = isWin ? GREEN : RED;
  const digits = Number(trade.digits ?? 2);
  const sign = isWin ? '+' : '';
  const isBuy = String(trade.side || 'BUY').toUpperCase() === 'BUY';
  const title = `${trade.symbol} · ${trade.side} ${Number(trade.volume ?? trade.lot ?? 0.01).toFixed(2)} lot`;
  const usdSign = Number(trade.netProfit || 0) < 0 ? '-' : '+';
  const reasonLabel = `${trade.exitReason || (isWin ? 'TP' : 'SL')} (${usdSign}$${Math.abs(Number(trade.netProfit || 0)).toFixed(2)})`;

  return withChartCard(
    width,
    height,
    title,
    '700 34px "StickmanSansBold"',
    { text: reasonLabel, color: accent, fontSize: 25, fill: isWin ? '#F0FDF4' : '#FEF2F2' },
    outPath,
    (ctx, { padX, padY, cardW, cardH, headerBottom }) => {

  const pts = buildWavePoints(trade);
  const axisW = 146;
  const plotX = padX + 26;
  const plotY = headerBottom + 24;
  const plotW = cardW - 26 - axisW - 14;
  const plotH = cardH - (plotY - padY) - 56;

  const entryPrice = Number(trade.entryPrice ?? pts[0].c);
  const exitPrice = Number(trade.exitPrice ?? pts[pts.length - 1].c);
  const sl = Number(trade.sl || 0);
  const tp = Number(trade.tp || 0);

  const allPrices = [];
  pts.forEach(p => allPrices.push(p.h, p.l, p.o, p.c));
  allPrices.push(entryPrice, exitPrice);
  if (sl > 0) allPrices.push(sl);
  if (tp > 0) allPrices.push(tp);

  const minP = Math.min(...allPrices);
  const maxP = Math.max(...allPrices);
  const span = Math.max(maxP - minP, Math.abs(entryPrice) * 0.0012);
  const yMin = minP - span * 0.14;
  const yMax = maxP + span * 0.14;

  const mapY = (price) => plotY + ((yMax - price) / (yMax - yMin)) * plotH;
  const yEntry = mapY(entryPrice);
  const yExit = mapY(exitPrice);

  // Vùng màu TP / SL dịu nhẹ để phân biệt tức thì phần thưởng vs rủi ro
  const profitTarget = tp > 0 ? tp : (isWin ? exitPrice : null);
  const riskStop = sl > 0 ? sl : (!isWin ? exitPrice : null);

  if (profitTarget !== null) {
    const yTp = mapY(profitTarget);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.12)';
    const topY = Math.min(yEntry, yTp);
    ctx.fillRect(plotX, topY, plotW, Math.abs(yTp - yEntry));
  }
  if (riskStop !== null) {
    const ySl = mapY(riskStop);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.11)';
    const topY = Math.min(yEntry, ySl);
    ctx.fillRect(plotX, topY, plotW, Math.abs(ySl - yEntry));
  }

  // Tính sẵn vị trí các nhãn mức TP / Entry / SL bên trục phải để tránh đè chữ lưới giá
  const levelLines = [];
  if (tp > 0) levelLines.push({ y: mapY(tp), label: `TP ${formatPrice(tp, digits)}`, color: GREEN });
  levelLines.push({ y: yEntry, label: `Vào ${formatPrice(entryPrice, digits)}`, color: MUTED });
  if (sl > 0) levelLines.push({ y: mapY(sl), label: `SL ${formatPrice(sl, digits)}`, color: RED });

  levelLines.sort((a, b) => a.y - b.y);
  let lastTagY = -999;
  for (const lv of levelLines) {
    lv.drawY = clamp(Math.max(lv.y, lastTagY + 40), plotY + 20, plotY + plotH - 20);
    lastTagY = lv.drawY;
  }

  // 4 đường lưới ngang + trục giá bên phải (ẩn số lưới nếu đè lên nhãn mức giá)
  ctx.font = '600 21px "StickmanSans"';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i++) {
    const ratio = i / gridSteps;
    const pVal = yMax - ratio * (yMax - yMin);
    const gy = plotY + ratio * plotH;
    drawDashedLine(ctx, plotX, gy, plotX + plotW, GRID, 1.8, [6, 8]);
    if (!levelLines.some(lv => Math.abs(gy - lv.drawY) < 48)) {
      ctx.fillStyle = '#64748B';
      ctx.fillText(formatPrice(pVal, digits), plotX + plotW + 12, gy);
    }
  }

  // Trục dọc tách plot và cột giá
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(plotX + plotW, plotY);
  ctx.lineTo(plotX + plotW, plotY + plotH);
  ctx.stroke();

  // Đường mức TP / Entry / SL + nhãn phải
  levelLines.forEach((lv) => {
    drawDashedLine(ctx, plotX, lv.y, plotX + plotW, lv.color, 2.8, [10, 7]);
    drawTag(ctx, plotX + plotW + 10, lv.drawY, lv.label, lv.color, { align: 'left', fontSize: 19 });
  });

  // Vẽ từng cây nến Nhật OHLC thực thụ
  const slotW = plotW / Math.max(pts.length, 6);
  const candleW = clamp(slotW * 0.64, 15, 42);
  const getCx = (idx) => plotX + slotW * (idx + 0.5);

  pts.forEach((p, idx) => {
    const cx = getCx(idx);
    const yH = mapY(p.h);
    const yL = mapY(p.l);
    const yO = mapY(p.o);
    const yC = mapY(p.c);
    const isBull = p.c >= p.o;

    // Râu nến (Wick)
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, yH);
    ctx.lineTo(cx, yL);
    ctx.stroke();

    // Thân nến (Body) đậm màu xanh lá / đỏ + viền mực
    const bodyTop = Math.min(yO, yC);
    const bodyH = Math.max(6, Math.abs(yC - yO));
    const bx = cx - candleW / 2;

    ctx.fillStyle = isBull ? BULL_FILL : BEAR_FILL;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(bx, bodyTop, candleW, bodyH, 3);
    ctx.fill();
    ctx.stroke();
  });

  // Tìm nến vào lệnh, thoát lệnh và nến quét ngược sâu nhất (MAE)
  const tInSec = Math.floor(Date.parse(trade.entryTimeIso || '') / 1000);
  const tOutSec = Math.floor(Date.parse(trade.exitTimeIso || '') / 1000);
  let entryIdx = 0;
  let exitIdx = pts.length - 1;

  if (Number.isFinite(tInSec)) {
    entryIdx = pts.reduce((best, p, i) => (Math.abs(p.t - tInSec) < Math.abs(pts[best].t - tInSec) ? i : best), 0);
  }
  if (Number.isFinite(tOutSec)) {
    exitIdx = pts.reduce((best, p, i) => (Math.abs(p.t - tOutSec) < Math.abs(pts[best].t - tOutSec) ? i : best), pts.length - 1);
  }
  if (exitIdx <= entryIdx) exitIdx = Math.max(entryIdx + 1, pts.length - 1);

  let worstIdx = entryIdx;
  let worstPrice = pts[entryIdx].c;
  let bestIdx = entryIdx;
  let bestPrice = pts[entryIdx].c;
  for (let i = entryIdx; i <= exitIdx && i < pts.length; i++) {
    const advExt = isBuy ? pts[i].l : pts[i].h;
    const favExt = isBuy ? pts[i].h : pts[i].l;
    if ((isBuy && advExt < worstPrice) || (!isBuy && advExt > worstPrice)) {
      worstPrice = advExt;
      worstIdx = i;
    }
    if ((isBuy && favExt > bestPrice) || (!isBuy && favExt < bestPrice)) {
      bestPrice = favExt;
      bestIdx = i;
    }
  }

  // Điểm VÀO + nhãn (đặt về phía ít nến nhất theo hướng giá chạy ban đầu)
  const xIn = getCx(entryIdx);
  ctx.fillStyle = SKY;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(xIn, yEntry, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const initialUp = pts[Math.min(pts.length - 1, entryIdx + 2)].c >= entryPrice;
  const inTagY = clamp(yEntry + (initialUp ? 36 : -36), plotY + 24, plotY + plotH - 24);
  drawTag(ctx, clamp(xIn, plotX + 64, plotX + plotW - 64), inTagY, 'VÀO', SKY, { align: 'center', fontSize: 21 });

  // Điểm QUÉT NGƯỢC (cho lệnh thắng) hoặc ĐỈNH XANH trước khi đảo chiều (cho lệnh thua SL)
  const exc = (isWin && Number(trade.maePips || 0) > 0 && worstIdx > entryIdx && worstIdx < exitIdx)
    ? {
        idx: worstIdx,
        price: worstPrice,
        color: AMBER,
        fill: '#FFFBEB',
        text: `Quét ngược -${formatMoveValue(trade.maePips, trade.moveUnit)} ${trade.moveUnit}`,
        preferBelow: isBuy
      }
    : (!isWin && Number(trade.mfePips || 0) > 0 && bestIdx > entryIdx && bestIdx < exitIdx)
      ? {
          idx: bestIdx,
          price: bestPrice,
          color: '#0D9488',
          fill: '#F0FDFA',
          text: `Đỉnh xanh +${formatMoveValue(trade.mfePips, trade.moveUnit)} ${trade.moveUnit}`,
          preferBelow: !isBuy
        }
      : null;

  if (exc) {
    const xExt = getCx(exc.idx);
    const yExt = mapY(exc.price);
    ctx.fillStyle = exc.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(xExt, yExt, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const candY = clamp(yExt + (exc.preferBelow ? 36 : -36), plotY + 26, plotY + plotH - 26);
    const hitsLine = levelLines.some(lv => Math.abs(candY - lv.y) < 24);
    if (hitsLine) {
      const placeRight = xExt < plotX + plotW * 0.62;
      let sideY = clamp(yExt + (exc.preferBelow ? 8 : -8), plotY + 24, plotY + plotH - 24);
      if (levelLines.some(lv => Math.abs(sideY - lv.y) < 20)) {
        sideY = clamp(yExt + (exc.preferBelow ? -24 : 24), plotY + 24, plotY + plotH - 24);
      }
      drawTag(ctx, xExt + (placeRight ? 16 : -16), sideY, exc.text, exc.color, {
        align: placeRight ? 'left' : 'right',
        fontSize: 20,
        fill: exc.fill
      });
    } else {
      drawTag(ctx, clamp(xExt, plotX + 140, plotX + plotW - 140), candY, exc.text, exc.color, {
        align: 'center',
        fontSize: 20,
        fill: exc.fill
      });
    }
  }

  // Điểm THOÁT + nhãn (luôn đặt phía ngoài cụm nến dựa trên vị trí thực tế của Exit vs Entry)
  const xOut = getCx(Math.min(exitIdx, pts.length - 1));
  ctx.fillStyle = accent;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(xOut, yExit, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const exitAtTop = exitPrice >= entryPrice;
  const outTagY = clamp(yExit + (exitAtTop ? -36 : 36), plotY + 24, plotY + plotH - 24);
  drawTag(ctx, clamp(xOut, plotX + 80, plotX + plotW - 80), outTagY, 'THOÁT', accent, { align: 'center', fontSize: 21 });

  // Dòng thông tin trục X đáy biểu đồ (đúng khung TF & số cây nến thực tế từ MT5)
  const tfLabel = trade.waveTimeframe || trade.timeframe || trade.tf || 'M5';
  const candleCnt = Number(trade.inTradeCandleCount || trade.candleCount || pts.length);
  const tInStr = formatTimeShort(trade.entryTimeIso);
  const tOutStr = formatTimeShort(trade.exitTimeIso);
  const timeInfo = tInStr && tOutStr
    ? `Khung ${tfLabel} · ${candleCnt} nến · Giữ ${formatHold(trade.holdMinutes)} (${tInStr}–${tOutStr})`
    : `Khung ${tfLabel} · ${candleCnt} nến · Giữ ${formatHold(trade.holdMinutes)}`;
  ctx.fillStyle = '#64748B';
  ctx.font = '600 21px "StickmanSans"';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(timeInfo, plotX, plotY + plotH + 28);

  ctx.textAlign = 'right';
  ctx.fillText(`Độ trượt: ${formatMoveValue(trade.slippagePips || 0, trade.moveUnit)} ${trade.moveUnit}`, plotX + plotW, plotY + plotH + 28);
    }
  );
}

/**
 * Vẽ ảnh Đường cong vốn (Equity Curve 1026x768) cho hành trình 100 lệnh.
 */
export function renderEquityCurvePng(ledger, outPath, { width = 1026, height = 768, upToTradeNo } = {}) {
  const initBal = Number(ledger?.initialBalance || 1000);
  const targetTrades = Number(ledger?.targetTrades || 100);
  const rawTrades = Array.isArray(ledger?.trades) ? ledger.trades : [];
  const trades = Number.isFinite(Number(upToTradeNo))
    ? rawTrades.filter(t => Number(t.tradeNo) <= Number(upToTradeNo))
    : rawTrades;

  const equitySeries = [initBal];
  let running = initBal;
  for (const t of trades) {
    running = Number(t.balanceAfter ?? (running + Number(t.netProfit || 0)));
    equitySeries.push(running);
  }

  const endBal = equitySeries[equitySeries.length - 1];
  const netDelta = endBal - initBal;
  const isUp = netDelta >= 0;
  const accent = isUp ? GREEN : RED;
  const sign = isUp ? '+' : '';
  const pct = initBal > 0 ? ((netDelta / initBal) * 100).toFixed(2) : '0.00';

  const usdSign = netDelta < 0 ? '-' : '+';
  return withChartCard(
    width,
    height,
    `ĐƯỜNG CONG VỐN · ${trades.length}/${targetTrades} LỆNH`,
    '700 32px "StickmanSansBold"',
    { text: `${usdSign}$${Math.abs(netDelta).toFixed(2)} (${sign}${pct}%)`, color: accent, fontSize: 24, fill: isUp ? '#F0FDF4' : '#FEF2F2' },
    outPath,
    (ctx, { padX, padY, cardW, cardH, headerBottom }) => {

  const axisW = 132;
  const plotX = padX + 30;
  const plotY = headerBottom + 28;
  const plotW = cardW - 30 - axisW - 14;
  const plotH = cardH - (plotY - padY) - 62;

  const minE = Math.min(...equitySeries, initBal);
  const maxE = Math.max(...equitySeries, initBal);
  const span = Math.max(maxE - minE, initBal * 0.015);
  const yMin = minE - span * 0.18;
  const yMax = maxE + span * 0.18;

  const plotInnerPad = 24;
  const mapX = (idx) => plotX + plotInnerPad + (idx / Math.max(1, equitySeries.length - 1)) * (plotW - plotInnerPad * 2);
  const mapY = (val) => plotY + ((yMax - val) / (yMax - yMin)) * plotH;
  const yBase = mapY(initBal);

  const baseTagY = clamp(yBase, plotY + 22, plotY + plotH - 22);

  // Grid & trục $ bên phải (ẩn số lưới nếu sát nhãn Gốc $)
  ctx.font = '600 21px "StickmanSans"';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const r = i / 4;
    const val = yMax - r * (yMax - yMin);
    const gy = plotY + r * plotH;
    drawDashedLine(ctx, plotX, gy, plotX + plotW, GRID, 1.8, [6, 8]);
    if (Math.abs(gy - baseTagY) >= 48) {
      ctx.fillStyle = '#64748B';
      ctx.fillText(`$${val.toFixed(0)}`, plotX + plotW + 12, gy);
    }
  }

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(plotX + plotW, plotY);
  ctx.lineTo(plotX + plotW, plotY + plotH);
  ctx.stroke();

  // Đường mốc vốn ban đầu
  drawDashedLine(ctx, plotX, yBase, plotX + plotW, '#64748B', 2.8, [10, 7]);
  drawTag(ctx, plotX + plotW + 10, baseTagY, `Gốc $${initBal.toFixed(0)}`, MUTED, {
    align: 'left',
    fontSize: 19
  });

  // Tô vùng lãi xanh / lỗ đỏ so với đường vốn ban đầu
  for (const [clipY, clipH, fill] of [
    [plotY, Math.max(0, yBase - plotY), 'rgba(34, 197, 94, 0.17)'],
    [yBase, Math.max(0, plotY + plotH - yBase), 'rgba(239, 68, 68, 0.16)']
  ]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX, clipY, plotW, clipH);
    ctx.clip();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(mapX(0), yBase);
    equitySeries.forEach((val, idx) => ctx.lineTo(mapX(idx), mapY(val)));
    ctx.lineTo(mapX(equitySeries.length - 1), yBase);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Đường cong chính
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  equitySeries.forEach((val, idx) => {
    const x = mapX(idx);
    const y = mapY(val);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Chấm từng mốc lệnh + nhãn đáy / hiện tại
  let troughIdx = 0;
  equitySeries.forEach((val, idx) => {
    if (val < equitySeries[troughIdx]) troughIdx = idx;
    const x = mapX(idx);
    const y = mapY(val);
    const isNodeWin = idx === 0 ? true : val >= equitySeries[idx - 1];
    ctx.fillStyle = idx === 0 ? '#64748B' : (isNodeWin ? BULL_FILL : BEAR_FILL);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(x, y, idx === equitySeries.length - 1 ? 12 : 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (equitySeries.length <= 10) {
      ctx.fillStyle = idx === 0 ? '#94A3B8' : MUTED;
      ctx.font = '700 20px "StickmanSansBold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(idx === 0 ? 'Gốc' : `#${trades[idx - 1]?.tradeNo ?? idx}`, x, plotY + plotH + 16);
    }
  });

  if (troughIdx > 0 && troughIdx < equitySeries.length - 1 && equitySeries[troughIdx] < initBal) {
    const tx = clamp(mapX(troughIdx), plotX + 95, plotX + plotW - 95);
    const ty = clamp(mapY(equitySeries[troughIdx]) + 42, plotY + 26, plotY + plotH - 26);
    drawTag(ctx, tx, ty, `Đáy $${equitySeries[troughIdx].toFixed(2)}`, RED, {
      align: 'center',
      fontSize: 21,
      fill: '#FEF2F2'
    });
  }

  const endX = clamp(mapX(equitySeries.length - 1) - 18, plotX + 120, plotX + plotW - 14);
  const endY = clamp(mapY(endBal) - 42, plotY + 28, plotY + plotH - 28);
  drawTag(ctx, endX, endY, `Hiện tại $${endBal.toFixed(2)}`, accent, {
    align: 'right',
    fontSize: 23,
    fill: isUp ? '#F0FDF4' : '#FEF2F2'
  });

  if (equitySeries.length > 10) {
    ctx.fillStyle = '#64748B';
    ctx.font = '600 21px "StickmanSans"';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`Khởi đầu #0 ($${initBal.toFixed(0)})`, plotX, plotY + plotH + 28);
    ctx.textAlign = 'right';
    ctx.fillText(`Mốc #${trades[trades.length - 1]?.tradeNo ?? trades.length}`, plotX + plotW, plotY + plotH + 28);
  }
    }
  );
}

export { buildWavePoints };
