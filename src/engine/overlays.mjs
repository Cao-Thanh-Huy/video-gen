import { FONT_CATALOG } from '../core/config.mjs';
import { clamp } from './motion-fx.mjs';

/**
 * Lớp phủ HUD tinh tế (thanh tiến độ trên cùng + huy hiệu hành trình góc trên trái)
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

  // Pill tiến độ nhỏ gọn góc trên trái
  const label = typeof hudCfg === 'string'
    ? hudCfg
    : (project.hudLabel || project.title || 'MT5 STUDIO');
  if (label) {
    const px = 24;
    const py = 14;
    const fontSize = plane.isPortrait ? 18 : 13;
    ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;
    const tw = Math.min(plane.width * 0.42, ctx.measureText(label).width);
    const pillW = tw + 42;
    const pillH = plane.isPortrait ? 38 : 28;

    ctx.fillStyle = theme?.isDark ? 'rgba(15, 23, 42, 0.84)' : 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = theme?.isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(30, 28, 26, 0.14)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();

    // Chấm live nhấp nháy nhẹ
    const pulse = 0.55 + 0.45 * Math.sin(globalTime * 4.8);
    ctx.save();
    ctx.globalAlpha *= pulse;
    ctx.fillStyle = theme?.green || '#22C55E';
    ctx.beginPath();
    ctx.arc(px + 15, py + pillH / 2, plane.isPortrait ? 5.5 : 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = theme?.ink || '#1E1C1A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + 28, py + pillH / 2 + 0.5, tw + 4);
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
function buildKaraokeChunks(words, lead, shot, maxWordsPerChunk) {
  const shotStart = shot ? shot.start : 0;
  const shotEnd = shot ? shot.end : Infinity;
  // Lọc đúng các từ thuộc phân cảnh hiện tại (có đệm nhẹ 0.08s)
  const scoped = words.filter(w => {
    const mid = lead + (Number(w.start) + Number(w.end)) * 0.5;
    return mid >= shotStart - 0.08 && mid <= shotEnd + 0.05;
  });
  if (!scoped.length) return [];

  const chunks = [];
  let cur = [];
  for (let i = 0; i < scoped.length; i++) {
    const item = scoped[i];
    const clean = cleanWordToken(item.word);
    const prev = cur.length ? cur[cur.length - 1] : null;
    const pauseBefore = prev ? Number(item.start) - Number(prev.end) : 0;
    const curChars = cur.map(x => x.text).join(' ').length;

    if (cur.length > 0 && (cur.length >= maxWordsPerChunk || curChars + 1 + clean.length > 48 || pauseBefore > 0.42)) {
      chunks.push(cur);
      cur = [];
    }

    cur.push({ text: clean, start: Number(item.start), end: Number(item.end) });

    if (/[.?!…]$/.test(clean) || (cur.length >= 4 && /[,;:]$/.test(clean))) {
      chunks.push(cur);
      cur = [];
    }
  }
  if (cur.length) chunks.push(cur);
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

  const maxWordsPerChunk = plane.isPortrait ? 5 : 8;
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

  const fontSize = plane.isPortrait ? 34 : 22;
  const gap = plane.isPortrait ? 12 : 9;
  const padX = plane.isPortrait ? 26 : 22;
  const boxH = plane.isPortrait ? 66 : 44;

  ctx.save();
  ctx.font = `700 ${fontSize}px "${FONT_CATALOG.sansBold.family}"`;

  const widths = activeChunk.map(item => ctx.measureText(item.text).width);
  const totalTextW = widths.reduce((a, b) => a + b, 0) + gap * (activeChunk.length - 1);
  const maxBoxW = plane.width - 80;
  const scaleFit = totalTextW + padX * 2 > maxBoxW ? maxBoxW / (totalTextW + padX * 2) : 1;
  const boxW = Math.min(maxBoxW, totalTextW + padX * 2);
  const bx = (plane.width - boxW) / 2;
  const by = plane.height - boxH - (plane.isPortrait ? 54 : 16);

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
