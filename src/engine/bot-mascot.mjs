import { FONT_CATALOG } from '../core/config.mjs';
import { applyEasing, boilSeed, clamp, pseudoRand } from './motion-fx.mjs';
import { wrapVietnameseLines } from './captions.mjs';
import { evaluateLiveTradeMetrics } from './live-charts.mjs';
import { drawStyledCard } from './themes.mjs';

/**
 * Xác định trạng thái cảm xúc động của nhân vật Bot MT5 dựa trên diễn biến thực tế của cây nến!
 * - 'curious': Mới vào lệnh, đang quan sát cấu trúc nến
 * - 'sweat': Giá quét ngược gần SL -> toát mồ hôi, giữ kỷ luật không dời SL
 * - 'hopeful': Giá đang xanh dương theo đúng hướng
 * - 'celebrate': Chạm TP -> ăn mừng nhảy lên, mắt sao lấp lánh
 * - 'shield': Chạm SL -> giơ khiên bảo vệ vốn điềm tĩnh
 */
function fmtPips(val, unit) {
  const n = Math.abs(Number(val || 0));
  if (!n) return '';
  const numStr = unit === 'giá' ? String(Math.round(n)) : n.toFixed(1);
  return `${numStr} ${unit || 'pip'}`;
}

export function resolveBotMood(trade, progress, { dramaRatio = null } = {}) {
  const p = clamp(progress, 0, 1);
  const isWin = Number(trade?.netProfit || 0) >= 0;
  const sym = trade?.symbol || 'MT5';
  const side = String(trade?.side || 'BUY').toUpperCase();
  const unit = trade?.moveUnit || 'pip';
  const rAbs = Math.abs(Number(trade?.rMultiple || 0)).toFixed(2);
  const maeStr = fmtPips(trade?.maePips, unit);
  const mfeStr = fmtPips(trade?.mfePips, unit);

  if (p >= 0.95) {
    return isWin
      ? { mood: 'celebrate', line: `Chạm TP +${rAbs}R! Giữ trọn sóng ${sym}!` }
      : { mood: 'shield', line: `Cắt lỗ gọn -${rAbs}R — bảo vệ vốn an toàn!` };
  }

  if (p < 0.07) {
    return { mood: 'curious', line: `Vào ${side} ${sym} đúng tín hiệu...` };
  }

  const { liveR, livePips, eventP, warpedP } = evaluateLiveTradeMetrics(trade, p, { dramaRatio });
  const reachedEvent = typeof eventP === 'number' && typeof warpedP === 'number' ? warpedP >= eventP - 0.06 : true;
  const livePipStr = fmtPips(livePips, unit);

  if (liveR <= -0.28) {
    return {
      mood: 'sweat',
      line: isWin && maeStr
        ? (reachedEvent
            ? `Quét -${maeStr} sát SL... không dời tay!`
            : (livePipStr
                ? `Đang quét ngược -${livePipStr}... giữ đúng SL!`
                : `Đang chịu rung lắc... giữ nguyên SL!`))
        : `${sym} gãy cấu trúc... giữ đúng SL!`
    };
  }
  if (liveR >= 0.20) {
    return {
      mood: 'hopeful',
      line: !isWin && mfeStr
        ? (reachedEvent
            ? `Đầu phiên xanh +${mfeStr}, theo sát nến!`
            : (livePipStr
                ? `Đang xanh +${livePipStr}, theo sát cấu trúc!`
                : `Đầu phiên xanh nhẹ, đang theo sát!`))
        : `Bật ngược đẹp! Thẳng tiến mục tiêu TP!`
    };
  }
  return { mood: 'curious', line: `Đang theo dõi sát nến ${sym}...` };
}

/**
 * Vẽ nhân vật Bot MT5 vẽ tay hoạt hình (phong cách Whiteboard Web5Ngay có hồn & biểu cảm 60fps)
 */
