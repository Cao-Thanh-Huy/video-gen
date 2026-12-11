import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const W = 1280;
const H = 840;

let fontsReady = false;
function ensureHistoryFonts() {
  if (fontsReady) return;
  const winFonts = 'C:/Windows/Fonts';
  const map = {
    Hist_Med: 'Montserrat-Medium.ttf',
    Hist_Semi: 'Montserrat-SemiBold.ttf',
    Hist_Bold: 'Montserrat-Bold.ttf',
    Hist_Extra: 'Montserrat-ExtraBold.ttf',
    Hist_Mono: 'consola.ttf',
    Hist_MonoBold: 'consolab.ttf'
  };
  for (const [alias, file] of Object.entries(map)) {
    const full = path.join(winFonts, file);
    if (fs.existsSync(full)) {
      try { GlobalFonts.registerFromPath(full, alias); } catch { /* ignore */ }
    }
  }
  fontsReady = true;
}

const F = {
  med: 'Hist_Med',
  semi: 'Hist_Semi',
  bold: 'Hist_Bold',
  extra: 'Hist_Extra',
  mono: 'Hist_Mono',
  monoBold: 'Hist_MonoBold'
};

function fmtPrice(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return n.toFixed(digits);
}

function fmtMoney(val, showPlus = true) {
  const n = Number(val || 0);
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n > 0.005) return `${showPlus ? '+' : ''}$${abs}`;
  if (n < -0.005) return `-$${abs}`;
  return '$0.00';
}

