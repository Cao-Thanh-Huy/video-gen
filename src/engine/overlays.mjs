import { FONT_CATALOG } from '../core/config.mjs';
import { isVietnameseCompoundPair } from './captions.mjs';
import { applyEasing, clamp, lerp } from './motion-fx.mjs';

/**
 * Lớp phủ HUD tinh tế:
 * - Thanh tiến độ siêu mảnh mép trên
 * - Pill tiến độ hành trình góc trên trái
 * - Pill Số Dư Tài Khoản MT5 chạy liên tục xuyên suốt 5 cảnh góc trên phải (nhảy xanh/đỏ ngay lúc chốt từng lệnh!)
 */
export function drawPersistentHud(ctx, plane, project, shot, globalTime, theme) {
  const hudCfg = project.visualStyle?.hud;
  if (!hudCfg) return;

  const totalDur = Math.max(0.1, project.rangeEnd || project.totalDuration || 1);
  const progress = clamp(globalTime / totalDur, 0, 1);

  ctx.save();

  // Thanh tiến độ siêu mảnh trên mép trên
  ctx.fillStyle = theme?.isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(30, 28, 26, 0.08)';
  ctx.fillRect(0, 0, plane.width, 4.5);
  ctx.fillStyle = theme?.sky || '#0284C7';
  ctx.fillRect(0, 0, plane.width * progress, 4.5);

  const py = plane.isCompactVertical ? 18 : 14;
  const fontSize = plane.isPortrait ? 18 : (plane.isCompactVertical ? 16 : 13);
  const pillH = plane.isPortrait ? 38 : (plane.isCompactVertical ? 34 : 28);

  // Pill tiến độ nhỏ gọn góc trên trái
  const label = typeof hudCfg === 'string'
    ? hudCfg
    : (project.hudLabel || project.title || 'MT5 STUDIO');
  if (label) {
    const px = 24;
    ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
    const tw = Math.min(plane.width * 0.42, ctx.measureText(label).width);
    const pillW = tw + 42;

    ctx.fillStyle = theme?.isDark ? 'rgba(15, 23, 42, 0.84)' : 'rgba(255, 255, 255, 0.90)';
    ctx.strokeStyle = theme?.isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(30, 28, 26, 0.14)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(globalTime * 4.8);
    ctx.save();
    ctx.globalAlpha *= pulse;
    ctx.fillStyle = theme?.green || '#22C55E';
    ctx.beginPath();
    ctx.arc(px + 15, py + pillH / 2, plane.isPortrait ? 5.5 : (plane.isCompactVertical ? 4.8 : 4.2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = theme?.ink || '#1E1C1A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + 28, py + pillH / 2 + 0.5, tw + 4);
  }

  // Pill Số Dư Tài Khoản MT5 liên tục góc trên phải (cập nhật ngay khi từng lệnh chạm TP/SL!)
  const acct = project.accountTimeline;
  if (acct && typeof acct.initialBalance === 'number') {
    let curBal = acct.initialBalance;
    let activeDelta = null;
    let deltaElapsed = 999;

    for (const ev of acct.events || []) {
      if (globalTime >= ev.hitTime) {
        const dt = globalTime - ev.hitTime;
        const u = applyEasing(clamp(dt / 0.65, 0, 1), 'out');
        curBal = lerp(ev.balanceBefore, ev.balanceAfter, u);
        if (dt < 2.6) {
          activeDelta = ev.delta;
          deltaElapsed = dt;
        }
      }
    }

    const netSinceStart = curBal - acct.initialBalance;
    const balColor = Math.abs(netSinceStart) < 0.01
      ? (theme?.ink || '#1E1C1A')
      : (netSinceStart > 0 ? (theme?.green || '#15803D') : (theme?.red || '#DC2626'));
    const balText = `SỐ DƯ MT5: $${curBal.toFixed(2)}`;

    ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
    const bw = ctx.measureText(balText).width + 32;
    const bx = plane.width - bw - 24;

    ctx.fillStyle = theme?.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = Math.abs(netSinceStart) < 0.01
      ? (theme?.isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(30, 28, 26, 0.16)')
      : balColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(bx, py, bw, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = balColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(balText, bx + bw / 2, py + pillH / 2 + 0.5);

    // Thanh mở khóa bí ẩn [#1 ?] [#2 ?] [#3 ?] ở giữa HUD (Zeigarnik Effect giữ người xem tới lệnh cuối!)
    const evList = Array.isArray(acct.events) ? acct.events : [];
    if (evList.length >= 2 && evList.length <= 4 && !plane.isPortrait) {
      const chipGap = 8;
      const chipFont = plane.isCompactVertical ? 14 : 12;
      const chipW = plane.isCompactVertical ? 114 : 98;
      const totalStripW = evList.length * chipW + (evList.length - 1) * chipGap;
      const leftBound = label ? (24 + Math.min(plane.width * 0.42, 340) + 52) : 24;
      const rightBound = bx - 14;
      if (rightBound - leftBound >= totalStripW + 8) {
        const stripX = Math.round((leftBound + rightBound - totalStripW) / 2);
        const activeTradeNo = shot?.layers?.find(l => l.type === 'live_candlestick' && l.trade)?.trade?.tradeNo ?? null;

        evList.forEach((ev, idx) => {
          const cx = stripX + idx * (chipW + chipGap);
          const unlocked = globalTime >= ev.hitTime;
          const isCurrent = !unlocked && !shot?.isColdOpen && activeTradeNo === ev.tradeNo;
          const unlockElapsed = unlocked ? (globalTime - ev.hitTime) : -1;
          const popScale = unlocked && unlockElapsed < 0.40
            ? lerp(0.84, 1.0, applyEasing(clamp(unlockElapsed / 0.36, 0, 1), 'out-back'))
            : 1.0;

          const isWin = Number(ev.delta || 0) >= 0;
          const resCol = isWin ? (theme?.green || '#15803D') : (theme?.red || '#DC2626');
          const absDelta = Math.abs(Number(ev.delta || 0));
          const chipLabel = unlocked
            ? `#${ev.tradeNo} ${isWin ? '+' : '-'}$${absDelta >= 10 ? absDelta.toFixed(0) : absDelta.toFixed(2)}`
            : `#${ev.tradeNo}  ?`;

          ctx.save();
          ctx.translate(cx + chipW / 2, py + pillH / 2);
          ctx.scale(popScale, popScale);
          ctx.fillStyle = unlocked
            ? (isWin
                ? (theme?.isDark ? 'rgba(20, 83, 45, 0.86)' : 'rgba(220, 252, 231, 0.96)')
                : (theme?.isDark ? 'rgba(127, 29, 29, 0.86)' : 'rgba(254, 226, 226, 0.96)'))
            : (theme?.isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.90)');
          ctx.strokeStyle = unlocked
            ? resCol
            : (isCurrent ? '#F59E0B' : (theme?.isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(30, 28, 26, 0.16)'));
          ctx.lineWidth = unlocked || isCurrent ? 2.0 : 1.3;
          ctx.beginPath();
          ctx.roundRect(-chipW / 2, -pillH / 2, chipW, pillH, pillH / 2);
          ctx.fill();
          ctx.stroke();

          ctx.font = `700 ${chipFont}px "${FONT_CATALOG.sansBold.family}"`;
          ctx.fillStyle = unlocked
            ? (theme?.isDark ? '#FFFFFF' : resCol)
            : (isCurrent ? '#D97706' : (theme?.isDark ? '#FACC15' : '#475569'));
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(chipLabel, 0, 0.5, chipW - 14);
          ctx.restore();
        });
      }
    }

    // Pop-up biến động (+$14.86 / -$6.30) bay nổi ngay bên dưới pill khi lệnh vừa chốt!
    if (activeDelta !== null && deltaElapsed < 2.6) {
      const popIn = applyEasing(clamp(deltaElapsed / 0.25, 0, 1), 'out-back');
      const fade = deltaElapsed > 2.0 ? clamp((2.6 - deltaElapsed) / 0.6, 0, 1) : 1;
      const dCol = activeDelta >= 0 ? (theme?.green || '#15803D') : (theme?.red || '#DC2626');
      const dTxt = `${activeDelta >= 0 ? '+' : '-'}$${Math.abs(activeDelta).toFixed(2)}`;

      ctx.save();
      ctx.globalAlpha *= fade;
      ctx.translate(bx + bw / 2, py + pillH + 16 - (1 - popIn) * 8);
      ctx.scale(popIn, popIn);
      ctx.fillStyle = dCol;
      ctx.beginPath();
      ctx.roundRect(-44, -12, 88, 24, 12);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 13px "${FONT_CATALOG.sansBold.family}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dTxt, 0, 0.5);
      ctx.restore();
    }
  }

  // Dòng miễn trừ trách nhiệm siêu mảnh ở đáy màn hình cuối (chuẩn chính sách tài chính YouTube & Facebook)
  const disclaimerText = typeof project.disclaimer === 'string'
    ? project.disclaimer
    : (shot && project.shots && shot === project.shots[project.shots.length - 1]
        ? 'Nhật ký kiểm chứng hệ thống MT5 cá nhân · Không phải lời khuyên đầu tư tài chính'
        : '');
  if (disclaimerText) {
    ctx.save();
    ctx.globalAlpha *= 0.62;
    ctx.fillStyle = theme?.muted || '#64748B';
    ctx.font = `600 ${plane.isPortrait ? 16 : (plane.isCompactVertical ? 14.5 : 11.5)}px "${FONT_CATALOG.sans.family}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const discY = plane.isPortrait
      ? plane.height - 395
      : (plane.isCompactVertical ? plane.height - 14 : plane.height - 6);
    ctx.fillText(disclaimerText, plane.width / 2, discY, plane.width - 80);
    ctx.restore();
  }

  // Watermark thương hiệu kênh tinh tế (nếu có cấu hình channelBrand)
  if (typeof project.channelBrand === 'string' && project.channelBrand.trim()) {
    ctx.save();
    ctx.globalAlpha *= 0.42;
    ctx.fillStyle = theme?.muted || '#64748B';
    ctx.font = `700 ${plane.isPortrait ? 18 : (plane.isCompactVertical ? 15 : 12.5)}px "${FONT_CATALOG.sansBold.family}"`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const wmY = plane.isPortrait
      ? plane.height - 420
      : (plane.isCompactVertical ? plane.height - 16 : plane.height - 8);
    ctx.fillText(project.channelBrand.trim(), plane.width - 24, wmY);
    ctx.restore();
  }

  ctx.restore();
}

function cleanWordToken(w) {
  return String(w || '')
    .trim()
    .replace(/^\*+/, '')
    .replace(/\*+(?=[,.;:?!…]*$)/, '');
}

const POSITIVE_WORD_RE = /^(?:chốt|lời|lãi|dương|xanh|bật|mạnh|thắng|tăng|thu|\+\d)/i;
const NEGATIVE_WORD_RE = /^(?:cắt|lỗ|âm|quét|ngược|gãy|sụt|trượt|thua|đảo|-\d)/i;
const NUMBER_WORD_RE = /(?:\d|pip|píp|\$|r$|#)/i;

function resolveKineticWordStyle(text, theme) {
  const clean = String(text || '').replace(/[.,!?;:…"']+$/g, '');
  if (POSITIVE_WORD_RE.test(clean)) {
    return { color: '#4ADE80', scale: 1.13 };
  }
  if (NEGATIVE_WORD_RE.test(clean)) {
    return { color: '#FB7185', scale: 1.13 };
  }
  if (NUMBER_WORD_RE.test(clean)) {
    return { color: '#FACC15', scale: 1.10 };
  }
  return { color: theme?.captionActive || '#FACC15', scale: 1.07 };
}

/**
 * Thẻ chuyển chương nhanh (Chapter Bumper) ở 0.85s đầu của mỗi cảnh lệnh để tạo nhịp chuyển cảnh rõ nét
 */
export function drawChapterBumper(ctx, plane, shot, globalTime, theme) {
  if (!shot?.chapterBadge) return;
  const localT = globalTime - shot.start;
  const dur = 0.88;
  if (localT < 0 || localT > dur) return;

  const enterU = clamp(localT / 0.22, 0, 1);
  const exitU = localT > dur - 0.24 ? clamp((dur - localT) / 0.24, 0, 1) : 1;
  const alpha = Math.min(enterU, exitU);
  const slideX = (1 - enterU) * -48 + (1 - exitU) * 32;

  const text = String(shot.chapterBadge);
  const accent = shot.chapterAccent || theme?.sky || '#0284C7';

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `700 ${plane.isPortrait ? 24 : 18}px "${FONT_CATALOG.sansBold.family}"`;
  const tw = ctx.measureText(text).width;
  const pw = tw + 44;
  const ph = plane.isPortrait ? 48 : 36;
  const px = plane.width - pw - 26 + slideX;
  const py = 14;

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, ph / 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
  ctx.restore();
}
/**
 * Chia phụ đề karaoke ưu tiên ngắt đúng mệnh đề (dấu phẩy/chấm/khoảng nghỉ)
 * để KHÔNG cắt đôi từ ghép Tiếng Việt (như "ổn | định,") hay rơi 1 từ mồ côi.
 */
export function buildKaraokeChunks(words, lead, shot, maxWordsPerChunk) {
  const shotStart = shot ? shot.start : 0;
  const shotEnd = shot ? shot.end : Infinity;
  // Lọc đúng các từ thuộc phân cảnh hiện tại (có đệm nhẹ 0.08s)
  const scoped = words.filter(w => {
    const mid = lead + (Number(w.start) + Number(w.end)) * 0.5;
    return mid >= shotStart - 0.08 && mid <= shotEnd + 0.05;
  });
  if (!scoped.length) return [];

  const maxChars = maxWordsPerChunk <= 5 ? 32 : 52;

  // Bước 1: Gom các từ thành từng mệnh đề tự nhiên theo dấu câu & khoảng nghỉ hơi
  const clauses = [];
  let curClause = [];
  for (let i = 0; i < scoped.length; i++) {
    const item = scoped[i];
    const clean = cleanWordToken(item.word);
    if (!clean) continue;
    const prev = curClause.length ? curClause[curClause.length - 1] : null;
    const pauseBefore = prev ? Number(item.start) - Number(prev.end) : 0;

    if (curClause.length > 0 && pauseBefore > 0.34) {
      clauses.push(curClause);
      curClause = [];
    }
    curClause.push({ text: clean, start: Number(item.start), end: Number(item.end) });
    if (/[.,;:?!…]$/.test(clean)) {
      clauses.push(curClause);
      curClause = [];
    }
  }
  if (curClause.length) clauses.push(curClause);

  // Bước 2: Gộp 2 mệnh đề siêu ngắn cạnh nhau (<= 2 từ như "Lệnh #1," + "Bot mua Bitcoin...") nếu vẫn gọn trong 1 dòng
  const mergedClauses = [];
  for (const cl of clauses) {
    const prev = mergedClauses.length ? mergedClauses[mergedClauses.length - 1] : null;
    if (
      prev &&
      prev.length <= 3 &&
      !/[.?!…]$/.test(prev[prev.length - 1].text) &&
      (cl[0].start - prev[prev.length - 1].end) <= 0.36
    ) {
      const combined = [...prev, ...cl];
      const combinedChars = combined.map(x => x.text).join(' ').length;
      if (combined.length <= maxWordsPerChunk + 1 && combinedChars <= maxChars) {
        mergedClauses[mergedClauses.length - 1] = combined;
        continue;
      }
    }
    mergedClauses.push(cl);
  }

  // Bước 3: Chỉ tách mệnh đề khi thật sự vượt quá độ dài hiển thị — chia cân đối, không để rơi 1 từ mồ côi
  const chunks = [];
  for (const cl of mergedClauses) {
    const clChars = cl.map(x => x.text).join(' ').length;
    if (cl.length <= maxWordsPerChunk + 1 && clChars <= maxChars) {
      chunks.push(cl);
      continue;
    }

    const numParts = Math.max(2, Math.ceil(Math.max(cl.length / maxWordsPerChunk, clChars / maxChars)));
    const targetPerPart = Math.ceil(cl.length / numParts);
    let idx = 0;
    while (idx < cl.length) {
      let endIdx = Math.min(cl.length, idx + targetPerPart);
      // Tránh cắt đôi từ ghép Tiếng Việt (vd: "vượt | bão", "thị | trường")
      if (endIdx < cl.length && endIdx - idx > 2 && isVietnameseCompoundPair(cl[endIdx - 1].text, cl[endIdx].text)) {
        endIdx -= 1;
      }
      // Không bao giờ để phần còn lại chỉ có đúng 1 từ mồ côi
      if (cl.length - endIdx === 1) {
        endIdx = (endIdx - idx > 2) ? endIdx - 1 : cl.length;
      }
      chunks.push(cl.slice(idx, endIdx));
      idx = endIdx;
    }
  }

  return chunks;
}

/**
 * Phụ đề động Karaoke (tô sáng + phóng nhẹ đúng từ đang đọc theo word-timestamps từ VieNeu-TTS)
 */
export function drawKaraokeCaptions(ctx, plane, project, shot, globalTime, theme) {
  const mode = project.visualStyle?.captionsOverlay;
  if (!mode || mode === 'none') return;

  const words = Array.isArray(project.captionWords) ? project.captionWords : [];
  if (!words.length) return;

  const lead = Number(project.voice?.lead || 0);
  const tVoice = globalTime - lead;
  if (tVoice < -0.05) return;

  const maxWordsPerChunk = plane.isPortrait ? 5 : (plane.isCompactVertical ? 6 : 8);
  const chunks = buildKaraokeChunks(words, lead, shot, maxWordsPerChunk);
  if (!chunks.length) return;

  // Tìm cụm chứa từ đang nói hoặc vừa kết thúc trong cửa sổ 0.35s
  let activeChunk = chunks.find(
    ch => tVoice >= ch[0].start - 0.04 && tVoice <= ch[ch.length - 1].end + 0.28
  );
  if (!activeChunk) {
    for (let i = chunks.length - 1; i >= 0; i--) {
      if (tVoice > chunks[i][chunks[i].length - 1].end && tVoice - chunks[i][chunks[i].length - 1].end <= 0.45) {
        activeChunk = chunks[i];
        break;
      }
    }
  }
  if (!activeChunk || !activeChunk.length) return;

  const fontSize = plane.isPortrait ? 34 : (plane.isFeed45 ? 30 : (plane.isSquare ? 28 : 22));
  const gap = plane.isPortrait ? 12 : (plane.isCompactVertical ? 10 : 9);
  const padX = plane.isPortrait ? 26 : (plane.isCompactVertical ? 24 : 22);
  const boxH = plane.isPortrait ? 66 : (plane.isFeed45 ? 60 : (plane.isSquare ? 56 : 44));

  ctx.save();
  ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;

  const widths = activeChunk.map(item => ctx.measureText(item.text).width);
  const totalTextW = widths.reduce((a, b) => a + b, 0) + gap * (activeChunk.length - 1);
  const maxBoxW = plane.width - 80;
  const scaleFit = totalTextW + padX * 2 > maxBoxW ? maxBoxW / (totalTextW + padX * 2) : 1;
  const boxW = Math.min(maxBoxW, totalTextW + padX * 2);
  const bx = (plane.width - boxW) / 2;
  // Safe-zone: 16:9 thoáng trên thanh tua YT/FB, 1:1 & 4:5 gọn đáy Feed trên disclaimer, 9:16 nằm trên vùng UI đáy Reels/Shorts
  const by = plane.isPortrait
    ? Math.round(plane.height - boxH - 460)
    : (plane.isFeed45
        ? Math.round(plane.height - boxH - 48)
        : (plane.isSquare
            ? Math.round(plane.height - boxH - 42)
            : (plane.height - boxH - 26)));

  ctx.fillStyle = theme?.captionBg || 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 13);
  ctx.fill();

  ctx.translate(plane.width / 2, by + boxH / 2);
  ctx.scale(scaleFit, scaleFit);

  let curX = -totalTextW / 2;
  ctx.textBaseline = 'middle';

  for (let i = 0; i < activeChunk.length; i++) {
    const item = activeChunk[i];
    const isCurrent = tVoice >= item.start - 0.02 && tVoice <= item.end + 0.04;
    const isPast = tVoice > item.end + 0.04;

    if (mode === 'karaoke' && isCurrent) {
      const kw = resolveKineticWordStyle(item.text, theme);
      ctx.save();
      ctx.translate(curX + widths[i] / 2, 0);
      ctx.scale(kw.scale, kw.scale);
      ctx.fillStyle = kw.color;
      ctx.textAlign = 'center';
      ctx.fillText(item.text, 0, 1);
      ctx.restore();
    } else {
      ctx.fillStyle = (mode === 'minimal' || isPast)
        ? (theme?.captionText || '#F8FAFC')
        : 'rgba(226, 232, 240, 0.56)';
      ctx.textAlign = 'left';
      ctx.fillText(item.text, curX, 1);
    }

    curX += widths[i] + gap;
  }

  ctx.restore();
}
