/**
 * Bộ xử lý và hiển thị Phụ đề thuần Tiếng Việt trên Canvas 2D
 * Hỗ trợ 3 phong cách:
 * 1. karaoke-pop: Nảy từng từ theo giọng đọc, bọc pill nổi bật từ khóa (không cắt dấu mũ Tiếng Việt)
 * 2. paper-label: Nhãn giấy bo góc ấm áp
 * 3. clean-stroke: Chữ viền nét sắc sảo kiểu điện ảnh / bảng trắng
 */

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/**
 * Tự động gom mảng word-timestamps thành các nhịp câu (cues) ngắn gọn, dễ đọc cho Tiếng Việt
 */
export function buildCaptionsFromWords(words, { lead = 0, isPortrait = false, emphasisKeywords = [] } = {}) {
  if (!Array.isArray(words) || !words.length) return [];
  const maxWords = isPortrait ? 6 : 11;
  const maxChars = isPortrait ? 30 : 54;
  const emphSet = new Set(emphasisKeywords.map(w => w.toLowerCase().trim()));

  const cues = [];
  let bucket = [];

  const flush = () => {
    if (!bucket.length) return;
    // Chọn 1 từ nhấn mạnh trong câu (ưu tiên con số, từ trong danh sách, hoặc từ dài có dấu mạnh)
    let hasEmphasis = bucket.some(w => w.emphasis);
    if (!hasEmphasis) {
      const candidate = bucket.find(w => /\d/.test(w.word) || emphSet.has(w.word.replace(/[^\p{L}\d]/gu, '').toLowerCase()));
      if (candidate) candidate.emphasis = true;
    }

    cues.push({
      start: Number((bucket[0].start + lead).toFixed(3)),
      end: Number((bucket.at(-1).end + lead).toFixed(3)),
      text: bucket.map(w => w.word).join(' '),
      words: bucket.map(w => ({
        word: w.word,
        start: Number((w.start + lead).toFixed(3)),
        end: Number((w.end + lead).toFixed(3)),
        ...(w.emphasis ? { emphasis: true } : {})
      }))
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const rawWord = String(words[i].word || '').trim();
    if (!rawWord) continue;
    const isStarred = /^\*.+\*$/.test(rawWord);
    const cleanText = isStarred ? rawWord.slice(1, -1) : rawWord;

    const item = {
      word: cleanText,
      start: Number(words[i].start),
      end: Number(words[i].end),
      emphasis: isStarred
    };

    const currentLen = bucket.map(b => b.word).join(' ').length;
    const pauseBefore = bucket.length ? item.start - bucket.at(-1).end : 0;

    if (
      bucket.length >= maxWords ||
      (bucket.length > 0 && currentLen + 1 + cleanText.length > maxChars) ||
      pauseBefore > 0.32
    ) {
      flush();
    }

    bucket.push(item);

    // Ngắt câu tự nhiên sau dấu chấm, phẩy, chấm hỏi, chấm than
    if (/[,.;:?!…]$/.test(cleanText)) {
      flush();
    }
  }
  flush();
  return cues;
}

/**
 * Chia dòng thông minh trên Canvas không cắt đôi âm tiết Tiếng Việt
 */
export function wrapVietnameseLines(ctx, text, maxWidth) {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const tk of tokens) {
    const next = current ? `${current} ${tk}` : tk;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = tk;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Vẽ lớp phụ đề lên mặt phẳng thiết kế (Design Plane 1280px ngang)
 */
export function drawCaptions(ctx, project, t, fontFamily) {
  const mode = project.theme.captionMode || 'karaoke-pop';
  if (mode === 'none') return;

  const cue = (project.captions || []).find(c => t >= c.start && t <= c.end + 0.06);
  if (!cue) return;

  const plane = project.plane;
  const fontSize = project.captionConfig?.size || (plane.isPortrait ? 48 : 42);
  const maxWidth = plane.isPortrait ? plane.width - 140 : plane.width - 220;
  const bottomMargin = project.captionConfig?.bottomMargin ?? (plane.isPortrait ? 280 : 68);
  const highlightColor = project.captionConfig?.highlightColor || project.theme.accent || '#D7372C';
  const isDarkBg = ['#111317', '#121418', '#18120E'].includes(project.theme.background);

  ctx.save();
  ctx.font = `700 ${fontSize}px "${fontFamily}"`;
  ctx.textBaseline = 'alphabetic';

  if (mode === 'karaoke-pop' && Array.isArray(cue.words) && cue.words.length > 0) {
    // Chia từ vào các dòng vừa khít chiều ngang
    const wordLines = [];
    let currentLine = [];
    let currentW = 0;
    const spaceW = ctx.measureText(' ').width * 1.15;

    for (const w of cue.words) {
      const ww = ctx.measureText(w.word).width + (w.emphasis ? 22 : 0);
      if (currentLine.length > 0 && currentW + spaceW + ww > maxWidth) {
        wordLines.push(currentLine);
        currentLine = [w];
        currentW = ww;
      } else {
        currentW += (currentLine.length ? spaceW : 0) + ww;
        currentLine.push(w);
      }
    }
    if (currentLine.length) wordLines.push(currentLine);

    const lineHeight = fontSize * 1.42; // Biên độ rộng rãi cho dấu mũ + thanh điệu Tiếng Việt
    const totalBlockH = wordLines.length * lineHeight;
    const startBaselineY = plane.height - bottomMargin - totalBlockH + fontSize;

    // Nền mờ rất nhẹ phía sau cụm phụ đề giúp đọc rõ trên mọi chi tiết nền
    let maxLineW = 0;
    const measuredLines = wordLines.map(line => {
      const widths = line.map(w => ctx.measureText(w.word).width + (w.emphasis ? 18 : 0));
      const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, line.length - 1) * spaceW;
      maxLineW = Math.max(maxLineW, totalW);
      return { line, widths, totalW };
    });

    const backdropPadX = 28;
    const backdropPadY = 18;
    const boxTop = startBaselineY - fontSize * 1.05 - backdropPadY;
    const boxH = totalBlockH + backdropPadY * 1.6;
    ctx.fillStyle = isDarkBg ? 'rgba(15, 17, 22, 0.78)' : 'rgba(255, 253, 248, 0.86)';
    ctx.beginPath();
    ctx.roundRect((plane.width - maxLineW) / 2 - backdropPadX, boxTop, maxLineW + backdropPadX * 2, boxH, 18);
    ctx.fill();

    // Chọn duy nhất 1 từ đang được phát âm tại thời điểm t để hộp highlight không chồng mép
    let activeSpokenWord = null;
    for (const w of cue.words) {
      if (t >= w.start - 0.015 && t <= w.end + 0.04) {
        activeSpokenWord = w;
      }
    }

    measuredLines.forEach(({ line, widths, totalW }, lineIdx) => {
      let cursorX = (plane.width - totalW) / 2;
      const baselineY = startBaselineY + lineIdx * lineHeight;

      line.forEach((w, i) => {
        const ww = widths[i];
        const isSpokenNow = w === activeSpokenWord;
        const isPast = t >= w.start - 0.015;
        const dt = Math.max(0, t - w.start);

        // Hiệu ứng nảy nhẹ (overshoot pop) khi từ bắt đầu được đọc
        let popScale = 1;
        if (isSpokenNow || (w.emphasis && isPast && dt < 0.28)) {
          const u = clamp(dt / 0.18);
          popScale = 1 + Math.sin(u * Math.PI) * 0.11;
        }

        const centerX = cursorX + ww / 2;
        const centerY = baselineY - fontSize * 0.35;

        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.scale(popScale, popScale);
        ctx.translate(-centerX, -centerY);

        const highlightPill = isSpokenNow || (w.emphasis && isPast);
        if (highlightPill) {
          // Chừa đỉnh hộp cao (fontSize * 1.08) để bao trọn dấu Ấ, Ể, Ữ Tiếng Việt
          const pillPadX = 10;
          const pillTop = baselineY - fontSize * 1.06;
          const pillH = fontSize * 1.34;
          ctx.fillStyle = w.emphasis ? highlightColor : (isDarkBg ? '#2563EB' : '#1E1C1A');
          ctx.beginPath();
          ctx.roundRect(cursorX - pillPadX / 2, pillTop, ww + pillPadX, pillH, 10);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
        } else if (isPast) {
          ctx.fillStyle = isDarkBg ? '#F8FAFC' : '#1E1C1A';
        } else {
          ctx.fillStyle = isDarkBg ? 'rgba(248, 250, 252, 0.46)' : 'rgba(30, 28, 26, 0.42)';
        }

        ctx.textAlign = 'center';
        ctx.fillText(w.word, cursorX + ww / 2, baselineY);
        ctx.restore();

        cursorX += ww + spaceW;
      });
    });

    ctx.restore();
    return;
  }

  // Chế độ paper-label hoặc clean-stroke
  const lines = wrapVietnameseLines(ctx, cue.text, maxWidth);
  const lineHeight = fontSize * 1.38;
  const totalBlockH = lines.length * lineHeight;
  const startBaselineY = plane.height - bottomMargin - totalBlockH + fontSize;

  if (mode === 'paper-label') {
    const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
    const padX = 32;
    const top = startBaselineY - fontSize * 1.08;
    const h = totalBlockH + 22;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.12)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = 'rgba(30, 28, 26, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect((plane.width - widest) / 2 - padX, top, widest + padX * 2, h, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();

    ctx.fillStyle = '#1E1C1A';
    ctx.textAlign = 'center';
    lines.forEach((line, i) => {
      ctx.fillText(line, plane.width / 2, startBaselineY + i * lineHeight);
    });
  } else {
    // clean-stroke
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = isDarkBg ? 7 : 8;
    ctx.strokeStyle = isDarkBg ? '#0F1115' : '#FDFDFC';
    ctx.fillStyle = isDarkBg ? '#F8FAFC' : '#1E1C1A';
    lines.forEach((line, i) => {
      const y = startBaselineY + i * lineHeight;
      ctx.strokeText(line, plane.width / 2, y);
      ctx.fillText(line, plane.width / 2, y);
    });
  }

  ctx.restore();
}

/**
 * Xuất chuỗi phụ đề chuẩn SRT & WebVTT (UTF-8 Tiếng Việt)
 */
function formatStamp(sec, isVtt = false) {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const hh = String(Math.floor(msTotal / 3600000)).padStart(2, '0');
  const mm = String(Math.floor((msTotal % 3600000) / 60000)).padStart(2, '0');
  const ss = String(Math.floor((msTotal % 60000) / 1000)).padStart(2, '0');
  const ms = String(msTotal % 1000).padStart(3, '0');
  return `${hh}:${mm}:${ss}${isVtt ? '.' : ','}${ms}`;
}

export function exportSrt(captions) {
  return (captions || [])
    .map((c, idx) => `${idx + 1}\n${formatStamp(c.start, false)} --> ${formatStamp(c.end, false)}\n${c.text}\n`)
    .join('\n');
}

export function exportVtt(captions) {
  const body = (captions || [])
    .map(c => `${formatStamp(c.start, true)} --> ${formatStamp(c.end, true)}\n${c.text}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}
