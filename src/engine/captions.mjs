/**
 * Bộ xử lý và xuất Phụ đề rời thuần Tiếng Việt (.SRT / .VTT)
 */

/**
 * Tự động gom mảng word-timestamps thành các nhịp câu (cues) ngắn gọn, dễ đọc cho Tiếng Việt
 */
export function buildCaptionsFromWords(words, { lead = 0, isPortrait = false } = {}) {
  if (!Array.isArray(words) || !words.length) return [];
  const maxWords = isPortrait ? 6 : 11;
  const maxChars = isPortrait ? 30 : 54;

  const cues = [];
  let bucket = [];

  const flush = () => {
    if (!bucket.length) return;
    const text = bucket.map(w => w.word).join(' ');
    const start = Number((bucket[0].start + lead).toFixed(3));
    const end = Number((bucket.at(-1).end + lead).toFixed(3));
    if (
      bucket.length === 1 &&
      text.length <= 10 &&
      cues.length > 0 &&
      !/[.?!…]$/.test(cues[cues.length - 1].text) &&
      start - cues[cues.length - 1].end <= 0.35 &&
      cues[cues.length - 1].text.length + 1 + text.length <= maxChars + 10
    ) {
      cues[cues.length - 1].end = end;
      cues[cues.length - 1].text = `${cues[cues.length - 1].text} ${text}`;
    } else {
      cues.push({ start, end, text });
    }
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const rawWord = String(words[i].word || '').trim();
    if (!rawWord) continue;
    const cleanText = /^\*.+\*[,.;:?!…]?$/.test(rawWord)
      ? rawWord.replace(/^\*|\*(?=[,.;:?!…]*$)/g, '')
      : rawWord;

    const item = {
      word: cleanText,
      start: Number(words[i].start),
      end: Number(words[i].end)
    };

    const currentLen = bucket.map(b => b.word).join(' ').length;
    const pauseBefore = bucket.length ? item.start - bucket.at(-1).end : 0;
    const isShortTrailingPunct =
      bucket.length > 0 &&
      /[,.;:?!…]$/.test(cleanText) &&
      cleanText.length <= 8 &&
      pauseBefore <= 0.32 &&
      currentLen + 1 + cleanText.length <= maxChars + 8 &&
      bucket.length <= maxWords;

    if (
      !isShortTrailingPunct &&
      (
        bucket.length >= maxWords ||
        (bucket.length > 0 && currentLen + 1 + cleanText.length > maxChars) ||
        pauseBefore > 0.32
      )
    ) {
      flush();
    }

    bucket.push(item);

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
