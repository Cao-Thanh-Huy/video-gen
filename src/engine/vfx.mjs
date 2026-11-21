import { FONT_CATALOG } from '../core/config.mjs';
import { applyEasing, clamp, lerp, pseudoRand } from './motion-fx.mjs';
import { drawStyledCard, resolveSemanticAccent } from './themes.mjs';

const CONFETTI_SEEDS = Object.freeze(
  Array.from({ length: 44 }, (_, i) => {
    const ang = (((i * 137.508) % 360) * Math.PI) / 180;
    const spd = 135 + ((i * 53) % 245);
    return {
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 145,
      size: 6 + (i % 6),
      rot: (i * 41) % 360,
      vrot: (i % 2 === 0 ? 1 : -1) * (170 + ((i * 31) % 260)),
      colorIdx: i % 5
    };
  })
);

const CONFETTI_PALETTE = Object.freeze(['#22C55E', '#FACC15', '#38BDF8', '#FB7185', '#A78BFA']);

/**
 * Quét bút dạ quang phía sau từ khóa nổi bật
 */
export function drawHighlighter(ctx, x, y, w, h, progress, color, skew = -0.06) {
  const p = applyEasing(clamp(progress, 0, 1), 'out');
  if (p <= 0.005) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.fillStyle = color || 'rgba(250, 204, 21, 0.42)';
  ctx.beginPath();
  ctx.roundRect(0, 0, Math.max(4, w * p), h, 8);
  ctx.fill();
  ctx.restore();
}

/**
 * Con dấu đóng mạnh kết quả lệnh (TP HIT / SL CUT) nghiêng + viền nét đứt
 */
