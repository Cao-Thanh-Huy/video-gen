import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { FONT_CATALOG, resolveFontFile } from '../core/config.mjs';
import { resolveThemePreset, drawStyledCard } from './themes.mjs';
import { buildAnimatedCandles } from './live-charts.mjs';
import { pseudoRand } from './motion-fx.mjs';

let fontsReady = false;
function ensureFontsRegistered() {
  if (fontsReady) return;
  for (const spec of Object.values(FONT_CATALOG)) {
    const file = resolveFontFile(spec.file);
    if (file && fs.existsSync(file)) {
      try { GlobalFonts.registerFromPath(file, spec.family); } catch { /* ignore */ }
    }
  }
  fontsReady = true;
}

function pickHeroTrade(project) {
  const trades = [];
  for (const shot of project.shots || []) {
    for (const layer of shot.layers || []) {
      if (layer.type === 'live_candlestick' && layer.trade) {
        trades.push(layer.trade);
      }
    }
  }
  if (!trades.length) return null;

  // Ưu tiên lệnh thắng có cú quét ngược MAE kịch tính nhất, sau đó tới |R| lớn nhất
  return trades.sort((a, b) => {
    const score = (t) => {
      const isWin = Number(t.netProfit || 0) >= 0;
      const maeBonus = isWin && Number(t.maePips || 0) > 0 ? 10 : 0;
      return maeBonus + Math.abs(Number(t.rMultiple || 0));
    };
    return score(b) - score(a);
  })[0];
}

