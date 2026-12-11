/**
 * Bộ xử lý và xuất Phụ đề rời thuần Tiếng Việt (.SRT / .VTT)
 */

const VI_COMPOUND_PAIRS = new Set([
  'thị trường', 'vượt bão', 'mở màn', 'hành trình', 'tài khoản', 'cắt lỗ', 'chốt lời',
  'bão tin', 'tín hiệu', 'lãi suất', 'ngân hàng', 'tâm lý', 'kỷ luật', 'biến động',
  'chặng đường', 'cổ phiếu', 'đầu tiên', 'rung lắc', 'hưng phấn', 'rủi ro', 'kiểm chứng',
  'bảo vệ', 'thực tế', 'hệ thống', 'phân bổ', 'ổn định', 'quay đầu', 'trở lại',
  'bất ngờ', 'chủ động', 'dữ dội', 'tự động', 'liên tiếp', 'theo dõi', 'thời điểm',
  'đảo chiều', 'sụt giảm', 'ngược dòng', 'cấu trúc', 'hiệu suất', 'cộng dồn',
  'copy trade', 'cú sốc', 'xả ngược', 'căng thẳng', 'bỏ cuộc', 'lội ngược',
  'gỡ sạch', 'giằng co', 'thử thách', 'thần kinh', 'xu hướng', 'số dư',
  'trung bình', 'tỷ lệ', 'khối lượng', 'hoảng loạn', 'mô tả', 'bình luận',
  'như thác', 'hôm nay', 'kém phần', 'sau khi', 'kết thúc', 'sản phẩm',
  'quỹ hưu', 'hưu trí', 'tăng tiếp', 'lệnh thua', 'vị thế', 'sáng nay', 'hồi phục',
  'lạm phát', 'thiệt hại', 'tiếp cận', 'thẳng tay', 'phá hủy', 'kế hoạch'
]);

const VI_HANGING_END_WORDS = new Set([
  'giữa', 'về', 'bị', 'sau', 'của', 'và', 'nhưng', 'rồi', 'với', 'trong',
  'khi', 'để', 'vì', 'cho', 'từ', 'tại', 'theo', 'cú', 'phần', 'copy',
  'đã', 'đang', 'vẫn', 'lại', 'dính', 'qua', 'trên', 'dưới', 'như', 'ngay',
  'sát', 'suốt', 'ở'
]);

function cleanViWord(w) {
  return String(w || '').toLowerCase().replace(/^[.,;:?!…"'(*]+|[.,;:?!…"'*)]+$/g, '');
}

export function isVietnameseCompoundPair(prevWord, nextWord) {
  const a = cleanViWord(prevWord);
  const b = cleanViWord(nextWord);
  if (!a || !b) return false;
  return VI_COMPOUND_PAIRS.has(`${a} ${b}`);
}

function isHangingEndWord(word) {
  const a = cleanViWord(word);
  return Boolean(a && VI_HANGING_END_WORDS.has(a));
}

/**
 * Tự động gom mảng word-timestamps thành các nhịp câu (cues) ngắn gọn, dễ đọc cho Tiếng Việt
 */
export function buildCaptionsFromWords(words, { lead = 0, isPortrait = false, ratioKind = null } = {}) {
  if (!Array.isArray(words) || !words.length) return [];
  const isCompactFeed = ratioKind === '1:1' || ratioKind === '4:5';
  const maxWords = isPortrait ? 6 : (isCompactFeed ? 8 : 11);
  const maxChars = isPortrait ? 30 : (isCompactFeed ? 42 : 54);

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
      // Nếu ngắt ở giữa từ ghép Tiếng Việt (vd: "thị | trường") hoặc từ nối lửng ("giữa", "về", "bị", "cú", "Copy"), kéo âm tiết cuối sang dòng sau
      if (
        pauseBefore <= 0.32 &&
        bucket.length >= 3 &&
        (isVietnameseCompoundPair(bucket.at(-1).word, cleanText) || isHangingEndWord(bucket.at(-1).word))
      ) {
        const carried = bucket.pop();
        flush();
        bucket.push(carried);
      } else {
        flush();
      }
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