export function drawStampVerdict(ctx, cx, cy, {
  text = 'TP HIT',
  subtext = '',
  color = '#15803D',
  progress = 1,
  theme = null,
  width = 276,
  height = 88
} = {}) {
  if (progress <= 0.001) return;
  const p = clamp(progress, 0, 1);
  const scale = p < 0.34
    ? lerp(2.15, 0.94, applyEasing(p / 0.34, 'out'))
    : lerp(0.94, 1.0, applyEasing((p - 0.34) / 0.66, 'out'));
  const alpha = clamp(p * 3.4, 0, 1);
  const effColor = resolveSemanticAccent(color, theme);
  const isDark = Boolean(theme?.isDark);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.085);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;

  const hw = width / 2;
  const hh = height / 2;

  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.95)';
  ctx.strokeStyle = effColor;
  ctx.lineWidth = 4.8;
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.5)' : 'rgba(15,23,42,0.16)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, width, height, 14);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.roundRect(-hw + 7, -hh + 7, width - 14, height - 14, 9);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = effColor;
  ctx.font = `700 ${text.length > 15 ? 25 : 29}px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, subtext ? -11 : 0);

  if (subtext) {
    ctx.font = `600 15px "${FONT_CATALOG.sans.family}"`;
    ctx.fillStyle = theme?.muted || '#64748B';
    ctx.fillText(subtext, 0, 19);
  }
  ctx.restore();
}

/**
 * Thẻ KPI đếm số chạy động (Rolling Counter) cho P&L / R-multiple / Số dư
 */
export function drawRollingCounter(ctx, w, h, {
  label = 'KẾT QUẢ LỆNH',
  startValue = 0,
  endValue = 0,
  liveValue = null,
  liveSub = null,
  livePrice = null,
  priceDigits = 2,
  prefix = '$',
  suffix = '',
  decimals = 2,
  showSign = true,
  subStart = null,
  subEnd = null,
  subSuffix = 'R',
  subNote = '',
  accent = null,
  progress = 1,
  theme = null,
  boil = 0
} = {}) {
  const rawP = clamp(progress, 0, 1);
  const p = applyEasing(rawP, 'smooth');
  const isFinished = rawP >= 0.96;
  const curVal = typeof liveValue === 'number' ? liveValue : lerp(startValue, endValue, p);
  const effAccent = typeof liveValue === 'number'
    ? (curVal >= 0 ? (theme?.green || '#15803D') : (theme?.red || '#DC2626'))
    : (accent
        ? resolveSemanticAccent(accent, theme)
        : (curVal >= 0 ? (theme?.green || '#15803D') : (theme?.red || '#DC2626')));

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 18,
    border: effAccent,
    strip: effAccent,
    stripW: 11,
    lineWidth: 3.5,
    boil,
    pseudoRand
  });

  const isCompact = h < 145;
  const padX = 28;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const headerText = typeof liveValue === 'number'
    ? (isFinished ? 'KẾT QUẢ ĐÃ CHỐT' : 'TRẠNG THÁI LỆNH (LIVE)')
    : label;
  ctx.fillStyle = theme?.muted || '#64748B';
  ctx.font = `600 ${isCompact ? 16 : 19}px "${FONT_CATALOG.sans.family}"`;
  ctx.fillText(headerText, padX, isCompact ? 15 : 19);

  const absText = Math.abs(curVal).toFixed(decimals);
  const signStr = curVal < 0 ? '-' : (showSign && curVal > 0 ? '+' : '');
  const formatted = `${signStr}${prefix}${absText}${suffix}`;

  ctx.fillStyle = effAccent;
  ctx.font = `700 ${isCompact ? 40 : 48}px "${FONT_CATALOG.sansBold.family}"`;
  ctx.fillText(formatted, padX, isCompact ? 42 : 50);

  let subLine = '';
  if (typeof liveSub === 'number') {
    const rSign = liveSub > 0 ? '+' : '';
    const rPart = `${rSign}${liveSub.toFixed(2)}${subSuffix}`;
    if (isFinished) {
      subLine = subNote ? `${rPart} · ${subNote}` : rPart;
    } else if (typeof livePrice === 'number' && Number.isFinite(livePrice)) {
      const d = Math.max(0, Math.min(5, Number(priceDigits ?? 2)));
      subLine = `${rPart} · Giá đang chạy: ${livePrice.toFixed(d)}`;
    } else {
      subLine = `${rPart} · Đang chạy lệnh...`;
    }
  } else if (typeof subStart === 'number' && typeof subEnd === 'number') {
    const curSub = lerp(subStart, subEnd, p);
    const rSign = curSub > 0 ? '+' : '';
    const rPart = `${rSign}${curSub.toFixed(2)}${subSuffix}`;
    subLine = isFinished && subNote ? `${rPart} · ${subNote}` : rPart;
  } else {
    subLine = subNote || '';
  }

  if (subLine) {
    ctx.fillStyle = theme?.muted || '#475569';
    ctx.font = `600 ${isCompact ? 16 : 18}px "${FONT_CATALOG.sans.family}"`;
    ctx.fillText(subLine, padX, isCompact ? 96 : 110, Math.max(120, w - padX - 18));
  }
}

/**
 * Pháo giấy ăn mừng chốt lời TP hoàn toàn tất định (không dùng Math.random)
 */
export function drawConfettiBurst(ctx, originX, originY, elapsed, seedOffset = 0) {
  if (elapsed <= 0 || elapsed > 2.2) return;
  ctx.save();
  for (let i = 0; i < CONFETTI_SEEDS.length; i++) {
    const p = CONFETTI_SEEDS[i];
    const jitter = 0.88 + pseudoRand(i + seedOffset * 13) * 0.24;
    const x = originX + p.vx * jitter * elapsed;
    const y = originY + p.vy * jitter * elapsed + 265 * elapsed * elapsed;
    const alpha = clamp(1 - elapsed / 2.2, 0, 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(((p.rot + p.vrot * elapsed) * Math.PI) / 180);
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = CONFETTI_PALETTE[p.colorIdx];
    ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.62);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Lóe sáng nhẹ khi giá chạm TP/SL
 */
export function drawImpactFlash(ctx, x, y, w, h, elapsed, color, radius = 18) {
  if (elapsed <= 0 || elapsed > 0.55) return;
  const alpha = (1 - elapsed / 0.55) * 0.22;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.restore();
}

/**
 * Tính độ rung khung hình (damped screen-shake) hoàn toàn tất định cho SL hoặc đóng dấu
 */
export function computeScreenShake(vfxEvents, localTime) {
  if (!Array.isArray(vfxEvents) || !vfxEvents.length) return { dx: 0, dy: 0 };
  let dx = 0;
  let dy = 0;
  for (const ev of vfxEvents) {
    if (ev.kind !== 'shake') continue;
    const elapsed = localTime - (ev.at ?? 0);
    const dur = ev.duration ?? 0.42;
    if (elapsed > 0 && elapsed < dur) {
      const decay = Math.pow(1 - elapsed / dur, 1.4);
      const amp = ev.amplitude ?? 7.5;
      dx += Math.sin(elapsed * 78) * amp * decay;
      dy += Math.cos(elapsed * 64) * amp * 0.65 * decay;
    }
  }
  return { dx, dy };
}

/**
 * Thước đo cảm xúc Risk-Reward (R-Meter) chạy sống theo giá nến hiện tại:
 * SL (-1.0R) ◄───●───────► TP (+2.5R)
 */
export function drawRMeter(ctx, w, h, {
  liveR = 0,
  minR = -1.1,
  maxR = 2.6,
  globalTime = 0,
  theme = null,
  boil = 0
} = {}) {
  const red = theme?.red || '#DC2626';
  const green = theme?.green || '#15803D';
  const muted = theme?.muted || '#64748B';
  const danger = liveR <= -0.5;
  const borderCol = liveR > 0.05 ? green : (danger ? red : (theme?.cardBorder || '#1E1C1A'));

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 16,
    border: borderCol,
    lineWidth: 2.8,
    shadowBlur: 10,
    boil,
    pseudoRand
  });

  const padX = 20;
  const barX = padX;
  const barW = w - padX * 2;
  const barY = Math.round(h * 0.56);
  const barH = 14;

  const span = Math.max(0.5, maxR - minR);
  const toX = (r) => barX + clamp((r - minR) / span, 0, 1) * barW;
  const zeroX = toX(0);
  const curX = toX(liveR);

  const fmtR = (val) => {
    const fixed2 = Number(val).toFixed(2);
    return fixed2.endsWith('0') ? Number(val).toFixed(1) : fixed2;
  };

  // Nhãn 3 mốc SL / 0R / TP phía trên (khớp đúng tỷ lệ R thực tế của lệnh)
  ctx.textBaseline = 'top';
  ctx.font = `700 13px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'left';
  ctx.fillStyle = red;
  ctx.fillText(`SL ${fmtR(minR)}R`, barX, 11);

  ctx.textAlign = 'center';
  ctx.fillStyle = muted;
  ctx.fillText('VÀO (0R)', zeroX, 11);

  ctx.textAlign = 'right';
  ctx.fillStyle = green;
  ctx.fillText(`TP +${fmtR(maxR)}R`, barX + barW, 11);

  // Rãnh nền chia 2 vùng đỏ / xanh dịu
  ctx.fillStyle = theme?.redSoft || 'rgba(239, 68, 68, 0.16)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, Math.max(4, zeroX - barX), barH, [7, 0, 0, 7]);
  ctx.fill();

  ctx.fillStyle = theme?.greenSoft || 'rgba(34, 197, 94, 0.16)';
  ctx.beginPath();
  ctx.roundRect(zeroX, barY, Math.max(4, barX + barW - zeroX), barH, [0, 7, 7, 0]);
  ctx.fill();

  // Thanh fill động từ 0R tới liveR
  const fillCol = liveR >= 0 ? (theme?.bull || '#22C55E') : (theme?.bear || '#EF4444');
  ctx.fillStyle = fillCol;
  const fx = Math.min(zeroX, curX);
  const fw = Math.max(3, Math.abs(curX - zeroX));
  ctx.beginPath();
  ctx.roundRect(fx, barY, fw, barH, 6);
  ctx.fill();

  // Vạch giữa 0R
  ctx.strokeStyle = theme?.ink || '#1E1C1A';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(zeroX, barY - 4);
  ctx.lineTo(zeroX, barY + barH + 4);
  ctx.stroke();

  // Kim tròn hiện tại (có vòng cảnh báo nhấp nháy khi tiến sát SL!)
  if (danger) {
    const pulse = 0.5 + 0.5 * Math.sin(globalTime * 11);
    ctx.save();
    ctx.strokeStyle = red;
    ctx.globalAlpha *= 0.75 * pulse;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(curX, barY + barH / 2, 11 + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = fillCol;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(curX, barY + barH / 2, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/**
 * Thẻ bí ẩn (? / ? / ?) cho 3 giây mở màn gây tò mò (Curiosity Gap Hook) — không lộ lãi sớm!
 */
export function drawMysteryTradeCards(ctx, layer, localTime, globalTime, theme) {
  const w = layer.w || 580;
  const h = layer.h || 178;
  const from = layer.from ?? 0;
  const trades = Array.isArray(layer.trades) ? layer.trades.slice(0, 3) : [];
  const count = Math.max(1, trades.length || 3);
  const gap = 16;
  const cardW = Math.floor((w - gap * (count - 1)) / count);
  const boil = Math.floor(globalTime * 6);

  for (let i = 0; i < count; i++) {
    const t = trades[i] || { tradeNo: i + 1, symbol: `LỆNH #${i + 1}`, side: 'MT5' };
    const cx = i * (cardW + gap);
    const delay = from + i * 0.28;
    const rawU = clamp((localTime - delay) / 0.42, 0, 1);
    if (rawU <= 0.01) continue;
    const pop = applyEasing(rawU, 'out-back');
    const floatY = Math.sin(globalTime * 2.8 + i * 1.5) * 3.5;

    ctx.save();
    ctx.translate(cx + cardW / 2, h / 2 + floatY);
    ctx.scale(pop, pop);
    ctx.translate(-cardW / 2, -h / 2);

    const accent = i === 0 ? (theme?.red || '#DC2626') : (i === 1 ? (theme?.amber || '#D97706') : (theme?.sky || '#0284C7'));
    drawStyledCard(ctx, 0, 0, cardW, h, theme, {
      radius: 18,
      border: accent,
      strip: accent,
      stripW: 8,
      lineWidth: 3.2,
      boil: boil + i * 9,
      pseudoRand
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = theme?.muted || '#64748B';
    ctx.font = `700 14px "${FONT_CATALOG.sansBold.family}"`;
    ctx.fillText(`LỆNH #${String(t.tradeNo || i + 1).padStart(3, '0')}`, cardW / 2 + 4, 16);

    ctx.fillStyle = theme?.ink || '#1E1C1A';
    ctx.font = `700 18px "${FONT_CATALOG.sansBold.family}"`;
    ctx.fillText(`${t.symbol || 'MT5'} · ${t.side || ''}`.trim(), cardW / 2 + 4, 38);

    // Dấu hỏi chấm "?" nảy nhịp gây tò mò
    const qScale = 1 + 0.08 * Math.sin(globalTime * 4.5 + i * 1.1);
    ctx.save();
    ctx.translate(cardW / 2 + 4, 108);
    ctx.scale(qScale, qScale);
    ctx.fillStyle = accent;
    ctx.font = `700 54px "${FONT_CATALOG.hand.family}"`;
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 0);
    ctx.restore();

    ctx.fillStyle = accent;
    ctx.font = `700 13px "${FONT_CATALOG.sansBold.family}"`;
    ctx.fillText('LÃI HAY CẮT LỖ?', cardW / 2 + 4, h - 28);
    ctx.restore();
  }
}