function fmtVnTimeShort(unixSec) {
  if (!unixSec) return '';
  const d = new Date((Number(unixSec) + 7 * 3600) * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function fmtHoldDuration(mins) {
  const m = Math.max(0, Math.round(Number(mins || 0)));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h >= 24) {
    const days = Math.floor(h / 24);
    const rh = h % 24;
    return rh > 0 ? `${days}d ${rh}h` : `${days}d`;
  }
  return rm > 0 ? `${h}h ${String(rm).padStart(2, '0')}m` : `${h}h`;
}

function displaySymbol(sym) {
  const s = String(sym || '').trim();
  if (/^GOLDmicro$/i.test(s)) return 'GOLD';
  if (/^US500Cash$/i.test(s)) return 'US500';
  return s || 'MT5';
}

function findBarIndexByTime(bars, targetSec, fallbackIdx = 0) {
  if (!bars.length || !Number.isFinite(targetSec)) return fallbackIdx;
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < bars.length; i++) {
    const t = Number(bars[i].t || 0);
    if (t <= targetSec) {
      const diff = targetSec - t;
      if (diff <= bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
  }
  if (bestDiff === Infinity) {
    for (let i = 0; i < bars.length; i++) {
      const diff = Math.abs(Number(bars[i].t || 0) - targetSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
  }
  return bestIdx;
}

/**
 * Vẽ ảnh MT5 History Chart chuẩn thực tế (1280x840 PNG) từ 100% dữ liệu nến & lịch sử lệnh thật MT5.
 * Tối ưu độ rõ nét để đăng kèm bình luận ghim Facebook cùng link XM Copy Trading.
 */
export function renderMt5HistoryChartCard(trade, outPngPath, options = {}) {
  ensureHistoryFonts();

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const bars = Array.isArray(options.bars) && options.bars.length
    ? options.bars
    : (Array.isArray(trade.wave) ? trade.wave : []);
  const tfLabel = String(options.timeframe || trade.waveTimeframe || 'H1').toUpperCase();
  const digits = Number.isInteger(trade.digits) ? trade.digits : 2;
  const sym = displaySymbol(trade.symbol);
  const side = String(trade.side || 'BUY').toUpperCase();
  const isBuy = side === 'BUY';
  const entry = Number(trade.entryPrice || 0);
  const exit = Number(trade.exitPrice || 0);
  const sl = Number(trade.sl || 0);
  const net = Number(trade.netProfit || 0);
  const isWin = net >= 0;
  const rMult = Number(trade.rMultiple || 0);
  const vol = Number(trade.volume || 0);
  const unitLabel = trade.moveUnit || 'pip';
  const pipsMoved = Number(trade.pipsMoved || 0);
  const tradeNo = Number(trade.tradeNo || 0);
  const targetTrades = Number(options.targetTrades || 100);
  const balanceAfter = Number(trade.balanceAfter || 0);

  const entrySec = trade.entryTimeMsc ? Math.floor(Number(trade.entryTimeMsc) / 1000) : (bars[0]?.t || 0);
  const exitSec = trade.exitTimeMsc ? Math.floor(Number(trade.exitTimeMsc) / 1000) : (bars.at(-1)?.t || 0);

  const entryIdx = findBarIndexByTime(bars, entrySec, 0);
  const exitIdx = Math.max(entryIdx, findBarIndexByTime(bars, exitSec, Math.max(0, bars.length - 1)));

  // Colors — Authentic dark MT5 Terminal + Midnight Capital clarity
  const C = {
    bg: '#090D14',
    chartBg: '#0C111A',
    headerBg: '#0E1420',
    cardBg: '#101724',
    border: 'rgba(255, 255, 255, 0.10)',
    grid: 'rgba(148, 163, 184, 0.11)',
    text: '#F3F6FA',
    muted: '#8B99AE',
    gold: '#E5C16B',
    green: '#27D17F',
    red: '#FF4D62',
    buyBlue: '#38BDF8',
    sellAmber: '#FB923C'
  };

  // 1. Background
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent line
  const topLineGrad = ctx.createLinearGradient(0, 0, W, 0);
  topLineGrad.addColorStop(0, isWin ? C.green : C.red);
  topLineGrad.addColorStop(0.5, C.gold);
  topLineGrad.addColorStop(1, isWin ? C.green : C.red);
  ctx.fillStyle = topLineGrad;
  ctx.fillRect(0, 0, W, 3);

  // 2. Top MT5 Terminal Header Bar
  const headH = 58;
  ctx.fillStyle = C.headerBg;
  ctx.fillRect(0, 3, W, headH);
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 3 + headH);
  ctx.lineTo(W, 3 + headH);
  ctx.stroke();

  // Left: Live dot + Symbol, TF + Broker Tag + Episode/Trade No
  ctx.fillStyle = isWin ? C.green : C.red;
  ctx.beginPath();
  ctx.arc(30, 32, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.text;
  ctx.font = `24px "${F.extra}"`;
  const symTitle = `${sym}, ${tfLabel}`;
  ctx.fillText(symTitle, 48, 33);
  const symW = ctx.measureText(symTitle).width;

  // Trade badge pill
  const trBadgeX = 48 + symW + 18;
  const trBadgeText = `LỆNH #${String(tradeNo).padStart(3, '0')} / ${targetTrades}`;
  ctx.font = `15px "${F.bold}"`;
  const trBW = ctx.measureText(trBadgeText).width + 24;
  ctx.fillStyle = 'rgba(229, 193, 107, 0.14)';
  ctx.strokeStyle = 'rgba(229, 193, 107, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(trBadgeX, 18, trBW, 28, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = C.gold;
  ctx.textAlign = 'center';
  ctx.fillText(trBadgeText, trBadgeX + trBW / 2, 33);

  // Side + Vol badge
  const sideX = trBadgeX + trBW + 12;
  const sideText = `${side} ${vol.toFixed(2)} LOT`;
  const sideCol = isBuy ? C.buyBlue : C.sellAmber;
  ctx.font = `15px "${F.bold}"`;
  const sideW = ctx.measureText(sideText).width + 24;
  ctx.fillStyle = isBuy ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 146, 60, 0.14)';
  ctx.strokeStyle = sideCol;
  ctx.beginPath();
  ctx.roundRect(sideX, 18, sideW, 28, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = sideCol;
  ctx.fillText(sideText, sideX + sideW / 2, 33);

  // Subtitle: MT5 History Chart tag
  ctx.textAlign = 'left';
  ctx.fillStyle = C.muted;
  ctx.font = `15px "${F.semi}"`;
  ctx.fillText('XMGlobal-MT5 · Lịch Sử Giao Dịch Thật', sideX + sideW + 18, 33);

  // Right: Net PnL + R pill
  const rSign = rMult >= 0 ? '+' : '';
  const pnlBadgeText = `${fmtMoney(net, true)}  (${rSign}${rMult.toFixed(2)}R)`;
  ctx.font = `20px "${F.extra}"`;
  const pnlW = ctx.measureText(pnlBadgeText).width + 30;
  const pnlX = W - 24 - pnlW;
  ctx.fillStyle = isWin ? 'rgba(39, 209, 127, 0.16)' : 'rgba(255, 77, 98, 0.16)';
  ctx.strokeStyle = isWin ? C.green : C.red;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(pnlX, 14, pnlW, 36, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isWin ? C.green : C.red;
  ctx.textAlign = 'center';
  ctx.fillText(pnlBadgeText, pnlX + pnlW / 2, 33);

  // Hold duration right beside PnL
  const holdText = `Giữ ${fmtHoldDuration(trade.holdMinutes)}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = C.muted;
  ctx.font = `15px "${F.monoBold}"`;
  ctx.fillText(holdText, pnlX - 16, 33);

  // 3. Main MT5 Candlestick Plot Area
  const plotX = 24;
  const plotY = 74;
  const axisW = 114;
  const plotW = W - plotX - axisW - 18;
  const plotH = 566;
  const timeAxisY = plotY + plotH;

  ctx.fillStyle = C.chartBg;
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(plotX, plotY, plotW + axisW, plotH + 34, 12);
  ctx.fill();
  ctx.stroke();

  // Vertical divider between chart & right price axis
  const axisX = plotX + plotW;
  ctx.strokeStyle = C.border;
  ctx.beginPath();
  ctx.moveTo(axisX, plotY);
  ctx.lineTo(axisX, timeAxisY);
  ctx.moveTo(plotX, timeAxisY);
  ctx.lineTo(axisX + axisW, timeAxisY);
  ctx.stroke();

  if (bars.length > 0) {
    const allPrices = [
      ...bars.flatMap(b => [Number(b.h), Number(b.l)]),
      ...(entry > 0 ? [entry] : []),
      ...(exit > 0 ? [exit] : []),
      ...(sl > 0 ? [sl] : [])
    ].filter(v => Number.isFinite(v) && v > 0);

    const rawMin = Math.min(...allPrices);
    const rawMax = Math.max(...allPrices);
    const rawSpan = Math.max(rawMax - rawMin, Math.pow(10, -digits) * 20);
    const minP = rawMin - rawSpan * 0.11;
    const maxP = rawMax + rawSpan * 0.13;
    const span = maxP - minP;

    const priceToY = p => plotY + 14 + (1 - (p - minP) / span) * (plotH - 28);
    const padL = 26;
    const padR = 26;
    const stepX = (plotW - padL - padR) / Math.max(1, bars.length);
    const idxToX = i => plotX + padL + (i + 0.5) * stepX;

    // 3a. Horizontal Grid + Price Axis Labels
    const gridRows = 6;
    ctx.save();
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.font = `14px "${F.mono}"`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= gridRows; g++) {
      const p = minP + (span * g) / gridRows;
      const gy = priceToY(p);
      ctx.beginPath();
      ctx.moveTo(plotX + 1, gy);
      ctx.lineTo(axisX - 1, gy);
      ctx.stroke();
      ctx.fillText(fmtPrice(p, digits), axisX + 10, gy);
    }

    // 3b. Vertical Grid + Time Axis Labels
    const maxTimeTicks = 6;
    const stride = Math.max(1, Math.ceil(bars.length / maxTimeTicks));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < bars.length; i += stride) {
      const gx = idxToX(i);
      ctx.beginPath();
      ctx.moveTo(gx, plotY + 1);
      ctx.lineTo(gx, timeAxisY - 1);
      ctx.stroke();
      ctx.fillText(fmtVnTimeShort(bars[i].t), gx, timeAxisY + 17);
    }
    ctx.restore();

    // 3c. Subtle Shaded In-Trade Window
    const xIn = idxToX(entryIdx);
    const xOut = idxToX(exitIdx);
    const winX0 = Math.max(plotX + 2, xIn - stepX * 0.45);
    const winX1 = Math.min(axisX - 2, xOut + stepX * 0.45);
    ctx.fillStyle = isWin ? 'rgba(39, 209, 127, 0.055)' : 'rgba(255, 77, 98, 0.055)';
    ctx.fillRect(winX0, plotY + 1, Math.max(8, winX1 - winX0), plotH - 2);

    // 3d. Shaded Risk & Reward Zones inside Trade Window (super intuitive!)
    if (entry > 0 && sl > 0) {
      const yE = priceToY(entry);
      const yS = priceToY(sl);
      ctx.fillStyle = 'rgba(255, 77, 98, 0.075)';
      ctx.fillRect(winX0, Math.min(yE, yS), Math.max(8, winX1 - winX0), Math.abs(yS - yE));
    }
    if (entry > 0 && exit > 0 && isWin) {
      const yE = priceToY(entry);
      const yX = priceToY(exit);
      ctx.fillStyle = 'rgba(39, 209, 127, 0.085)';
      ctx.fillRect(winX0, Math.min(yE, yX), Math.max(8, winX1 - winX0), Math.abs(yX - yE));
    }

    // 3e. Real MT5 OHLC Candlesticks
    const bodyW = Math.max(4, Math.min(16, stepX * 0.62));
    bars.forEach((b, i) => {
      const cx = idxToX(i);
      const yO = priceToY(Number(b.o));
      const yC = priceToY(Number(b.c));
      const yH = priceToY(Number(b.h));
      const yL = priceToY(Number(b.l));
      const up = Number(b.c) >= Number(b.o);
      const inTrade = i >= entryIdx && i <= exitIdx;
      const col = up ? C.green : C.red;

      ctx.save();
      ctx.globalAlpha = inTrade ? 1 : 0.62;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = inTrade ? 2.0 : 1.5;

      // Wick
      ctx.beginPath();
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();

      // Body
      const top = Math.min(yO, yC);
      const bh = Math.max(2.2, Math.abs(yC - yO));
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
      ctx.restore();
    });

    // 3f. Horizontal MT5 Price Levels (SL, Entry, Exit) + Right Axis Tags (de-overlapped!)
    const levelDefs = [];
    if (sl > 0) {
      levelDefs.push({
        key: 'sl',
        price: sl,
        y: priceToY(sl),
        color: C.red,
        fg: '#FFFFFF',
        leftLabel: `sl  ${fmtPrice(sl, digits)}`,
        dash: [7, 5]
      });
    }
    if (entry > 0) {
      levelDefs.push({
        key: 'entry',
        price: entry,
        y: priceToY(entry),
        color: sideCol,
        fg: '#060A11',
        leftLabel: `${side.toLowerCase()} ${vol.toFixed(2)}  @  ${fmtPrice(entry, digits)}`,
        dash: [6, 4]
      });
    }
    if (exit > 0) {
      levelDefs.push({
        key: 'exit',
        price: exit,
        y: priceToY(exit),
        color: isWin ? C.green : C.red,
        fg: isWin ? '#060A11' : '#FFFFFF',
        leftLabel: `close  @  ${fmtPrice(exit, digits)}`,
        dash: [4, 4]
      });
    }

    // De-overlap right-axis price tags
    const sortedTags = [...levelDefs].sort((a, b) => a.y - b.y);
    const tagH = 26;
    for (let i = 0; i < sortedTags.length; i++) {
      sortedTags[i].tagY = Math.max(plotY + tagH / 2 + 2, Math.min(timeAxisY - tagH / 2 - 2, sortedTags[i].y));
      if (i > 0 && sortedTags[i].tagY - sortedTags[i - 1].tagY < tagH + 4) {
        sortedTags[i].tagY = Math.min(timeAxisY - tagH / 2 - 2, sortedTags[i - 1].tagY + tagH + 4);
      }
    }

    for (const lv of levelDefs) {
      ctx.save();
      ctx.strokeStyle = lv.color;
      ctx.lineWidth = lv.key === 'entry' ? 1.8 : 1.6;
      ctx.setLineDash(lv.dash);
      ctx.beginPath();
      ctx.moveTo(plotX + 2, lv.y);
      ctx.lineTo(axisX - 2, lv.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Left inline MT5 level pill
      ctx.font = `14px "${F.monoBold}"`;
      const lw = ctx.measureText(lv.leftLabel).width + 18;
      const lx = plotX + 12;
      const ly = lv.y - 24;
      ctx.fillStyle = 'rgba(12, 17, 26, 0.90)';
      ctx.strokeStyle = lv.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(lx, Math.max(plotY + 6, ly), lw, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = lv.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(lv.leftLabel, lx + 9, Math.max(plotY + 6, ly) + 11.5);

      // Right price axis pill tag
      const ty = lv.tagY;
      ctx.fillStyle = lv.color;
      ctx.beginPath();
      ctx.roundRect(axisX + 4, ty - tagH / 2, axisW - 10, tagH, 5);
      ctx.fill();
      ctx.fillStyle = lv.fg;
      ctx.font = `14px "${F.monoBold}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtPrice(lv.price, digits), axisX + 4 + (axisW - 10) / 2, ty + 0.5);
      ctx.restore();
    }

    // 3g. Authentic MT5 Dotted Trade Connector Line + Entry & Exit Markers
    const yIn = priceToY(entry);
    const yOut = priceToY(exit);

    ctx.save();
    ctx.strokeStyle = isWin ? C.green : C.red;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(xIn, yIn);
    ctx.lineTo(xOut, yOut);
    ctx.stroke();
    ctx.setLineDash([]);

    // Entry Marker Arrow
    ctx.fillStyle = sideCol;
    ctx.strokeStyle = '#070B13';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (isBuy) {
      ctx.moveTo(xIn, yIn - 9);
      ctx.lineTo(xIn - 9, yIn + 8);
      ctx.lineTo(xIn + 9, yIn + 8);
    } else {
      ctx.moveTo(xIn, yIn + 9);
      ctx.lineTo(xIn - 9, yIn - 8);
      ctx.lineTo(xIn + 9, yIn - 8);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Exit Marker Arrow
    const exitCol = isWin ? C.green : C.red;
    ctx.fillStyle = exitCol;
    ctx.beginPath();
    if (isBuy) {
      ctx.moveTo(xOut, yOut + 9);
      ctx.lineTo(xOut - 9, yOut - 8);
      ctx.lineTo(xOut + 9, yOut - 8);
    } else {
      ctx.moveTo(xOut, yOut - 9);
      ctx.lineTo(xOut - 9, yOut + 8);
      ctx.lineTo(xOut + 9, yOut + 8);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Floating Result Callout Badge near Exit (floats cleanly above exit candle high!)
    const exitBarHighY = bars[exitIdx] ? priceToY(Number(bars[exitIdx].h)) : yOut;
    const moveSign = pipsMoved >= 0 ? '+' : '';
    const callText = `${moveSign}${pipsMoved} ${unitLabel}  ·  ${fmtMoney(net, true)}`;
    ctx.font = `17px "${F.extra}"`;
    const cw = ctx.measureText(callText).width + 28;
    const ch = 34;
    const callX = Math.max(plotX + 16, Math.min(axisX - cw - 16, xOut - cw / 2));
    const callY = Math.max(plotY + 12, Math.min(yOut, exitBarHighY) - ch - 18);
    ctx.shadowColor = exitCol;
    ctx.shadowBlur = 16;
    ctx.fillStyle = exitCol;
    ctx.beginPath();
    ctx.roundRect(callX, callY, cw, ch, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = isWin ? '#060A11' : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(callText, callX + cw / 2, callY + ch / 2 + 1);
    ctx.restore();
  }

  // 4. Bottom Authentic MT5 Order Details Card (6 Clear Columns)
  const cardX = 24;
  const cardY = 692;
  const cardW = W - 48;
  const cardH = 112;

  ctx.fillStyle = C.cardBg;
  ctx.strokeStyle = 'rgba(229, 193, 107, 0.36)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 14);
  ctx.fill();
  ctx.stroke();

  const slDistRaw = sl > 0 && entry > 0 ? Math.abs(entry - sl) : 0;
  const slUnitDiv = unitLabel === 'pip' ? (digits === 3 ? 0.01 : 0.0001) : 1;
  const slMove = slDistRaw > 0 ? (slDistRaw / slUnitDiv) : 0;
  const slSub = sl > 0 ? `-${slMove.toFixed(1)} ${unitLabel}` : 'Không đặt';

  const cols = [
    {
      label: 'MÃ / LOẠI LỆNH',
      value: sym,
      sub: `${side} ${vol.toFixed(2)} lot`,
      valCol: C.text,
      subCol: sideCol
    },
    {
      label: 'GIÁ VÀO (ENTRY)',
      value: fmtPrice(entry, digits),
      sub: `${fmtVnTimeShort(entrySec)} VN`,
      valCol: sideCol,
      subCol: C.muted
    },
    {
      label: 'CẮT LỖ (STOP LOSS)',
      value: fmtPrice(sl, digits),
      sub: slSub,
      valCol: C.red,
      subCol: 'rgba(255, 77, 98, 0.85)'
    },
    {
      label: 'GIÁ THOÁT (EXIT)',
      value: fmtPrice(exit, digits),
      sub: `${fmtVnTimeShort(exitSec)} VN`,
      valCol: isWin ? C.green : C.red,
      subCol: C.muted
    },
    {
      label: 'BIẾN ĐỘNG / R',
      value: `${pipsMoved >= 0 ? '+' : ''}${pipsMoved} ${unitLabel}`,
      sub: `${rMult >= 0 ? '+' : ''}${rMult.toFixed(2)}R`,
      valCol: C.gold,
      subCol: isWin ? C.green : C.red
    },
    {
      label: 'KẾT QUẢ LỆNH',
      value: fmtMoney(net, true),
      sub: balanceAfter > 0 ? `Số dư: $${balanceAfter.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '',
      valCol: isWin ? C.green : C.red,
      subCol: C.muted
    }
  ];

  const colW = cardW / cols.length;
  cols.forEach((col, i) => {
    const cx = cardX + i * colW + 20;
    if (i > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cardX + i * colW, cardY + 18);
      ctx.lineTo(cardX + i * colW, cardY + cardH - 18);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = C.muted;
    ctx.font = `12.5px "${F.bold}"`;
    ctx.fillText(col.label, cx, cardY + 18, colW - 28);

    ctx.fillStyle = col.valCol;
    ctx.font = `24px "${F.monoBold}"`;
    ctx.fillText(col.value, cx, cardY + 44, colW - 28);

    if (col.sub) {
      ctx.fillStyle = col.subCol;
      ctx.font = `14.5px "${F.semi}"`;
      ctx.fillText(col.sub, cx, cardY + 78, colW - 28);
    }
  });

  // 5. Subtle Footer Watermark (no account ID, no Bot/EA comments)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#5D6B7E';
  ctx.font = `13px "${F.semi}"`;
  ctx.fillText('Trading · Hành Trình 100 Lệnh Thực Chiến MT5', 26, H - 18);

  ctx.textAlign = 'right';
  ctx.fillText('Dữ liệu thật từ MT5 · Không phải lời khuyên đầu tư tài chính', W - 26, H - 18);

  fs.mkdirSync(path.dirname(outPngPath), { recursive: true });
  fs.writeFileSync(outPngPath, canvas.toBuffer('image/png'));
  return outPngPath;
}