function drawThumbnailBot(ctx, cx, cy, isWin) {
  ctx.save();
  ctx.translate(cx, cy);
  const ink = '#1E1C1A';
  const accent = isWin ? '#15803D' : '#DC2626';

  // Thân Bot
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-28, 18, 56, 40, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.roundRect(-14, 28, 28, 18, 6);
  ctx.fill();
  ctx.stroke();

  // Ăng-ten
  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(0, -56);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, -60, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tai nghe đỏ
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.roundRect(-48, -22, 14, 30, 7);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(34, -22, 14, 30, 7);
  ctx.fill();
  ctx.stroke();

  // Quai tai nghe
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.arc(0, -8, 42, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();

  // Đầu Bot
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-38, -40, 76, 58, 20);
  ctx.fill();
  ctx.stroke();

  // Màn hình khuôn mặt
  ctx.fillStyle = isWin ? '#ECFDF5' : '#FEF2F2';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-28, -30, 56, 38, 12);
  ctx.fill();
  ctx.stroke();

  // Mắt cười ăn mừng hoặc kiên định
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  if (isWin) {
    for (const ex of [-12, 12]) {
      ctx.beginPath();
      ctx.arc(ex, -12, 6.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, -4, 8, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Hai tay giơ cao ăn mừng
    ctx.beginPath();
    ctx.moveTo(-28, 28);
    ctx.lineTo(-48, -4);
    ctx.moveTo(28, 28);
    ctx.lineTo(48, -4);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(-12, -12, 4.5, 0, Math.PI * 2);
    ctx.arc(12, -12, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-8, -2);
    ctx.lineTo(8, -2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawThumbnailChartCard(ctx, trade, x, y, w, h, theme) {
  ctx.save();
  ctx.translate(x, y);
  const isWin = Number(trade.netProfit || 0) >= 0;
  const isBuy = String(trade.side || 'BUY').toUpperCase() === 'BUY';
  const accent = isWin ? '#15803D' : '#DC2626';

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 26,
    fill: '#FFFFFF',
    border: '#1E1C1A',
    lineWidth: 5,
    shadowBlur: 28,
    shadowAlpha: 0.16,
    boil: 0,
    pseudoRand
  });

  // Header (hiển thị cặp tiền, chiều lệnh và khung TF thực tế)
  ctx.fillStyle = '#1E1C1A';
  ctx.font = `700 26px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tfTag = trade.waveTimeframe || trade.timeframe || trade.tf;
  const headerStr = tfTag ? `${trade.symbol || 'MT5'} · ${trade.side || 'BUY'} · ${tfTag}` : `${trade.symbol || 'MT5'} · ${trade.side || 'BUY'}`;
  ctx.fillText(headerStr, 26, 38);

  const rVal = Number(trade.rMultiple || 0);
  const rTag = `${rVal >= 0 ? '+' : ''}${rVal.toFixed(2)}R`;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(w - 156, 16, 134, 42, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 24px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'center';
  ctx.fillText(rTag, w - 89, 38);

  const padL = 24;
  const padR = 24;
  const padT = 78;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const candles = buildAnimatedCandles(trade, 16);
  const entry = Number(trade.entryPrice ?? candles[0].c);
  const exit = Number(trade.exitPrice ?? candles.at(-1).c);
  const sl = Number(trade.sl || 0);
  const tp = Number(trade.tp || 0);

  const prices = [entry, exit];
  candles.forEach(c => prices.push(c.h, c.l));
  if (sl > 0) prices.push(sl);
  if (tp > 0) prices.push(tp);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = Math.max(maxP - minP, Math.abs(entry) * 0.001);
  const yMin = minP - span * 0.14;
  const yMax = maxP + span * 0.14;
  const mapY = (p) => padT + ((yMax - p) / (yMax - yMin)) * plotH;

  const yEntry = mapY(entry);
  if (tp > 0) {
    const yTp = mapY(tp);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
    ctx.fillRect(padL, Math.min(yEntry, yTp), plotW, Math.abs(yTp - yEntry));
    ctx.strokeStyle = '#15803D';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(padL, yTp);
    ctx.lineTo(padL + plotW, yTp);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (sl > 0) {
    const ySl = mapY(sl);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.13)';
    ctx.fillRect(padL, Math.min(yEntry, ySl), plotW, Math.abs(ySl - yEntry));
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(padL, ySl);
    ctx.lineTo(padL + plotW, ySl);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Nến Nhật to sắc nét
  const slotW = plotW / candles.length;
  const cw = Math.max(14, Math.min(24, slotW * 0.64));
  let worstIdx = 0;
  let worstPrice = candles[0].c;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const cx = padL + slotW * (i + 0.5);
    const isBull = c.c >= c.o;
    if (i > 0 && i < candles.length - 1) {
      const adv = isBuy ? c.l : c.h;
      if ((isBuy && adv < worstPrice) || (!isBuy && adv > worstPrice)) {
        worstPrice = adv;
        worstIdx = i;
      }
    }
    ctx.strokeStyle = '#1E1C1A';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx, mapY(c.h));
    ctx.lineTo(cx, mapY(c.l));
    ctx.stroke();

    ctx.fillStyle = isBull ? '#22C55E' : '#EF4444';
    ctx.strokeStyle = '#1E1C1A';
    ctx.lineWidth = 2.2;
    const top = Math.min(mapY(c.o), mapY(c.c));
    const bh = Math.max(6, Math.abs(mapY(c.c) - mapY(c.o)));
    ctx.beginPath();
    ctx.roundRect(cx - cw / 2, top, cw, bh, 3);
    ctx.fill();
    ctx.stroke();
  }

  // Vòng khoanh cam điểm quét sát SL + mũi tên xanh phóng tới TP
  if (isWin && worstIdx > 0) {
    const wx = padL + slotW * (worstIdx + 0.5);
    const wy = mapY(worstPrice);
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(wx, wy, 30, 24, -0.15, 0, Math.PI * 2);
    ctx.stroke();

    // Mũi tên lớn hướng tới đích TP
    const ex = padL + slotW * (candles.length - 0.8);
    const ey = mapY(exit) + (isBuy ? 22 : -22);
    ctx.strokeStyle = '#15803D';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(wx + 24, wy - (isBuy ? 14 : -14));
    ctx.quadraticCurveTo((wx + ex) * 0.5, (wy + ey) * 0.52, ex - 10, ey);
    ctx.stroke();
    const ang = Math.atan2(ey - wy, ex - wx);
    ctx.beginPath();
    ctx.moveTo(ex - 10 - Math.cos(ang - 0.55) * 20, ey - Math.sin(ang - 0.55) * 20);
    ctx.lineTo(ex - 10, ey);
    ctx.lineTo(ex - 10 - Math.cos(ang + 0.55) * 20, ey - Math.sin(ang + 0.55) * 20);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Tự động tạo Thumbnail YouTube 1280x720 độ tương phản cao, đọc rõ cả trên màn hình điện thoại
 */
export function generateEpisodeThumbnail(project, outPngPath) {
  ensureFontsRegistered();
  const W = 1280;
  const H = 720;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const theme = resolveThemePreset(project.theme || 'whiteboard-pro');

  // Nền bảng trắng dot-grid sáng rõ + dải màu xéo tương phản góc phải
  ctx.fillStyle = '#FAFAF5';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(30, 28, 26, 0.08)';
  for (let gx = 28; gx < W; gx += 36) {
    for (let gy = 28; gy < H; gy += 36) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const heroTrade = pickHeroTrade(project);
  const isWin = heroTrade ? Number(heroTrade.netProfit || 0) >= 0 : true;
  const accent = isWin ? '#15803D' : '#DC2626';

  // Dải góc phải tạo chiều sâu mạnh cho thumbnail
  ctx.save();
  ctx.fillStyle = isWin ? 'rgba(21, 128, 61, 0.11)' : 'rgba(220, 38, 38, 0.11)';
  ctx.beginPath();
  ctx.moveTo(760, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(620, H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Viền khung đậm kiểu tạp chí / YouTube whiteboard
  ctx.strokeStyle = '#1E1C1A';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, W - 10, H - 10);

  // Badge trên trái: Hành trình 100 lệnh
  const topLabel = project.hudLabel || 'HÀNH TRÌNH 100 LỆNH MT5';
  ctx.font = `700 24px "${FONT_CATALOG.sansBold.family}"`;
  const badgeW = Math.min(560, ctx.measureText(topLabel).width + 44);
  ctx.fillStyle = '#1E1C1A';
  ctx.beginPath();
  ctx.roundRect(52, 46, badgeW, 50, 14);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(topLabel, 74, 72);

  // Tiêu đề khổng lồ dễ đọc trên điện thoại
  const hasMaeComeback = Boolean(heroTrade && isWin && Number(heroTrade.maePips || 0) > 0);
  const line1 = hasMaeComeback ? 'QUÉT SÁT SL' : (heroTrade ? `${heroTrade.symbol} ${heroTrade.side}` : 'BOT MT5 THỰC CHIẾN');
  const rHero = heroTrade ? Number(heroTrade.rMultiple || 0) : 0;
  const line2 = hasMaeComeback
    ? `BẬT +${Math.abs(rHero).toFixed(2)}R!`
    : (heroTrade ? `${rHero >= 0 ? '+' : ''}${rHero.toFixed(2)}R THỰC TẾ` : (project.title || '100 LỆNH MT5'));

  // Dòng 1: Highlight vàng nổi bật
  ctx.save();
  ctx.fillStyle = hasMaeComeback ? '#FEF08A' : '#E0F2FE';
  ctx.beginPath();
  ctx.roundRect(48, 134, 540, 96, 16);
  ctx.fill();
  ctx.fillStyle = hasMaeComeback ? '#B91C1C' : '#1E1C1A';
  ctx.font = `700 74px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(line1, 66, 184, 515);
  ctx.restore();

  // Dòng 2: Khổng lồ cực đậm màu Xanh/Đỏ có viền trắng nổi khối
  ctx.save();
  ctx.font = `700 94px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#FFFFFF';
  ctx.strokeText(line2, 54, 304, 580);
  ctx.fillStyle = accent;
  ctx.fillText(line2, 54, 304, 580);
  ctx.restore();

  // Tổng số dư / lợi nhuận tập + Bot MT5 mascot ở góc dưới trái
  const events = project.accountTimeline?.events || [];
  const initBal = project.accountTimeline?.initialBalance ?? 1000;
  const finalBal = events.length ? events.at(-1).balanceAfter : initBal;
  const netEp = finalBal - initBal;
  const netStr = `${netEp >= 0 ? '+' : '-'}$${Math.abs(netEp).toFixed(2)}`;

  drawThumbnailBot(ctx, 134, 548, netEp >= 0);

  // Hộp kết quả nổi bật bên cạnh Bot
  drawStyledCard(ctx, 210, 444, 424, 198, theme, {
    radius: 22,
    fill: '#FFFFFF',
    border: accent,
    strip: accent,
    stripW: 14,
    lineWidth: 4.5,
    shadowBlur: 18,
    boil: 0,
    pseudoRand
  });

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#475569';
  ctx.font = `700 22px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(`SỐ DƯ MT5 · ${events.length || 3} LỆNH`, 242, 466, 376);

  ctx.fillStyle = netEp >= 0 ? '#15803D' : '#DC2626';
  ctx.font = `700 62px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(netStr, 242, 502, 376);

  ctx.fillStyle = '#1E1C1A';
  ctx.font = `700 22px "${FONT_CATALOG.hand.family}"`;
  ctx.fillText(`Số dư: $${finalBal.toFixed(2)} · 100% lệnh thật`, 242, 586, 376);

  // Cột phải: Thẻ biểu đồ nến phóng to của lệnh kịch tính nhất
  if (heroTrade) {
    drawThumbnailChartCard(ctx, heroTrade, 668, 92, 562, 548, theme);
  }

  fs.mkdirSync(path.dirname(outPngPath), { recursive: true });
  fs.writeFileSync(outPngPath, canvas.toBuffer('image/png'));
  return outPngPath;
}