export function drawBotMascotCard(ctx, layer, progress, localTime, globalTime, theme) {
  const w = layer.w || 414;
  const h = layer.h || 176;
  const trade = layer.trade || null;
  const info = trade
    ? resolveBotMood(trade, progress, { dramaRatio: layer.dramaRatio ?? null })
    : { mood: layer.mood || 'curious', line: layer.speech || 'Kỷ luật 100 lệnh thật!' };

  const { mood, line } = info;
  const boil = boilSeed(globalTime, theme?.roughBorder !== false, 6);

  const moodColors = {
    curious: { border: theme?.sky || '#0284C7', bg: theme?.isDark ? 'rgba(14,116,144,0.22)' : '#F0F9FF', accent: theme?.sky || '#0284C7' },
    sweat: { border: theme?.amber || '#D97706', bg: theme?.isDark ? 'rgba(180,83,9,0.24)' : '#FFFBEB', accent: theme?.amber || '#D97706' },
    hopeful: { border: theme?.green || '#15803D', bg: theme?.isDark ? 'rgba(20,83,45,0.24)' : '#F0FDF4', accent: theme?.green || '#15803D' },
    celebrate: { border: theme?.green || '#15803D', bg: theme?.isDark ? 'rgba(20,83,45,0.34)' : '#DCFCE7', accent: theme?.green || '#15803D' },
    shield: { border: theme?.red || '#DC2626', bg: theme?.isDark ? 'rgba(127,29,29,0.30)' : '#FEF2F2', accent: theme?.red || '#DC2626' }
  };
  const pal = moodColors[mood] || moodColors.curious;

  drawStyledCard(ctx, 0, 0, w, h, theme, {
    radius: 18,
    fill: pal.bg,
    border: pal.border,
    strip: pal.border,
    stripW: 10,
    lineWidth: 3.2,
    shadowBlur: 12,
    boil,
    pseudoRand
  });

  // Vẽ nhân vật Bot bên trái thẻ (phóng nhẹ cho thẻ lớn 1:1 / 4:5 để cân đối khung)
  const isSpacious = h >= 215 && w >= 500;
  const botScale = isSpacious ? 1.14 : 1.0;
  const botCx = isSpacious ? 90 : 82;
  const botCy = h * 0.54;
  const ink = '#1E1C1A';

  // Nhịp chuyển động theo tâm trạng
  let bobY = Math.sin(globalTime * 3.4) * 3;
  let tilt = Math.sin(globalTime * 2.1) * 0.03;
  if (mood === 'celebrate') {
    bobY = -Math.abs(Math.sin(globalTime * 8.5)) * 12;
    tilt = Math.sin(globalTime * 8.5) * 0.08;
  } else if (mood === 'sweat') {
    bobY = Math.sin(globalTime * 18) * 1.8;
    tilt = Math.sin(globalTime * 22) * 0.035;
  } else if (mood === 'shield') {
    bobY = Math.sin(globalTime * 2.5) * 2;
    tilt = -0.02;
  }

  ctx.save();
  ctx.translate(botCx, botCy + bobY);
  ctx.scale(botScale, botScale);
  ctx.rotate(tilt);

  // Thân Bot
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.roundRect(-24, 16, 48, 34, 12);
  ctx.fill();
  ctx.stroke();

  // Miếng ngực cam đặc trưng của Bot MT5
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.roundRect(-12, 24, 24, 16, 5);
  ctx.fill();
  ctx.stroke();

  // Ăng-ten trên đỉnh đầu + sóng tín hiệu phát ra khi căng thẳng / ăn mừng
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.lineTo(0, -47);
  ctx.stroke();
  if (mood === 'sweat' || mood === 'celebrate') {
    const sigPhase = (globalTime * (mood === 'sweat' ? 2.6 : 1.9)) % 1;
    ctx.save();
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha *= (1 - sigPhase) * 0.72;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, -50, 7 + sigPhase * 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(0, -50, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tai nghe 2 bên (đỏ/cam giống hình Bot gốc)
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.roundRect(-41, -18, 12, 26, 6);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(29, -18, 12, 26, 6);
  ctx.fill();
  ctx.stroke();

  // Quai tai nghe cong trên đầu
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, -6, 36, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();

  // Đầu Bot bo tròn
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.roundRect(-32, -34, 64, 50, 18);
  ctx.fill();
  ctx.stroke();

  // Màn hình khuôn mặt bên trong đầu
  ctx.fillStyle = mood === 'celebrate' ? '#F0FDF4' : (mood === 'sweat' ? '#FFFBEB' : '#F8FAFC');
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-24, -25, 48, 32, 11);
  ctx.fill();
  ctx.stroke();

  // Biểu cảm mắt + miệng
  const blink = (globalTime % 3.6) > 3.46;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';

  if (mood === 'celebrate') {
    // Mắt cười cong vui sướng ^ ^
    ctx.lineWidth = 3;
    for (const ex of [-10, 10]) {
      ctx.beginPath();
      ctx.arc(ex, -10, 5.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    // Miệng cười toe toét
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, -3, 7, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (mood === 'sweat') {
    // Mắt lo lắng O O + lông mày nhíu
    ctx.lineWidth = 2.6;
    for (const ex of [-10, 10]) {
      ctx.beginPath();
      ctx.arc(ex, -11, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Miệng lượn sóng hồi hộp
    ctx.beginPath();
    ctx.moveTo(-8, -1);
    ctx.quadraticCurveTo(-4, -5, 0, -1);
    ctx.quadraticCurveTo(4, 3, 8, -1);
    ctx.stroke();

    // Giọt mồ hôi rơi liên tục + biểu tượng tim đập đỏ nhỏ bên cạnh!
    const dropPhase = (globalTime * 2.2) % 1;
    const dropY = -28 + dropPhase * 28;
    const dropAlpha = 1 - Math.pow(dropPhase, 2);
    ctx.save();
    ctx.globalAlpha *= dropAlpha;
    ctx.fillStyle = '#38BDF8';
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(26, dropY - 7);
    ctx.quadraticCurveTo(32, dropY + 2, 26, dropY + 6);
    ctx.quadraticCurveTo(20, dropY + 2, 26, dropY - 7);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Tim đỏ đập thình thịch góc trên trái đầu Bot
    const hBeat = 1 + 0.22 * Math.pow(Math.max(0, Math.sin(globalTime * 8.5)), 2);
    ctx.save();
    ctx.translate(-34, -36);
    ctx.scale(hBeat, hBeat);
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.bezierCurveTo(-8, -3, -8, -10, 0, -5);
    ctx.bezierCurveTo(8, -10, 8, -3, 0, 4);
    ctx.fill();
    ctx.restore();
  } else if (mood === 'shield') {
    // Mắt điềm tĩnh kiên định
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-15, -13);
    ctx.lineTo(-6, -11);
    ctx.moveTo(15, -13);
    ctx.lineTo(6, -11);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-10, -8, 2.5, 0, Math.PI * 2);
    ctx.arc(10, -8, 2.5, 0, Math.PI * 2);
    ctx.fill();
    // Miệng ngang bình tĩnh
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(7, 0);
    ctx.stroke();
  } else {
    // Curious / Hopeful: mắt tròn có chớp mắt tự nhiên
    ctx.lineWidth = 2.8;
    if (blink) {
      ctx.beginPath();
      ctx.moveTo(-14, -11);
      ctx.lineTo(-6, -11);
      ctx.moveTo(6, -11);
      ctx.lineTo(14, -11);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-10, -11, 3.6, 0, Math.PI * 2);
      ctx.arc(10, -11, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    if (mood === 'hopeful') {
      ctx.arc(0, -4, 6.5, 0.15 * Math.PI, 0.85 * Math.PI);
    } else {
      ctx.arc(0, -4, 4.5, 0.2 * Math.PI, 0.8 * Math.PI);
    }
    ctx.stroke();
  }

  // Tay & Đạo cụ theo cảm xúc
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  if (mood === 'celebrate') {
    // Hai tay giơ cao ăn mừng + sao lấp lánh
    ctx.beginPath();
    ctx.moveTo(-24, 24);
    ctx.lineTo(-42, -2);
    ctx.moveTo(24, 24);
    ctx.lineTo(42, -2);
    ctx.stroke();

    // Ngôi sao & ký hiệu $ lấp lánh ăn mừng TP
    const sp = 0.8 + 0.25 * Math.sin(globalTime * 10);
    ctx.fillStyle = '#F59E0B';
    ctx.font = `700 18px "${FONT_CATALOG.sansBold.family}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [sx, sy, sym] of [[-44, -22, '★'], [44, -22, '$']]) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(sp, sp);
      ctx.fillText(sym, 0, 0);
      ctx.restore();
    }
  } else if (mood === 'shield') {
    // Giơ khiên bảo vệ vốn bên phải + tia lửa chặn đòn đỏ
    ctx.fillStyle = '#15803D';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(20, 4);
    ctx.lineTo(42, 4);
    ctx.lineTo(42, 24);
    ctx.quadraticCurveTo(31, 38, 20, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Dấu tick trắng trên khiên
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(26, 18);
    ctx.lineTo(30, 23);
    ctx.lineTo(37, 13);
    ctx.stroke();
    // Tia chắn bật ra
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(46, 10);
    ctx.lineTo(54, 4);
    ctx.moveTo(47, 18);
    ctx.lineTo(56, 18);
    ctx.stroke();
  } else if (mood === 'curious') {
    // Tay trái hạ gọn, tay phải cầm kính lúp soi biểu đồ
    ctx.beginPath();
    ctx.moveTo(-24, 24);
    ctx.lineTo(-34, 38);
    ctx.moveTo(24, 24);
    ctx.lineTo(38, 14);
    ctx.stroke();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(44, 6, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Hai tay gọn tự nhiên
    ctx.beginPath();
    ctx.moveTo(-24, 24);
    ctx.lineTo(-34, 38);
    ctx.moveTo(24, 24);
    ctx.lineTo(34, 38);
    ctx.stroke();
  }

  ctx.restore();

  // Bong bóng thoại cảm xúc bên phải Bot
  const bubX = isSpacious ? 168 : 148;
  const bubY = isSpacious ? 20 : 18;
  const bubW = w - bubX - 18;
  const bubH = h - bubY * 2;

  ctx.save();
  ctx.fillStyle = theme?.isDark ? 'rgba(15, 23, 42, 0.88)' : '#FFFFFF';
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(bubX, bubY, bubW, bubH, 14);
  ctx.fill();
  ctx.stroke();

  // Đuôi bong bóng chỉ vào Bot
  ctx.beginPath();
  ctx.moveTo(bubX + 1, bubY + bubH * 0.44);
  ctx.lineTo(bubX - 12, bubY + bubH * 0.52);
  ctx.lineTo(bubX + 1, bubY + bubH * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Nhãn trạng thái nhỏ
  const badgeTxt = mood === 'celebrate'
    ? 'BOT MT5 · ĂN MỪNG TP'
    : mood === 'shield'
      ? 'BOT MT5 · PHÒNG THỦ SL'
      : mood === 'sweat'
        ? 'BOT MT5 · CHỊU RUNG LẮC'
        : 'BOT MT5 · ĐANG THEO DÕI';
  const badgeFont = isSpacious ? 15 : 13;
  const speechFont = isSpacious ? 24 : 20;
  const speechLineH = isSpacious ? 33 : 26;
  ctx.fillStyle = pal.accent;
  ctx.font = `700 ${badgeFont}px "${FONT_CATALOG.sansBold.family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(badgeTxt, bubX + 16, bubY + (isSpacious ? 16 : 12));

  // Lời thoại cảm xúc vẽ tay (căn giữa gọn trong bong bóng khi thẻ lớn 1:1 / 4:5)
  ctx.fillStyle = theme?.ink || '#1E1C1A';
  ctx.font = `700 ${speechFont}px "${FONT_CATALOG.hand.family}"`;
  const lines = wrapVietnameseLines(ctx, line, bubW - 30).slice(0, 3);
  const textStartY = isSpacious
    ? Math.max(bubY + 46, Math.round(bubY + 34 + (bubH - 44 - lines.length * speechLineH) / 2))
    : bubY + 34;
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, bubX + 16, textStartY + idx * speechLineH);
  });
  ctx.restore();
}
