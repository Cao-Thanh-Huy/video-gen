import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { ASSETS_DIR, FONT_CATALOG, resolveFontFile } from '../core/config.mjs';
import { applyEasing, clamp, lerp } from './motion-fx.mjs';
import { createMidnightStoryPainter } from './midnight-story.mjs';

const LOGICAL_W = 1080;
const LOGICAL_H = 1350;

let mcFontsLoaded = false;
function ensureMidnightFonts() {
  if (mcFontsLoaded) return;
  const winFonts = 'C:/Windows/Fonts';
  const map = {
    MC_SerifReg: 'NotoSerif-Regular.ttf',
    MC_SerifBold: 'NotoSerif-Bold.ttf',
    MC_SerifItalic: 'NotoSerif-Italic.ttf',
    MC_SerifBoldItalic: 'NotoSerif-BoldItalic.ttf',
    MC_MontReg: 'Montserrat-Regular.ttf',
    MC_MontMed: 'Montserrat-Medium.ttf',
    MC_MontSemi: 'Montserrat-SemiBold.ttf',
    MC_MontBold: 'Montserrat-Bold.ttf',
    MC_MonoReg: 'consola.ttf',
    MC_MonoBold: 'consolab.ttf'
  };
  for (const [alias, file] of Object.entries(map)) {
    const full = path.join(winFonts, file);
    if (fs.existsSync(full)) {
      try {
        GlobalFonts.registerFromPath(full, alias);
      } catch { /* ignore */ }
    }
  }
  for (const role of Object.keys(FONT_CATALOG)) {
    const res = resolveFontFile(role);
    if (res?.path && fs.existsSync(res.path)) {
      try {
        GlobalFonts.registerFromPath(res.path, res.family);
      } catch { /* ignore */ }
    }
  }
  mcFontsLoaded = true;
}

const F = {
  serifReg: 'MC_SerifReg',
  serifBold: 'MC_SerifBold',
  serifItalic: 'MC_SerifItalic',
  serifBoldItalic: 'MC_SerifBoldItalic',
  sansReg: 'MC_MontReg',
  sansMed: 'MC_MontMed',
  sansSemi: 'MC_MontSemi',
  sansBold: 'MC_MontBold',
  monoReg: 'MC_MonoReg',
  monoBold: 'MC_MonoBold'
};

function drawTracked(ctx, text, x, y, tracking = 2, align = 'left') {
  const chars = Array.from(String(text || ''));
  if (!chars.length) return 0;
  const widths = chars.map(ch => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
  let curX = x;
  if (align === 'center') curX = x - totalW / 2;
  else if (align === 'right') curX = x - totalW;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], curX, y);
    curX += widths[i] + tracking;
  }
  ctx.textAlign = prev;
  return totalW;
}

function formatUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function wrapTextLines(ctx, text, maxW, maxLines = 2) {
  const str = String(text || '').trim();
  if (!str) return [];
  if (ctx.measureText(str).width <= maxW) return [str];
  // Ưu tiên ngắt cân đối tại dấu gạch ngang " — " nếu cả 2 vế đều vừa khung
  if (maxLines === 2 && str.includes(' — ')) {
    const [a, b] = str.split(' — ');
    const l1 = `${a} —`;
    const l2 = b;
    if (ctx.measureText(l1).width <= maxW && ctx.measureText(l2).width <= maxW) {
      return [l1, l2];
    }
  }
  const words = str.split(/\s+/).filter(Boolean);
  if (maxLines === 2 && words.length >= 4) {
    // Chia đôi cân đối chiều rộng 2 dòng sao cho không bị rơi lẻ 1-2 từ
    let bestSplit = Math.ceil(words.length / 2);
    let bestDiff = Infinity;
    for (let s = 2; s <= words.length - 2; s++) {
      const a = words.slice(0, s).join(' ');
      const b = words.slice(s).join(' ');
      const wa = ctx.measureText(a).width;
      const wb = ctx.measureText(b).width;
      if (wa <= maxW && wb <= maxW) {
        const diff = Math.abs(wa - wb);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSplit = s;
        }
      }
    }
    return [words.slice(0, bestSplit).join(' '), words.slice(bestSplit).join(' ')];
  }
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function formatPrice(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(Math.max(0, Math.min(5, Number.isInteger(digits) ? digits : 2)));
}

function formatHoldClock(trade, progress) {
  const holdMin = Number(trade?.holdMinutes || 0);
  const tf = String(trade?.waveTimeframe || '').toUpperCase();
  const entryMsc = Number(trade?.entryTimeMsc || 0);
  const exitMsc = Number(trade?.exitTimeMsc || 0);
  const totalSec = entryMsc > 0 && exitMsc > entryMsc
    ? Math.max(1, Math.round((exitMsc - entryMsc) / 1000))
    : Math.max(1, Math.round(holdMin * 60));

  const elapsedSec = Math.round(clamp(progress, 0, 1) * totalSec);
  if (totalSec < 120 || tf === 'S5') {
    const m = Math.floor(elapsedSec / 60);
    const s = elapsedSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  if (totalSec < 3600) {
    const m = Math.floor(elapsedSec / 60);
    const s = elapsedSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const totalMin = Math.round(elapsedSec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
}

function formatHoldHuman(trade) {
  const entryMsc = Number(trade?.entryTimeMsc || 0);
  const exitMsc = Number(trade?.exitTimeMsc || 0);
  const totalSec = entryMsc > 0 && exitMsc > entryMsc
    ? Math.max(1, Math.round((exitMsc - entryMsc) / 1000))
    : Math.max(1, Math.round(Number(trade?.holdMinutes || 0) * 60));
  if (totalSec < 90) return `GIỮ ĐÚNG ${totalSec} GIÂY`;
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return s > 0 ? `GIỮ ${m} PHÚT ${s} GIÂY` : `GIỮ ${m} PHÚT`;
  }
  const totalMin = Math.round(totalSec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `GIỮ ${h} GIỜ ${String(m).padStart(2, '0')} PHÚT`;
}

function buildTimeTicks(trade, candleCount) {
  if (candleCount <= 1) return [{ idx: 0, label: '0s' }];
  const tf = String(trade?.waveTimeframe || 'M1').toUpperCase();
  const entryMsc = Number(trade?.entryTimeMsc || 0);
  const exitMsc = Number(trade?.exitTimeMsc || 0);
  const totalSec = entryMsc > 0 && exitMsc > entryMsc
    ? Math.max(1, Math.round((exitMsc - entryMsc) / 1000))
    : Math.max(1, Math.round(Number(trade?.holdMinutes || 1) * 60));

  if (tf === 'S5' && candleCount === 9) {
    return [
      { idx: 0, label: '0s' },
      { idx: 2, label: '10s' },
      { idx: 4, label: '20s' },
      { idx: 6, label: '30s' },
      { idx: 8, label: '40s' }
    ];
  }
  if (tf === 'M1' && candleCount <= 6) {
    return Array.from({ length: candleCount }, (_, idx) => ({ idx, label: `${idx}m` }));
  }
  const tickCount = Math.min(5, candleCount);
  const res = [];
  for (let k = 0; k < tickCount; k++) {
    const idx = Math.round((k / (tickCount - 1)) * (candleCount - 1));
    const secAt = Math.round((idx / Math.max(1, candleCount - 1)) * totalSec);
    let label;
    if (totalSec < 120) label = `${secAt}s`;
    else if (totalSec < 3600) label = `${Math.round(secAt / 60)}m`;
    else if (totalSec < 14400) {
      const mins = Math.round(secAt / 60);
      const hh = Math.floor(mins / 60);
      const mm = mins % 60;
      label = mm === 0 ? `${hh}h` : `${hh}h${String(mm).padStart(2, '0')}`;
    } else label = `${Math.round(secAt / 3600)}h`;
    res.push({ idx, label });
  }
  return res;
}

function splitEditorialHeadline(heading, explicitParts) {
  if (Array.isArray(explicitParts) && explicitParts.length >= 2) {
    return [String(explicitParts[0]), String(explicitParts[1])];
  }
  let clean = String(heading || '').trim();
  // Loại bỏ tiền tố "LỆNH #001 · " nếu đã có trên eyebrow
  clean = clean.replace(/^LỆNH\s*#\d+\s*[·\-–—|:]\s*/i, '').trim();
  // Nếu chữ toàn IN HOA, chuyển về Sentence case tự nhiên cho Serif sang trọng
  const letters = clean.replace(/[^A-Za-zÀ-ỹ]/g, '');
  const upperLetters = clean.replace(/[^A-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠ-Ỹ]/g, '');
  if (letters.length > 4 && upperLetters.length / letters.length > 0.78) {
    const lower = clean.toLowerCase();
    clean = lower.charAt(0).toUpperCase() + lower.slice(1)
      .replace(/\b(mt5|ethusd|btcusd|usdjpy|xauusd|nvidia|nvda|boj|ceo|sl|tp)\b/gi, m => m.toUpperCase());
  }
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    return [`${words[0] || ''} `, `${words.slice(1).join(' ')}.`];
  }
  const goldCount = words.length >= 5 ? 2 : Math.max(1, Math.floor(words.length / 2));
  const left = `${words.slice(0, words.length - goldCount).join(' ')} `;
  let right = words.slice(words.length - goldCount).join(' ');
  if (!/[.?!…]$/.test(right)) right += '.';
  return [left, right];
}

function drawSplitSerifHeadline(ctx, x, y, maxW, leftPart, rightPart) {
  let size = 76;
  while (size >= 48) {
    ctx.font = `${size}px "${F.serifBold}"`;
    const w1 = ctx.measureText(leftPart).width;
    ctx.font = `${size}px "${F.serifBoldItalic}"`;
    const w2 = ctx.measureText(rightPart).width;
    if (w1 + w2 <= maxW) break;
    size -= 4;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `${size}px "${F.serifBold}"`;
  const w1 = ctx.measureText(leftPart).width;
  ctx.fillStyle = '#F3F5F8';
  ctx.fillText(leftPart, x, y);

  ctx.font = `${size}px "${F.serifBoldItalic}"`;
  ctx.fillStyle = '#E8C167';
  ctx.fillText(rightPart, x + w1, y);
  return size;
}

const HANGING_VN_END_WORDS = new Set([
  'giữa', 'và', 'hay', 'hoặc', 'tắt', 'liệu', 'có', 'tới', 'của', 'với', 'trong',
  'khi', 'để', 'vì', 'cho', 'từ', 'tại', 'theo', 'bằng', 'nhưng', 'rồi',
  'không', 'đã', 'đang', 'sẽ', 'vẫn', 'mới', 'rất', 'quá', 'còn', 'ngay',
  'khớp', 'kích', 'mình', 'lo', 'ngân', 'tăng', 'giảm', 'nhịp', 'vùng',
  'cấu', 'động', 'xung', 'chủ', 'phá', 'quay', 'giữ', 'hơn', 'ở', 'sau',
  'kỷ', 'dám', 'tiếp', 'lệnh', 'mức', 'tổng', 'bên', 'đón', 'cực', 'khóa', 'trần',
  'tối', 'cách', 'chia', 'sụt', 'gần', 'hiện', 'xu', 'copy',
  'lội', 'kịp', 'đánh', 'như', 'gỡ', 'cú', 'việc', 'sự', 'bộ'
]);

function normalizeTok(s) {
  return String(s || '').trim().replace(/^\*+|\*+$/g, '');
}

function classifySemanticWordColor(word, starred = false) {
  const clean = String(word || '').trim();
  const low = clean.toLowerCase().replace(/[.,!?;:"'()…–—]/g, '');
  if (!low) return '#E8C167';
  if (/^\+\d|^\+\$/.test(clean)) return '#27D17F';
  if (/^-\d|^-\$/.test(clean)) return '#FF4D62';
  if (['chốt', 'lời', 'xanh', 'thắng', 'lãi', 'bứt', 'phá', 'bật', 'dương', 'tăng', 'vượt'].includes(low)) {
    return '#27D17F';
  }
  if (['cắt', 'lỗ', 'thua', 'đỏ', 'rũ', 'quét', 'âm', 'giật', 'cháy', 'tụt', 'sập'].includes(low)) {
    return '#FF4D62';
  }
  return starred ? '#E8C167' : '#E8C167';
}

function splitChunkForKineticBurst(wordsArr) {
  if (!Array.isArray(wordsArr) || wordsArr.length <= 5) return wordsArr?.length ? [wordsArr] : [];
  const out = [];
  let rem = [...wordsArr];
  while (rem.length > 5) {
    let splitAt = Math.min(5, Math.ceil(rem.length / Math.ceil(rem.length / 5)));
    // Ưu tiên ngắt ngay sau dấu phẩy / chấm phẩy nếu nằm ở vị trí 2..5
    for (let k = 2; k <= Math.min(5, rem.length - 2); k++) {
      if (/[,;:–—]$/.test(rem[k - 1].word)) {
        splitAt = k;
        break;
      }
    }
    // Tránh treo từ nối/giới từ hoặc số trần trước đơn vị ở cuối nhịp
    while (splitAt > 2) {
      const endTok = rem[splitAt - 1].word.toLowerCase().replace(/[.,!?;:…]/g, '');
      if (HANGING_VN_END_WORDS.has(endTok) || /^\d+$/.test(endTok)) {
        splitAt--;
      } else {
        break;
      }
    }
    out.push(rem.slice(0, splitAt));
    rem = rem.slice(splitAt);
  }
  if (rem.length) out.push(rem);
  return out;
}

function buildKaraokeChunks(project) {
  const lead = Number(project.voice?.lead || 0);
  const rawWords = Array.isArray(project.captionWords) ? project.captionWords : [];
  const rawCaps = Array.isArray(project.captions) ? project.captions : [];

  const allWords = rawWords
    .map(w => {
      const rawStr = String(w.word || '').trim();
      const starred = /^\*|\*[,.;:?!…]?$/.test(rawStr);
      return {
        word: normalizeTok(rawStr),
        starred,
        start: Number(w.start || 0) + lead,
        end: Number(w.end || 0) + lead
      };
    })
    .filter(w => w.word && !/^[—–\-]+$/.test(w.word));

  let chunks = [];
  if (rawCaps.length > 0 && allWords.length > 0) {
    // Khớp 1-1 theo đúng biên mệnh đề tiếng Việt đã tách chuẩn trong project.captions
    let cursor = 0;
    for (const cap of rawCaps) {
      const capTokens = String(cap.text || '').trim().split(/\s+/).map(normalizeTok).filter(t => t && !/^[—–\-]+$/.test(t));
      if (!capTokens.length) continue;
      const lineWords = [];
      for (let i = 0; i < capTokens.length && cursor < allWords.length; i++) {
        lineWords.push({ ...allWords[cursor], word: capTokens[i] });
        cursor++;
      }
      if (lineWords.length) chunks.push(lineWords);
    }
    if (cursor < allWords.length) {
      chunks.push(allWords.slice(cursor));
    }
  } else if (allWords.length > 0) {
    let cur = [];
    for (let i = 0; i < allWords.length; i++) {
      const w = allWords[i];
      cur.push(w);
      const next = allWords[i + 1];
      const hasLongGap = next && (next.start - w.end > 0.30);
      if (cur.length >= 5 || /[,!?.]$/.test(w.word) || hasLongGap) {
        chunks.push(cur);
        cur = [];
      }
    }
    if (cur.length) chunks.push(cur);
  } else {
    chunks = rawCaps.map(c => {
      const tokens = String(c.text || '').trim().split(/\s+/).map(normalizeTok).filter(t => t && !/^[—–\-]+$/.test(t));
      const dur = Math.max(0.1, (c.end || 0) - (c.start || 0));
      return tokens.map((tok, i) => ({
        word: tok,
        starred: false,
        start: c.start + (i / Math.max(1, tokens.length)) * dur,
        end: c.start + ((i + 1) / Math.max(1, tokens.length)) * dur
      }));
    }).filter(ch => ch.length > 0);
  }

  // Tách nhịp dài (>5 từ) thành cụm 3-5 từ to rõ dễ đọc trên màn hình điện thoại
  chunks = chunks.flatMap(ch => splitChunkForKineticBurst(ch));

  // Cân chỉnh giới từ / liên từ bị treo lửng ở cuối dòng
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < chunks.length - 1; i++) {
      const a = chunks[i];
      const b = chunks[i + 1];
      if (!a.length || !b.length || a.length <= 2) continue;
      const lastW = a[a.length - 1];
      const firstNext = b[0];
      if (/[,!?.…]$/.test(lastW.word)) continue;
      if (firstNext.start - lastW.end > 0.32) continue;

      const lw = lastW.word.toLowerCase();
      const prevLw = a.length >= 2 ? a[a.length - 2].word.toLowerCase() : '';
      const pair = `${prevLw} ${lw}`;

      if (a.length >= 5 && prevLw === 'theo' && lw === 'dõi' && a[a.length - 3].word.toLowerCase() === 'và') {
        const moved = a.splice(a.length - 3, 3);
        b.unshift(...moved);
        continue;
      }
      if (['liệu có', 'hay tắt', 'và theo', 'theo dõi', 'kích hoạt'].includes(pair) && a.length >= 4 && b.length <= 5) {
        const moved = a.splice(a.length - 2, 2);
        b.unshift(...moved);
        continue;
      }
      if ((HANGING_VN_END_WORDS.has(lw) || /^\d+$/.test(lw)) && b.length <= 6) {
        b.unshift(a.pop());
      }
    }
  }

  return chunks.filter(ch => ch.length > 0);
}

function evalTradeState(trade, progress) {
  const p = clamp(progress, 0, 1);
  const candles = Array.isArray(trade?.wave) ? trade.wave : [];
  const n = candles.length;
  const entry = Number(trade?.entryPrice || 0);
  const exit = Number(trade?.exitPrice || entry);
  const net = Number(trade?.netProfit || 0);
  const rMult = Number(trade?.rMultiple || 0);
  const side = String(trade?.side || 'BUY').toUpperCase();
  const isWin = net >= 0;

  if (!n) {
    return { p, doneCount: 0, partialFrac: p, curPrice: lerp(entry, exit, p), liveUsd: net * p, liveR: rMult * p, hit: p >= 0.96 };
  }

  const fIdx = p * n;
  const doneCount = Math.min(n, Math.floor(fIdx));
  const partialFrac = fIdx - doneCount;

  let curPrice = entry;
  if (doneCount >= n) {
    curPrice = exit;
  } else if (doneCount === 0 && partialFrac <= 0.01) {
    curPrice = entry;
  } else {
    const active = candles[Math.min(n - 1, doneCount)];
    if (doneCount === n - 1 && partialFrac > 0.58) {
      const k = clamp((partialFrac - 0.58) / 0.42, 0, 1);
      curPrice = lerp(active.c, exit, applyEasing(k, 'out'));
    } else {
      curPrice = lerp(active.o, active.c, clamp(partialFrac, 0, 1));
    }
  }

  const refEntry = Number(trade?.avgEntryPrice || entry || 0);
  const totalMove = exit - refEntry;
  let ratio;
  if (Math.abs(totalMove) > 1e-6) {
    ratio = clamp((curPrice - refEntry) / totalMove, -0.35, 1.05);
  } else {
    ratio = p;
  }

  let liveUsd = p >= 0.96 ? net : net * ratio;
  let liveR = p >= 0.96 ? rMult : rMult * ratio;
  // Khi lệnh bật xanh lúc đầu rồi quay đầu âm (hoặc cụm 13 chân bán chạy xuống rồi giật chữ V), phản ánh lãi/lỗ nổi thực tế!
  if (p < 0.96 && !isWin && Math.abs(totalMove) > 1e-6) {
    const signedDir = side === 'SELL' ? (refEntry - curPrice) : (curPrice - refEntry);
    const moveScale = Math.abs(net) / Math.abs(totalMove);
    const rScale = Math.abs(rMult) / Math.abs(totalMove);
    liveUsd = signedDir * moveScale;
    liveR = signedDir * rScale;
  }

  return { p, doneCount, partialFrac, curPrice, liveUsd, liveR, hit: p >= 0.96 };
}

function getShotTradeProgress(shot, localTime, globalTime, accountTimeline) {
  const liveLayer = (shot.layers || []).find(l => l.type === 'live_candlestick' && l.trade);
  const trade = liveLayer?.trade || shot.midnightMeta?.tradeData || null;
  if (!trade) return { trade: null, progress: 1, hitLocal: 2.5, balanceBefore: 1000 };

  let startLocal = liveLayer ? Number(liveLayer.from ?? 0.3) : 0.3;
  let hitLocal;
  let balanceBefore = 1000.02;

  if (shot.isColdOpen) {
    // Khớp chính xác tuyệt đối với thời điểm đánh SFX boom + stamp của Cold Open (2.54s)
    startLocal = liveLayer ? Number(liveLayer.from ?? 0) : 0;
    const drawDur = Number(liveLayer?.drawDuration ?? 2.65);
    hitLocal = startLocal + drawDur * 0.96;
    balanceBefore = typeof trade.balanceAfter === 'number'
      ? Number((trade.balanceAfter - Number(trade.netProfit || 0)).toFixed(2))
      : Number(accountTimeline?.initialBalance ?? 1000.02);
  } else {
    const ev = (accountTimeline?.events || []).find(e => e.tradeNo === trade.tradeNo);
    const derivedBefore = typeof trade.balanceAfter === 'number'
      ? Number((Number(trade.balanceAfter) - Number(trade.netProfit || 0)).toFixed(2))
      : null;
    if (ev) {
      hitLocal = clamp(ev.hitTime - shot.start, 1.8, Math.max(2.0, (shot.end - shot.start) - 1.2));
      balanceBefore = derivedBefore !== null ? derivedBefore : Number(ev.balanceBefore);
    } else {
      const drawDur = Number(liveLayer?.drawDuration ?? Math.max(2.5, (shot.end - shot.start) * 0.65));
      hitLocal = startLocal + drawDur * 0.96;
      balanceBefore = derivedBefore !== null
        ? derivedBefore
        : Number(accountTimeline?.initialBalance ?? 1000.02);
    }
  }

  const span = Math.max(0.8, hitLocal - startLocal);
  const progress = clamp((localTime - startLocal) / span, 0, 1);
  return { trade, progress, hitLocal, balanceBefore };
}

function buildTradeSummaryRows(project) {
  const seen = new Set();
  const rows = [];
  for (const sh of project.shots || []) {
    if (sh.isColdOpen) continue;
    const lc = (sh.layers || []).find(l => l.type === 'live_candlestick' && l.trade);
    const tr = lc?.trade || sh.midnightMeta?.tradeData;
    if (!tr || seen.has(tr.tradeNo)) continue;
    seen.add(tr.tradeNo);
    rows.push(tr);
  }
  return rows;
}

/**
 * Bộ vẽ chuẩn thương hiệu quốc tế "01 / MIDNIGHT CAPITAL" đồng nhất 100% từ giây 0 đến cuối tập.
 * Tương thích mọi tập (1..100), mọi cặp tiền, cả lệnh thắng/thua, mọi khung nến S5/M1/M5/H1.
 */
export async function createMidnightCapitalPainter(project) {
  if (project.visualStyle?.storyMode === true || project.shots?.some(s => s.midnightMeta?.story)) {
    return createMidnightStoryPainter(project);
  }
  ensureMidnightFonts();

  const canvas = createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d');
  const avatarPath = path.join(ASSETS_DIR, 'brand', 'page-avatar.jpg');
  const avatarImg = fs.existsSync(avatarPath) ? await loadImage(avatarPath).catch(() => null) : null;

  // Nạp ảnh nền Cinema Hook (nếu tập có khai báo midnight.hook.bgImage)
  const hookBgRaw = project.shots?.[0]?.midnightMeta?.hook?.bgImage;
  let hookBgImg = null;
  if (typeof hookBgRaw === 'string' && hookBgRaw.trim()) {
    const candidateBg = hookBgRaw.startsWith('@assets/')
      ? path.join(ASSETS_DIR, hookBgRaw.slice(8))
      : path.resolve(project.baseDir || process.cwd(), hookBgRaw);
    if (fs.existsSync(candidateBg)) {
      hookBgImg = await loadImage(candidateBg).catch(() => null);
    }
  }

  const captionChunks = buildKaraokeChunks(project);
  const allTrades = buildTradeSummaryRows(project);
  const totalTradesInEp = Math.max(1, allTrades.length);
  const episodeNo = Number(project.thumbnail?.episodeNo || 1);
  const hudProgMatch = String(project.hudLabel || '').match(/(\d+\s*\/\s*\d+)/);
  const epTag = hudProgMatch
    ? `TẬP ${String(episodeNo).padStart(2, '0')} · ${hudProgMatch[1].replace(/\s+/g, '')}`
    : `TẬP ${String(episodeNo).padStart(2, '0')} · 100 LỆNH MT5`;
  const totalDur = Math.max(0.1, project.rangeEnd || project.totalDuration || 1);

  const M = 60;
  const CW = LOGICAL_W - M * 2;

  function paintBackdrop(globalTime, mood = 'loss', hitIntensity = 0) {
    const bg = ctx.createLinearGradient(0, 0, LOGICAL_W, LOGICAL_H);
    bg.addColorStop(0, '#070B13');
    bg.addColorStop(0.55, '#090E18');
    bg.addColorStop(1, mood === 'win' ? '#091518' : '#120C17');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    const glowX = LOGICAL_W * 0.84 + Math.sin(globalTime * 0.65) * 32;
    const glowY = LOGICAL_H * 0.78;
    const rad = ctx.createRadialGradient(glowX, glowY, 40, glowX, glowY, 640);
    if (mood === 'win') {
      rad.addColorStop(0, `rgba(39, 209, 127, ${0.11 + 0.08 * hitIntensity})`);
      rad.addColorStop(0.55, `rgba(24, 98, 72, ${0.05 + 0.04 * hitIntensity})`);
    } else {
      rad.addColorStop(0, `rgba(145, 36, 58, ${0.14 + 0.10 * hitIntensity})`);
      rad.addColorStop(0.55, `rgba(92, 24, 42, ${0.06 + 0.05 * hitIntensity})`);
    }
    rad.addColorStop(1, 'rgba(7, 11, 19, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Thanh tiến độ Champagne Gold siêu mảnh trên đỉnh (liên tục xuyên suốt toàn tập)
    ctx.fillStyle = 'rgba(243, 245, 248, 0.06)';
    ctx.fillRect(0, 0, LOGICAL_W, 3);
    ctx.fillStyle = '#D6B36A';
    ctx.fillRect(0, 0, LOGICAL_W * clamp(globalTime / totalDur, 0, 1), 3);
  }

  function paintMasthead() {
    const avR = 25;
    if (avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(M + avR, 64, avR, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatarImg, M, 64 - avR, avR * 2, avR * 2);
      ctx.restore();
      ctx.strokeStyle = '#D6B36A';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(M + avR, 64, avR + 1, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F3F5F8';
    ctx.font = `15px "${F.sansBold}"`;
    drawTracked(ctx, 'TRADING · LEARN FROM EVERY TRADE', M + 66, 54, 1.9, 'left');
    ctx.fillStyle = '#8F9BB3';
    ctx.font = `13px "${F.sansMed}"`;
    drawTracked(ctx, 'HÀNH TRÌNH 100 LỆNH THỰC CHIẾN MT5', M + 66, 76, 1.5, 'left');

    ctx.fillStyle = '#D6B36A';
    ctx.font = `14px "${F.sansSemi}"`;
    drawTracked(ctx, epTag, LOGICAL_W - M, 64, 2.0, 'right');

    ctx.fillStyle = 'rgba(243, 245, 248, 0.12)';
    ctx.fillRect(M, 108, CW, 1);
  }

  function paintKaraokeFooter(globalTime, isLastShot) {
    ctx.fillStyle = 'rgba(214, 179, 106, 0.16)';
    ctx.fillRect(M, LOGICAL_H - 134, CW, 1);

    const activeChunk = captionChunks.find(
      ch => globalTime >= ch[0].start - 0.05 && globalTime <= ch[ch.length - 1].end + 0.28
    );

    if (activeChunk && activeChunk.length > 0) {
      const by = LOGICAL_H - (isLastShot ? 80 : 72);
      ctx.save();
      ctx.font = `34px "${F.sansBold}"`;
      const gap = 12;
      const widths = activeChunk.map(w => ctx.measureText(w.word).width);
      const totalW = widths.reduce((a, b) => a + b, 0) + gap * (activeChunk.length - 1);
      const maxW = LOGICAL_W - 156;
      const fit = totalW > maxW ? maxW / totalW : 1;

      let activeIdx = -1;
      for (let i = 0; i < activeChunk.length; i++) {
        if (globalTime >= activeChunk[i].start - 0.03) {
          activeIdx = i;
        }
      }
      if (activeIdx >= 0 && globalTime > activeChunk[activeIdx].end + 0.28) {
        activeIdx = -1;
      }

      // Thẻ kính tối bao quanh cụm phụ đề Kinetic giúp mắt bắt chữ tức thì trên di động
      const pillW = Math.min(LOGICAL_W - 108, Math.round(totalW * fit) + 54);
      const pillH = 62;
      ctx.fillStyle = 'rgba(7, 11, 20, 0.84)';
      ctx.strokeStyle = 'rgba(214, 179, 106, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(LOGICAL_W / 2 - pillW / 2, by - pillH / 2, pillW, pillH, 16);
      ctx.fill();
      ctx.stroke();

      ctx.translate(LOGICAL_W / 2, by);
      ctx.scale(fit, fit);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      let curX = -totalW / 2;
      for (let i = 0; i < activeChunk.length; i++) {
        const item = activeChunk[i];
        const isNow = i === activeIdx;
        const isPast = activeIdx >= 0 ? i < activeIdx : globalTime > item.end;
        const semCol = classifySemanticWordColor(item.word, item.starred);
        const wCenter = curX + widths[i] / 2;

        if (isNow) {
          const popU = applyEasing(clamp((globalTime - item.start) / 0.09, 0, 1), 'out');
          const scaleW = 1.0 + 0.07 * popU;
          ctx.save();
          ctx.translate(wCenter, 0);
          ctx.scale(scaleW, scaleW);
          ctx.shadowColor = semCol;
          ctx.shadowBlur = 14;
          ctx.fillStyle = semCol;
          ctx.textAlign = 'center';
          ctx.fillText(item.word, 0, 0);
          ctx.shadowBlur = 0;
          ctx.fillStyle = semCol;
          ctx.fillRect(-widths[i] / 2, 20, widths[i], 2.8);
          ctx.restore();
        } else {
          const isNumericCol = semCol !== '#E8C167' && /[0-9]/.test(item.word);
          ctx.fillStyle = isPast
            ? (isNumericCol ? semCol : '#F3F5F8')
            : 'rgba(243, 245, 248, 0.48)';
          ctx.fillText(item.word, curX, 0);
        }
        curX += widths[i] + gap;
      }
      ctx.restore();
    }

    if (isLastShot) {
      ctx.save();
      ctx.fillStyle = 'rgba(143, 155, 179, 0.65)';
      ctx.font = `12px "${F.sansMed}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        'Nhật ký kiểm chứng hệ thống MT5 cá nhân · Không phải lời khuyên đầu tư tài chính',
        LOGICAL_W / 2,
        LOGICAL_H - 14
      );
      ctx.restore();
    }
  }

  function paintThreeColumnStats(cols) {
    const statY = 924;
    const colW = CW / 3;
    cols.forEach((col, i) => {
      const cx = M + i * colW;
      if (i > 0) {
        ctx.fillStyle = 'rgba(243, 245, 248, 0.14)';
        ctx.fillRect(cx, statY + 8, 1, 124);
      }
      const tx = cx + (i === 0 ? 0 : 28);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#9AA6BE';
      ctx.font = `14px "${F.sansSemi}"`;
      drawTracked(ctx, col.k, tx, statY + 4, 1.3, 'left');

      // Tự co cỡ chữ nhẹ nếu giá trị lớn
      let valSize = 56;
      ctx.font = `${valSize}px "${F.serifBold}"`;
      const maxValW = colW - (i === 0 ? 18 : 34);
      while (valSize > 38 && ctx.measureText(col.v).width > maxValW) {
        valSize -= 3;
        ctx.font = `${valSize}px "${F.serifBold}"`;
      }
      ctx.fillStyle = col.col;
      ctx.fillText(col.v, tx, statY + 34 + (56 - valSize) * 0.25);

      ctx.fillStyle = '#8F9BB3';
      ctx.font = `14px "${F.monoReg}"`;
      ctx.fillText(col.s, tx, statY + 114, maxValW);
    });
  }

  function paintQuoteBlock(text, alpha = 1, dy = 0) {
    const a = clamp(alpha, 0, 1);
    if (!text || a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, dy);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#E8C167';
    ctx.font = `24px "${F.serifItalic}"`;
    const wrapped = wrapTextLines(ctx, text, CW - 40, 2);
    const startY = wrapped.length === 1 ? 1112 : 1096;
    wrapped.forEach((line, idx) => {
      ctx.fillText(line, LOGICAL_W / 2, startY + idx * 34);
    });
    ctx.restore();
  }

  /**
   * Cinema Hook 5s (Open Loop — Zero-Blank Frame 0, không lặp biểu đồ lệnh chính, kéo tò mò ngay giây đầu!)
   */
  function paintCinemaHookScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const hook = meta.hook || {};
    const shotDur = Math.max(3.5, Number(shot.end || 5) - Number(shot.start || 0));
    const tNorm = clamp(localTime / shotDur, 0, 1);

    // 1. Nền điện ảnh Ken Burns chậm mượt + chuyển sắc từ đỏ áp lực sang xanh-vàng bí ẩn
    paintBackdrop(globalTime, 'loss', 0.25);
    if (hookBgImg) {
      ctx.save();
      const kbZoom = 1.03 + 0.09 * applyEasing(tNorm, 'smooth');
      const imgAspect = hookBgImg.width / Math.max(1, hookBgImg.height);
      const canvasAspect = LOGICAL_W / LOGICAL_H;
      let drawW = LOGICAL_W;
      let drawH = LOGICAL_H;
      if (imgAspect > canvasAspect) {
        drawH = LOGICAL_H;
        drawW = drawH * imgAspect;
      } else {
        drawW = LOGICAL_W;
        drawH = drawW / imgAspect;
      }
      ctx.translate(LOGICAL_W / 2, LOGICAL_H / 2);
      ctx.scale(kbZoom, kbZoom);
      ctx.globalAlpha = 0.34;
      ctx.drawImage(hookBgImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      const vig = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      vig.addColorStop(0, 'rgba(7, 11, 19, 0.84)');
      vig.addColorStop(0.32, 'rgba(7, 11, 19, 0.62)');
      vig.addColorStop(0.70, 'rgba(7, 11, 19, 0.84)');
      vig.addColorStop(1, 'rgba(7, 11, 19, 0.96)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }

    // Quầng sáng tương phản: đỏ áp lực góc trên trái <-> xanh ngọc kỳ vọng góc dưới phải
    const radWin = ctx.createRadialGradient(LOGICAL_W * 0.82, LOGICAL_H * 0.64, 30, LOGICAL_W * 0.82, LOGICAL_H * 0.64, 480);
    radWin.addColorStop(0, `rgba(39, 209, 127, ${0.10 + 0.06 * Math.sin(globalTime * 2.4)})`);
    radWin.addColorStop(1, 'rgba(7, 11, 19, 0)');
    ctx.fillStyle = radWin;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Thanh tiến độ trên đỉnh
    ctx.fillStyle = 'rgba(243, 245, 248, 0.08)';
    ctx.fillRect(0, 0, LOGICAL_W, 3);
    ctx.fillStyle = '#D6B36A';
    ctx.fillRect(0, 0, LOGICAL_W * clamp(globalTime / totalDur, 0, 1), 3);

    paintMasthead();

    // 2. Tiêu đề Split-Serif nổi bật ngay Frame 0.00s
    const eyebrow = meta.kicker || `TẬP ${String(episodeNo).padStart(2, '0')} · THỬ THÁCH TÂM LÝ · VỐN $1,000`;
    const hParts = Array.isArray(meta.headlineParts) && meta.headlineParts.length >= 2
      ? meta.headlineParts
      : ['6 lệnh đỏ liên tiếp. ', 'Dừng hay đi tiếp?'];
    const subtitle = meta.subtitle || 'Không nhồi gấp thếp, không bỏ cuộc — chuyện gì xảy ra ở phiên Black Friday?';

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#E8C167';
    ctx.font = `16px "${F.sansSemi}"`;
    drawTracked(ctx, eyebrow.toUpperCase(), M, 134, 2.3, 'left');
    drawSplitSerifHeadline(ctx, M, 172, CW, hParts[0], hParts[1]);
    ctx.fillStyle = '#CBD5E6';
    ctx.font = `24px "${F.sansReg}"`;
    ctx.textAlign = 'left';
    ctx.fillText(subtitle, M, 270, CW);

    // 3. Thẻ Open-Loop Trung Tâm (Cấu trúc riêng biệt 100% — KHÔNG lặp biểu đồ nến!)
    const cardX = M, cardY = 324, cardW = CW, cardH = 562;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 15, 26, 0.86)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 179, 106, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 3A. Dải Breaking / Triết lý Strip trên cùng của thẻ
    const stripX = cardX + 26, stripY = cardY + 22, stripW = cardW - 52, stripH = 44;
    const hAcc = String(hook.newsAccent || 'red').toLowerCase();
    const stripFill = hAcc === 'green'
      ? 'rgba(39, 209, 127, 0.12)'
      : (hAcc === 'gold' ? 'rgba(232, 193, 103, 0.12)' : 'rgba(255, 77, 98, 0.12)');
    const stripStroke = hAcc === 'green'
      ? 'rgba(39, 209, 127, 0.45)'
      : (hAcc === 'gold' ? 'rgba(232, 193, 103, 0.45)' : 'rgba(255, 77, 98, 0.42)');
    const stripDotRgb = hAcc === 'green' ? '39, 209, 127' : (hAcc === 'gold' ? '232, 193, 103' : '255, 77, 98');
    const stripTagCol = hAcc === 'green' ? '#34D399' : (hAcc === 'gold' ? '#E8C167' : '#FF7082');

    ctx.fillStyle = stripFill;
    ctx.strokeStyle = stripStroke;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(stripX, stripY, stripW, stripH, 10);
    ctx.fill();
    ctx.stroke();

    const pulseDot = 0.55 + 0.45 * Math.sin(globalTime * 7.5);
    ctx.fillStyle = `rgba(${stripDotRgb}, ${pulseDot})`;
    ctx.beginPath();
    ctx.arc(stripX + 20, stripY + stripH / 2, 5.5, 0, Math.PI * 2);
    ctx.fill();

    const newsTag = String(hook.newsTag || 'BLACK FRIDAY 27/11').toUpperCase();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = stripTagCol;
    ctx.font = `14px "${F.monoBold}"`;
    ctx.fillText(newsTag, stripX + 36, stripY + stripH / 2 + 1);
    const tagW = ctx.measureText(newsTag).width;
    ctx.fillStyle = '#F3F5F8';
    ctx.font = `16px "${F.sansSemi}"`;
    ctx.fillText(`  ·  ${hook.newsText || 'S&P 500 bật tăng +1.6% — cơ hội phá chuỗi thua?'}`, stripX + 36 + tagW, stripY + stripH / 2 + 1, stripW - 52 - tagW);

    // 3B. Khối Thẻ Lệnh (tự nhận diện màu Xanh thắng / Vàng bí ẩn / Đỏ lỗ!)
    const stY = cardY + 90;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA6BE';
    ctx.font = `13.5px "${F.sansSemi}"`;
    drawTracked(ctx, String(hook.streakTitle || 'CHUỖI ÁP LỰC ĐẦU HÀNH TRÌNH (MT5 THẬT)').toUpperCase(), cardX + 28, stY, 1.5, 'left');

    const streakItems = Array.isArray(hook.streakItems) && hook.streakItems.length
      ? hook.streakItems
      : [
          { no: '#001', sym: 'ETH', pnl: '-$4.55' },
          { no: '#002', sym: 'BTC', pnl: '-$28.03' },
          { no: '#003', sym: 'JPY', pnl: '-$62.00' },
          { no: '#004', sym: 'JPY', pnl: '-$6.36' },
          { no: '#005', sym: 'JPY', pnl: '-$6.81' },
          { no: '#006', sym: 'BTC', pnl: '-$1.46' }
        ];
    const sCount = streakItems.length;
    const sGap = 12;
    const sW = Math.floor((cardW - 56 - sGap * (sCount - 1)) / sCount);
    const sH = 110;
    const rowY = stY + 28;
    streakItems.forEach((item, idx) => {
      // Zero-Blank Frame 0: 3 thẻ đầu hiện sẵn ở t=0, các thẻ sau bật nảy nhanh trong 0.65s!
      const delay = idx < 3 ? 0 : (idx - 2) * 0.16;
      const u = idx < 3 ? 1 : applyEasing(clamp((localTime - delay) / 0.24, 0, 1), 'out');
      const ix = cardX + 28 + idx * (sW + sGap);
      const pnlStr = String(item.pnl || '-$0.00').trim();
      const isWinCard = pnlStr.startsWith('+');
      const isMysteryCard = pnlStr.includes('?');
      const cardFill = isWinCard
        ? 'rgba(39, 209, 127, 0.12)'
        : (isMysteryCard ? 'rgba(232, 193, 103, 0.14)' : 'rgba(255, 77, 98, 0.11)');
      const cardStroke = isWinCard
        ? 'rgba(39, 209, 127, 0.56)'
        : (isMysteryCard ? 'rgba(232, 193, 103, 0.85)' : (idx === sCount - 1 ? 'rgba(255, 77, 98, 0.72)' : 'rgba(255, 77, 98, 0.38)'));
      const noCol = isWinCard ? '#6EE7B7' : (isMysteryCard ? '#FDE68A' : '#F28A95');
      const pnlCol = isWinCard ? '#27D17F' : (isMysteryCard ? '#E8C167' : '#FF4D62');

      ctx.save();
      ctx.globalAlpha = u;
      ctx.translate(0, (1 - u) * 10);
      ctx.fillStyle = cardFill;
      ctx.strokeStyle = cardStroke;
      ctx.lineWidth = isMysteryCard ? 2.0 : 1.3;
      ctx.beginPath();
      ctx.roundRect(ix, rowY, sW, sH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = noCol;
      ctx.font = `13px "${F.monoBold}"`;
      ctx.fillText(item.no || `#00${idx + 1}`, ix + sW / 2, rowY + 14);

      ctx.fillStyle = '#F3F5F8';
      ctx.font = `17px "${F.sansBold}"`;
      ctx.fillText(item.sym || 'MT5', ix + sW / 2, rowY + 40);

      ctx.fillStyle = pnlCol;
      ctx.font = `18px "${F.monoBold}"`;
      ctx.fillText(pnlStr, ix + sW / 2, rowY + 72, sW - 10);
      ctx.restore();
    });

    // Thanh tổng kết tiến độ / áp lực
    const barY = rowY + sH + 16;
    ctx.fillStyle = hAcc === 'green'
      ? 'rgba(39, 209, 127, 0.14)'
      : (hAcc === 'gold' ? 'rgba(232, 193, 103, 0.14)' : 'rgba(255, 77, 98, 0.16)');
    ctx.beginPath();
    ctx.roundRect(cardX + 28, barY, cardW - 56, 38, 9);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = stripTagCol;
    ctx.font = `15px "${F.monoBold}"`;
    ctx.fillText(
      hook.streakSummary || '6 LỆNH ĐỎ LIÊN TIẾP  ·  TỔNG LỖ -$109.21  ·  VỐN TỤT VỀ $890.81',
      cardX + cardW / 2,
      barY + 20
    );

    // 3C. Khối Mystery Open-Loop (Lệnh #008 — Dấu ? phát sáng, KHÔNG SPOIL KẾT QUẢ!)
    const mysY = barY + 56;
    const mysH = cardY + cardH - mysY - 24;
    const mysX = cardX + 28;
    const mysW = cardW - 56;
    const mysReveal = applyEasing(clamp((localTime - 0.35) / 0.42, 0, 1), 'out');

    ctx.save();
    ctx.globalAlpha = 0.25 + 0.75 * mysReveal;
    ctx.translate(0, (1 - mysReveal) * 10);
    const mysGrad = ctx.createLinearGradient(mysX, mysY, mysX + mysW, mysY + mysH);
    mysGrad.addColorStop(0, 'rgba(20, 32, 46, 0.92)');
    mysGrad.addColorStop(1, 'rgba(12, 42, 34, 0.88)');
    ctx.fillStyle = mysGrad;
    ctx.beginPath();
    ctx.roundRect(mysX, mysY, mysW, mysH, 16);
    ctx.fill();

    // Viền vàng-xanh phát sáng nhịp thở
    const borderGlow = 0.45 + 0.35 * Math.sin(globalTime * 4.5);
    ctx.strokeStyle = `rgba(232, 193, 103, ${borderGlow})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Bên trái: Thông tin kèo mở + 3 pill thông số (Kết quả bị khóa ???)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#E8C167';
    ctx.font = `14px "${F.monoBold}"`;
    drawTracked(ctx, String(hook.mysteryEyebrow || 'LỆNH BƯỚC NGOẶT · #008 US500Cash BUY 0.10 LOT').toUpperCase(), mysX + 26, mysY + 22, 1.3, 'left');

    ctx.fillStyle = '#F3F5F8';
    ctx.font = `30px "${F.sansBold}"`;
    ctx.fillText(hook.mysteryTitle || 'Sóng Black Friday Phố Wall', mysX + 26, mysY + 52, mysW - 250);

    ctx.fillStyle = '#A8B7CE';
    ctx.font = `17px "${F.sansReg}"`;
    ctx.fillText(hook.mysterySub || 'Giữ đúng điểm cắt lỗ cứng — chờ thị trường trả lời.', mysX + 26, mysY + 96, mysW - 250);

    const pills = Array.isArray(hook.mysteryPills) && hook.mysteryPills.length
      ? hook.mysteryPills
      : ['ENTRY 7216.83', 'SL 7165.08', 'KẾT QUẢ: ???'];
    let px = mysX + 26;
    const py = mysY + mysH - 54;
    pills.forEach((pl, pi) => {
      const isQ = pl.includes('?');
      ctx.font = `14px "${F.monoBold}"`;
      const pw = Math.ceil(ctx.measureText(pl).width) + 26;
      ctx.fillStyle = isQ ? 'rgba(232, 193, 103, 0.18)' : 'rgba(243, 245, 248, 0.08)';
      ctx.strokeStyle = isQ ? '#E8C167' : 'rgba(243, 245, 248, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, 34, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isQ ? '#E8C167' : '#F3F5F8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pl, px + pw / 2, py + 18);
      px += pw + 12;
    });

    // Bên phải: Con dấu dấu hỏi ? phát sáng nhịp tim
    const qBoxW = 196, qBoxH = mysH - 36;
    const qBoxX = mysX + mysW - qBoxW - 22;
    const qBoxY = mysY + 18;
    const qPulse = 1 + 0.045 * Math.sin(globalTime * 5.2);

    ctx.fillStyle = 'rgba(7, 11, 19, 0.72)';
    ctx.strokeStyle = 'rgba(39, 209, 127, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(qBoxX, qBoxY, qBoxW, qBoxH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(qBoxX + qBoxW / 2, qBoxY + qBoxH * 0.42);
    ctx.scale(qPulse, qPulse);
    ctx.shadowColor = '#E8C167';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#E8C167';
    ctx.font = `78px "${F.serifBold}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#27D17F';
    ctx.font = `13px "${F.monoBold}"`;
    ctx.fillText(hook.mysteryBadge || 'LẬT KÈO HAY ĐỎ TIẾP?', qBoxX + qBoxW / 2, qBoxY + qBoxH - 14, qBoxW - 14);
    ctx.restore(); // end mystery box
    ctx.restore(); // end glass card

    // 4. Hàng 3 cột số liệu tâm lý mở màn
    const hookStats = Array.isArray(hook.stats) && hook.stats.length === 3
      ? hook.stats
      : [
          { k: 'CHUỖI ĐỎ TRƯỚC ĐÓ', v: '6 LỆNH', s: 'VỐN TỤT VỀ $890.81', col: '#FF4D62' },
          { k: 'KỶ LUẬT THỰC CHIẾN', v: 'KHÔNG ĐỔI', s: 'KHÔNG GỒNG · KHÔNG GẤP THẾP', col: '#F3F5F8' },
          { k: 'LỆNH BƯỚC NGOẶT', v: '#008 · ???', s: 'XEM NGAY DIỄN BIẾN THẬT', col: '#E8C167' }
        ];
    paintThreeColumnStats(hookStats);

    // 5. Dòng câu hỏi mở Champagne Gold
    const quoteU = applyEasing(clamp((localTime - 0.55) / 0.45, 0, 1), 'out');
    paintQuoteBlock(
      meta.quote || '“Thua liền 6 lệnh mất hơn $100 — bạn sẽ tắt máy, hay giữ kỷ luật đón sóng?”',
      quoteU,
      (1 - quoteU) * 10
    );

    paintKaraokeFooter(globalTime, false);
  }

  /**
   * Cảnh Bảng Điểm Nhanh (Rapid Recap — gom 3-4 lệnh khởi động có mini-sparkline thật MT5 giúp tập nhiều lệnh giữ nhịp sắc gọn!)
   */
  function paintRapidRecapScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const rr = meta.rapidRecap || {};
    const items = Array.isArray(rr.items) ? rr.items.slice(0, 4) : [];
    const shotDur = Math.max(4, Number(shot.end || 0) - Number(shot.start || 0));
    const introU = applyEasing(clamp(localTime / 0.28, 0, 1), 'out');

    // Tính tổng tạm thời theo số lệnh đã xuất hiện trên màn hình (chạy số LIVE không spoil sớm!)
    let shownNet = 0;
    let shownR = 0;
    let shownCount = 0;
    const itemTimings = items.map((it, idx) => {
      const atSec = typeof it.atSec === 'number'
        ? it.atSec
        : Math.min(shotDur - 1.4, 0.35 + idx * ((shotDur - 2.2) / Math.max(1, items.length)));
      const revU = applyEasing(clamp((localTime - atSec) / 0.42, 0, 1), 'out');
      const sparkU = applyEasing(clamp((localTime - (atSec + 0.12)) / 1.15, 0, 1), 'out');
      if (revU > 0.35) {
        shownNet += Number(it.netProfit || 0) * sparkU;
        shownR += Number(it.rMultiple || 0) * sparkU;
        shownCount += 1;
      }
      return { it, atSec, revU, sparkU };
    });

    paintBackdrop(globalTime, shownNet >= 0 ? 'win' : 'loss', 0.35);
    paintMasthead();

    ctx.save();
    ctx.globalAlpha = clamp(introU * 1.35, 0, 1);
    ctx.translate(0, (1 - introU) * 12);

    // 1. Tiêu đề Split-Serif
    const eyebrow = meta.kicker || `TẬP ${String(episodeNo).padStart(2, '0')} · ĐIỂM NHANH NHỊP KHỞI ĐỘNG`;
    const hParts = Array.isArray(meta.headlineParts) && meta.headlineParts.length >= 2
      ? meta.headlineParts
      : ['Khởi đầu ', 'kỷ luật.'];
    const subtitle = meta.subtitle || 'Tổng hợp nhanh các lệnh biên độ gọn trước khi sóng lớn bùng nổ.';

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#D6B36A';
    ctx.font = `16px "${F.sansSemi}"`;
    drawTracked(ctx, eyebrow.toUpperCase(), M, 134, 2.3, 'left');
    drawSplitSerifHeadline(ctx, M, 172, CW, hParts[0], hParts[1]);
    ctx.fillStyle = '#B8C2D4';
    ctx.font = `24px "${F.sansReg}"`;
    ctx.textAlign = 'left';
    ctx.fillText(subtitle, M, 270, CW);

    // 2. Thẻ Kính Rapid Recap (cardX: 60, cardY: 324, cardW: 960, cardH: 562)
    const cardX = M, cardY = 324, cardW = CW, cardH = 562;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 19, 31, 0.82)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 179, 106, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Header thẻ Rapid Recap
    const hdrY = cardY + 42;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F3F5F8';
    ctx.font = `24px "${F.sansBold}"`;
    ctx.fillText(rr.header || 'ĐIỂM NHANH 3 LỆNH MỞ ĐẦU (MT5 THẬT)', cardX + 30, hdrY);

    const badgeTxt = String(rr.badge || 'NHỊP KHỞI ĐỘNG').toUpperCase();
    ctx.font = `13.5px "${F.monoBold}"`;
    const bW = Math.ceil(ctx.measureText(badgeTxt).width) + 28;
    ctx.fillStyle = 'rgba(232, 193, 103, 0.14)';
    ctx.strokeStyle = 'rgba(232, 193, 103, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(cardX + cardW - bW - 28, hdrY - 16, bW, 32, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E8C167';
    ctx.textAlign = 'center';
    ctx.fillText(badgeTxt, cardX + cardW - bW / 2 - 28, hdrY + 1);

    // Danh sách 3-4 thẻ lệnh có mini-sparkline thật MT5
    const listTop = cardY + 84;
    const footerH = 62;
    const availH = cardH - 84 - footerH - 18;
    const gap = items.length >= 4 ? 12 : 18;
    const rowH = Math.floor((availH - gap * Math.max(0, items.length - 1)) / Math.max(1, items.length));

    itemTimings.forEach(({ it, revU, sparkU }, idx) => {
      if (revU <= 0.01) return;
      const ry = listTop + idx * (rowH + gap);
      const win = Number(it.netProfit || 0) >= 0;
      const col = win ? '#27D17F' : '#FF4D62';

      ctx.save();
      ctx.globalAlpha = revU;
      ctx.translate((1 - revU) * 26, 0);

      ctx.fillStyle = win ? 'rgba(39, 209, 127, 0.06)' : 'rgba(255, 77, 98, 0.06)';
      ctx.strokeStyle = win ? 'rgba(39, 209, 127, 0.34)' : 'rgba(255, 77, 98, 0.34)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(cardX + 28, ry, cardW - 56, rowH, 14);
      ctx.fill();
      ctx.stroke();

      // Dải màu đứng bên trái thẻ
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(cardX + 28, ry + 14, 5, rowH - 28, 3);
      ctx.fill();

      // Cột trái: Số lệnh + Symbol + Thông tin phân tích
      const lx = cardX + 52;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#E8C167';
      ctx.font = `14px "${F.monoBold}"`;
      const noStr = `#${String(it.tradeNo || idx + 1).padStart(3, '0')} · ${it.timeframe || 'MT5'}`;
      ctx.fillText(noStr, lx, ry + 16);

      ctx.fillStyle = '#F3F5F8';
      ctx.font = `24px "${F.sansBold}"`;
      ctx.fillText(`${it.displaySymbol || it.symbol} ${String(it.side || 'BUY').toUpperCase()}`, lx, ry + 40);

      ctx.fillStyle = '#9AA6BE';
      ctx.font = `15px "${F.sansMed}"`;
      ctx.fillText(it.note || it.reasonLabel || '', lx, ry + rowH - 32, 360);

      // Cột giữa-phải: Mini-Sparkline nến/đường giá thật từ MT5
      const spX = cardX + 448;
      const spY = ry + 18;
      const spW = 246;
      const spH = rowH - 36;
      const ptsArr = Array.isArray(it.sparkline) && it.sparkline.length >= 2
        ? it.sparkline.map(Number)
        : [1, 1.02, 0.99, win ? 1.05 : 0.96];
      const spMin = Math.min(...ptsArr);
      const spMax = Math.max(...ptsArr);
      const spSpan = Math.max(1e-5, spMax - spMin);

      // Đường entry tham chiếu ngang
      const spEntryY = spY + ((spMax - ptsArr[0]) / spSpan) * spH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(243, 245, 248, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(spX, spEntryY);
      ctx.lineTo(spX + spW, spEntryY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vẽ đường giá thật chạy theo sparkU
      const segs = ptsArr.length - 1;
      const drawF = sparkU * segs;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.8;
      ctx.shadowColor = col;
      ctx.shadowBlur = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let tipX = spX;
      let tipY = spEntryY;
      for (let k = 0; k < ptsArr.length; k++) {
        const px = spX + (k / segs) * spW;
        const py = spY + ((spMax - ptsArr[k]) / spSpan) * spH;
        if (k === 0) {
          ctx.moveTo(px, py);
          tipX = px;
          tipY = py;
        } else if (drawF >= k) {
          ctx.lineTo(px, py);
          tipX = px;
          tipY = py;
        } else if (drawF > k - 1) {
          const f = drawF - (k - 1);
          const prevX = spX + ((k - 1) / segs) * spW;
          const prevY = spY + ((spMax - ptsArr[k - 1]) / spSpan) * spH;
          tipX = lerp(prevX, px, f);
          tipY = lerp(prevY, py, f);
          ctx.lineTo(tipX, tipY);
          break;
        }
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Chấm sáng tại đầu đường giá
      ctx.fillStyle = '#F3F5F8';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Cột phải: Kết quả P&L + R + nhãn lý do thoát
      const rx = cardX + cardW - 48;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = col;
      ctx.font = `30px "${F.monoBold}"`;
      const netVal = Number(it.netProfit || 0);
      ctx.fillText(`${netVal >= 0 ? '+' : '-'}$${Math.abs(netVal).toFixed(2)}`, rx, ry + 20);

      ctx.fillStyle = '#D6B36A';
      ctx.font = `15px "${F.monoBold}"`;
      const rV = Number(it.rMultiple || 0);
      ctx.fillText(`${rV >= 0 ? '+' : ''}${rV.toFixed(2)}R  ·  ${it.reasonLabel || (win ? 'CHỦ ĐỘNG CHỐT' : 'THOÁT SỚM')}`, rx, ry + rowH - 34, 230);

      ctx.restore();
    });

    // Chân thẻ: Tổng tạm nhóm khởi động
    const footY = cardY + cardH - footerH + 4;
    ctx.fillStyle = 'rgba(243, 245, 248, 0.04)';
    ctx.strokeStyle = 'rgba(243, 245, 248, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cardX + 28, footY, cardW - 56, 42, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#B8C2D4';
    ctx.font = `14.5px "${F.monoBold}"`;
    ctx.fillText(rr.footerLabel || `TỔNG TẠM ${items.length} LỆNH KHỞI ĐỘNG`, cardX + 46, footY + 22);

    ctx.textAlign = 'right';
    const totCol = shownNet >= 0 ? '#27D17F' : '#FF4D62';
    ctx.fillStyle = totCol;
    ctx.font = `18px "${F.monoBold}"`;
    ctx.fillText(
      `${shownNet >= 0 ? '+' : '-'}$${Math.abs(shownNet).toFixed(2)}  (${shownR >= 0 ? '+' : ''}${shownR.toFixed(2)}R)`,
      cardX + cardW - 46,
      footY + 22
    );
    ctx.restore(); // end glass card

    // 3. Hàng 3 cột số liệu tổng hợp
    const startBal = Number(rr.startBalance ?? 901.57);
    const liveBal = startBal + shownNet;
    const shownWins = itemTimings.filter(x => x.revU > 0.35 && Number(x.it.netProfit || 0) >= 0).length;
    const midCol = rr.middleStat === 'winCount'
      ? {
          k: 'LỆNH CHỐT XANH',
          v: `${shownWins} / ${items.length}`,
          s: rr.middleSub || '2 CHỐT LỜI · 1 THOÁT SỚM',
          col: '#27D17F'
        }
      : (rr.middleStat && typeof rr.middleStat === 'object'
          ? rr.middleStat
          : {
              k: 'SỐ DƯ TẠM TÍNH',
              v: `$${formatUsd(liveBal)}`,
              s: `TRƯỚC TẬP ${String(episodeNo).padStart(2, '0')} $${formatUsd(startBal)}`,
              col: '#F3F5F8'
            });
    paintThreeColumnStats([
      {
        k: rr.leftLabel || 'TỔNG NHỊP KHỞI ĐỘNG',
        v: `${shownNet >= 0 ? '+' : '-'}$${Math.abs(shownNet).toFixed(2)}`,
        s: `${shownR >= 0 ? '+' : ''}${shownR.toFixed(2)}R  ·  ${shownCount}/${items.length} LỆNH`,
        col: shownNet >= 0 ? '#27D17F' : '#FF4D62'
      },
      midCol,
      {
        k: `TIẾN ĐỘ TẬP ${String(episodeNo).padStart(2, '0')}`,
        v: rr.progressValue || '03 / 06',
        s: rr.progressSub || 'TRƯỚC CƠN BÃO GIÁ',
        col: '#E8C167'
      }
    ]);

    const qU = applyEasing(clamp((localTime - Math.max(2.0, shotDur * 0.55)) / 0.45, 0, 1), 'out');
    paintQuoteBlock(meta.quote || '“Khởi đầu cực kỳ kỷ luật — nhưng cơn bão thực sự vừa bắt đầu ngay sau đó.”', qU, (1 - qU) * 10);

    ctx.restore();
    paintKaraokeFooter(globalTime, false);
  }

  function paintTradeScene(shot, shotIdx, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const { trade, progress, hitLocal, balanceBefore } = getShotTradeProgress(
      shot,
      localTime,
      globalTime,
      project.accountTimeline
    );
    const state = evalTradeState(trade, progress);
    const isWin = Number(trade.netProfit || 0) >= 0;
    const exitReason = String(trade.exitReason || (isWin ? 'TP' : 'SL')).toUpperCase();
    const isEarlyExit = exitReason === 'BOT_EXIT' || exitReason === 'MANUAL';
    const isStopOut = exitReason === 'STOP_OUT';
    const hitElapsed = state.hit ? Math.max(0, localTime - hitLocal) : 0;
    const hitU = state.hit ? applyEasing(clamp(hitElapsed / 0.42, 0, 1), 'out') : 0;
    const shotDur = Math.max(4, Number(shot.end || 0) - Number(shot.start || 0));
    // Zero-Blank Frame 0: Cảnh mở đầu (shotIdx === 0) hiện 100% sắc nét ngay giây 0.00s!
    const introU = shotIdx === 0 ? 1 : applyEasing(clamp(localTime / 0.24, 0, 1), 'out');

    paintBackdrop(globalTime, isWin ? 'win' : 'loss', hitU);
    paintMasthead();

    ctx.save();
    ctx.globalAlpha = clamp(introU * 1.35, 0, 1);
    ctx.translate(0, (1 - introU) * 14);

    // 1. Khối Tiêu đề Split-Serif (Ice White + Champagne Gold Italic)
    const eyebrow = meta.kicker || (shot.isColdOpen
      ? `TẬP ${String(episodeNo).padStart(2, '0')} · THỰC CHIẾN MT5 · LỆNH #${String(trade.tradeNo || 1).padStart(3, '0')}`
      : `LỆNH #${String(trade.tradeNo || 1).padStart(3, '0')} · ${trade.symbol} ${trade.side} · ${trade.waveTimeframe || 'MT5'}`);

    let hParts = meta.headlineParts;
    if (!hParts) {
      if (shot.isColdOpen) {
        hParts = ['43 giây giữa ', 'bão tin.'];
      } else {
        hParts = splitEditorialHeadline(meta.heading || shot.name);
      }
    }
    const subtitle = meta.subtitle || meta.calloutText || 'Diễn biến giá thực tế từ lịch sử giao dịch MetaTrader 5.';

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#D6B36A';
    ctx.font = `16px "${F.sansSemi}"`;
    drawTracked(ctx, eyebrow.toUpperCase(), M, 134, 2.3, 'left');

    drawSplitSerifHeadline(ctx, M, 172, CW, hParts[0], hParts[1]);

    ctx.fillStyle = '#B8C2D4';
    ctx.font = `24px "${F.sansReg}"`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(subtitle, M, 270, CW);

    // 2. Thẻ Biểu Đồ Kính Tối Midnight Capital (+ Rung nhẹ khi cắt lỗ & Viền phát sáng khi chốt lời!)
    const cardX = M, cardY = 324, cardW = CW, cardH = 562;
    const shakeAmp = (!isWin && state.hit && hitElapsed < 0.36)
      ? 4.8 * Math.exp(-hitElapsed * 9.5) * Math.sin(hitElapsed * 68)
      : 0;

    ctx.save();
    if (shakeAmp !== 0) {
      ctx.translate(shakeAmp, shakeAmp * 0.35);
    }
    ctx.fillStyle = 'rgba(13, 19, 31, 0.80)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 22);
    ctx.fill();

    // Viền thẻ phản ứng ánh sáng ngay thời điểm khớp EXIT
    const burstGlow = state.hit ? Math.exp(-hitElapsed * 2.4) : 0;
    const hitStrokeCol = isWin
      ? `rgba(39, 209, 127, ${0.28 + 0.55 * burstGlow})`
      : (isEarlyExit
          ? `rgba(232, 193, 103, ${0.26 + 0.45 * burstGlow})`
          : `rgba(255, 77, 98, ${0.28 + 0.55 * burstGlow})`);
    ctx.strokeStyle = state.hit ? hitStrokeCol : 'rgba(243, 245, 248, 0.14)';
    ctx.lineWidth = state.hit ? 1.8 : 1.3;
    ctx.stroke();

    // Header thẻ biểu đồ
    const hasNewsFlash = Boolean(meta.newsFlash && meta.newsFlash.text);
    const hdrY = cardY + (hasNewsFlash ? 40 : 46);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F3F5F8';
    ctx.font = `30px "${F.sansBold}"`;
    const symText = String(trade.symbol || 'MT5');
    ctx.fillText(symText, cardX + 30, hdrY);
    const symW = ctx.measureText(symText).width;

    // Viền vàng mảnh BUY/SELL x.xx LOT trên 1 dòng (hiển thị thêm số chân nếu là cụm chia bậc thang)
    const pillX = cardX + 30 + symW + 20;
    const pillText = Number(trade.legsCount || 0) > 1
      ? `${String(trade.side || 'SELL').toUpperCase()} ${Number(trade.volume || 0.1).toFixed(2)} LOT · ${trade.legsCount} CHÂN`
      : `${String(trade.side || 'BUY').toUpperCase()} ${Number(trade.volume || 0.01).toFixed(2)} LOT`;
    ctx.font = `15px "${F.monoBold}"`;
    const pillW = Math.ceil(ctx.measureText(pillText).width) + 34;
    ctx.fillStyle = 'rgba(214, 179, 106, 0.08)';
    ctx.strokeStyle = 'rgba(214, 179, 106, 0.75)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(pillX, hdrY - 17, pillW, 34, 17);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E8C167';
    ctx.textAlign = 'center';
    ctx.fillText(pillText, pillX + pillW / 2, hdrY + 1);

    // Đồng hồ thời gian giữ lệnh góc phải
    const clockStr = formatHoldClock(trade, progress);
    const tfTag = String(trade.waveTimeframe || 'M1').toUpperCase();
    const feedLabel = tfTag === 'S5' ? 'MT5 REAL TICK  ·  S5' : `MT5 REAL  ·  ${tfTag}`;
    ctx.font = `23px "${F.monoBold}"`;
    const clockW = ctx.measureText(clockStr).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = isWin ? '#27D17F' : '#FF4D62';
    ctx.fillText(clockStr, cardX + cardW - 30, hdrY);

    ctx.fillStyle = '#8F9BB3';
    ctx.font = `15px "${F.monoReg}"`;
    ctx.fillText(feedLabel, cardX + cardW - 30 - clockW - 18, hdrY + 1);

    // Thẻ Tin Nóng Vĩ Mô trượt mượt ngay dưới header biểu đồ (Pattern Interrupt đúng nhịp giọng!)
    if (hasNewsFlash) {
      const nf = meta.newsFlash;
      const nfAtSec = typeof nf.atSec === 'number'
        ? nf.atSec
        : Math.max(0.35, shotDur * (nf.at ?? 0.12));
      const nfU = applyEasing(clamp((localTime - nfAtSec) / 0.36, 0, 1), 'out');
      if (nfU > 0.01) {
        const nfAccent = nf.accent === 'green' ? '#27D17F' : (nf.accent === 'red' ? '#FF4D62' : '#E8C167');
        const nfBg = nf.accent === 'green'
          ? 'rgba(39, 209, 127, 0.10)'
          : (nf.accent === 'red' ? 'rgba(255, 77, 98, 0.10)' : 'rgba(232, 193, 103, 0.11)');
        const nfX = cardX + 28;
        const nfY = cardY + 68;
        const nfW = cardW - 56;
        const nfH = 34;
        ctx.save();
        ctx.globalAlpha = nfU;
        ctx.translate((1 - nfU) * -28, 0);
        ctx.fillStyle = nfBg;
        ctx.strokeStyle = nfAccent;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.roundRect(nfX, nfY, nfW, nfH, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = nfAccent;
        ctx.beginPath();
        ctx.arc(nfX + 16, nfY + nfH / 2, 4.5, 0, Math.PI * 2);
        ctx.fill();

        const nfTag = String(nf.tag || 'TIN VĨ MÔ').toUpperCase();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = `13px "${F.monoBold}"`;
        ctx.fillStyle = nfAccent;
        ctx.fillText(nfTag, nfX + 28, nfY + nfH / 2 + 0.5);
        const tW = ctx.measureText(nfTag).width;
        ctx.fillStyle = '#E8EEF8';
        ctx.font = `14.5px "${F.sansSemi}"`;
        ctx.fillText(`  ·  ${nf.text}`, nfX + 28 + tW, nfY + nfH / 2 + 0.5, nfW - 40 - tW);
        ctx.restore();
      }
    }

    // Khung vẽ nến + cột nhãn giá bên phải rộng thoáng
    const digits = Number.isInteger(trade.digits) ? trade.digits : 2;
    const plotX = cardX + 30;
    const plotY = cardY + (hasNewsFlash ? 114 : 96);
    const plotW = cardW - 294;
    const plotH = hasNewsFlash ? 334 : 352;

    const candles = Array.isArray(trade.wave) ? trade.wave : [];
    const entry = Number(trade.avgEntryPrice || trade.entryPrice || 0);
    const exit = Number(trade.exitPrice || entry);
    const sl = Number(trade.sl || 0);
    const tp = Number(trade.tp || 0);
    const ladder = Array.isArray(meta.entryLadder) && meta.entryLadder.length
      ? meta.entryLadder
      : (Array.isArray(trade.entryLadder) ? trade.entryLadder : []);

    const allVals = [entry, exit];
    if (sl > 0) allVals.push(sl);
    if (tp > 0) allVals.push(tp);
    for (const lg of ladder) {
      if (typeof lg.price === 'number') allVals.push(lg.price);
    }
    for (const c of candles) {
      allVals.push(Number(c.h), Number(c.l));
    }
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const spanP = Math.max(1e-5, rawMax - rawMin);
    const minP = rawMin - spanP * 0.12;
    const maxP = rawMax + spanP * 0.12;
    const toY = p => plotY + ((maxP - p) / (maxP - minP)) * plotH;

    const entryY = toY(entry);
    const slY = sl > 0 ? toY(sl) : null;
    const tpY = tp > 0 ? toY(tp) : null;
    const exitY = toY(exit);

    // Subtle Camera Micro-Zoom trên vùng nến (tạo sức sống điện ảnh mà không làm mờ số liệu bên phải!)
    const microZoom = 1.0 + 0.036 * Math.sin(clamp(progress, 0, 1) * Math.PI * 0.85);
    const zoomCx = plotX + plotW * 0.52;
    const zoomCy = plotY + plotH * 0.50;

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX - 6, plotY - 8, plotW + 24, plotH + 16);
    ctx.clip();
    ctx.translate(zoomCx, zoomCy);
    ctx.scale(microZoom, microZoom);
    ctx.translate(-zoomCx, -zoomCy);

    // Nền vùng rủi ro / mục tiêu mờ tinh tế (hỗ trợ cả lệnh BUY SL dưới và lệnh SELL SL trên!)
    const slIsAbove = slY !== null && slY < entryY;
    if (slY !== null) {
      const zTop = Math.min(entryY, slY);
      const zBot = Math.max(entryY, slY);
      const zoneGrad = ctx.createLinearGradient(0, slIsAbove ? zBot : zTop, 0, slIsAbove ? zTop : zBot);
      zoneGrad.addColorStop(0, 'rgba(255, 77, 98, 0.02)');
      zoneGrad.addColorStop(1, 'rgba(255, 77, 98, 0.09)');
      ctx.fillStyle = zoneGrad;
      ctx.fillRect(plotX, zTop, plotW, zBot - zTop);

      if (!isWin && !isEarlyExit) {
        if (slIsAbove && slY > plotY) {
          const slBand = ctx.createLinearGradient(0, slY, 0, plotY);
          slBand.addColorStop(0, `rgba(255, 77, 98, ${0.15 + 0.12 * hitU})`);
          slBand.addColorStop(1, `rgba(255, 77, 98, ${0.05 + 0.07 * hitU})`);
          ctx.fillStyle = slBand;
          ctx.fillRect(plotX, plotY, plotW, slY - plotY);
        } else if (!slIsAbove && slY < plotY + plotH) {
          const slBand = ctx.createLinearGradient(0, slY, 0, plotY + plotH);
          slBand.addColorStop(0, `rgba(255, 77, 98, ${0.14 + 0.12 * hitU})`);
          slBand.addColorStop(1, `rgba(255, 77, 98, ${0.05 + 0.07 * hitU})`);
          ctx.fillStyle = slBand;
          ctx.fillRect(plotX, slY, plotW, plotY + plotH - slY);
        }
      }
    }

    // Lưới ngang mảnh
    ctx.strokeStyle = 'rgba(243, 245, 248, 0.05)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const gy = plotY + (plotH * i) / 5;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    // Chú thích Phân Tích Kỹ Thuật — lớp nền (Vùng Cầu / Vùng Cản / Thước đo biên độ)
    const taOverlays = Array.isArray(meta.taOverlays) ? meta.taOverlays : [];
    for (const ov of taOverlays) {
      if (!ov || (ov.type !== 'zone' && ov.type !== 'range')) continue;
      const pAt = typeof ov.atProgress === 'number' ? ov.atProgress : 0.08;
      const ovU = applyEasing(clamp((progress - pAt) / 0.14, 0, 1), 'out');
      if (ovU <= 0.01) continue;
      const ovCol = ov.color === 'green' ? '#27D17F' : (ov.color === 'red' ? '#FF4D62' : '#E8C167');
      const ovFill = ov.color === 'green'
        ? 'rgba(39, 209, 127, 0.11)'
        : (ov.color === 'red' ? 'rgba(255, 77, 98, 0.11)' : 'rgba(232, 193, 103, 0.10)');

      ctx.save();
      ctx.globalAlpha = ovU;
      if (ov.type === 'zone' && typeof ov.low === 'number' && typeof ov.high === 'number') {
        const zy1 = clamp(toY(Math.max(ov.low, ov.high)), plotY + 2, plotY + plotH - 2);
        const zy2 = clamp(toY(Math.min(ov.low, ov.high)), plotY + 2, plotY + plotH - 2);
        const zh = Math.max(12, zy2 - zy1);
        ctx.fillStyle = ovFill;
        ctx.fillRect(plotX, zy1, plotW, zh);
        ctx.strokeStyle = ovCol;
        ctx.globalAlpha = ovU * 0.55;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(plotX, zy1);
        ctx.lineTo(plotX + plotW, zy1);
        ctx.moveTo(plotX, zy1 + zh);
        ctx.lineTo(plotX + plotW, zy1 + zh);
        ctx.stroke();
        ctx.setLineDash([]);
        if (ov.label) {
          ctx.globalAlpha = ovU * 0.92;
          ctx.fillStyle = ovCol;
          ctx.font = `12.5px "${F.monoBold}"`;
          ctx.textAlign = 'right';
          if (zy1 < plotY + 26) {
            ctx.textBaseline = 'top';
            ctx.fillText(String(ov.label).toUpperCase(), plotX + plotW - 8, zy1 + zh + 5);
          } else {
            ctx.textBaseline = 'bottom';
            ctx.fillText(String(ov.label).toUpperCase(), plotX + plotW - 8, zy1 - 4);
          }
        }
      } else if (ov.type === 'range' && typeof ov.low === 'number' && typeof ov.high === 'number') {
        const ry1 = clamp(toY(Math.max(ov.low, ov.high)), plotY + 6, plotY + plotH - 6);
        const ry2 = clamp(toY(Math.min(ov.low, ov.high)), plotY + 6, plotY + plotH - 6);
        const onRight = ov.side === 'right';
        const rx = onRight ? (plotX + plotW - 14) : (ladder.length > 0 ? plotX + 24 : plotX + 14);
        ctx.strokeStyle = ovCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(rx, ry1);
        ctx.lineTo(rx, ry2);
        ctx.moveTo(rx - 6, ry1);
        ctx.lineTo(rx + 6, ry1);
        ctx.moveTo(rx - 6, ry2);
        ctx.lineTo(rx + 6, ry2);
        ctx.stroke();
        if (ov.label) {
          const rLbl = String(ov.label).toUpperCase();
          ctx.font = `12.5px "${F.monoBold}"`;
          const rw = Math.ceil(ctx.measureText(rLbl).width) + 18;
          let rMidY = typeof ov.labelYFrac === 'number'
            ? (plotY + plotH * clamp(ov.labelYFrac, 0.12, 0.88))
            : (ry1 + ry2) / 2;
          if (!onRight && ladder.length > 0 && Math.abs(rMidY - entryY) < 28) {
            rMidY = clamp(entryY + 34, plotY + 24, plotY + plotH - 24);
          }
          const rPillX = onRight ? (rx - rw - 10) : (rx + 12);
          ctx.fillStyle = 'rgba(10, 15, 26, 0.92)';
          ctx.strokeStyle = ovCol;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(rPillX, rMidY - 13, rw, 26, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ovCol;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(rLbl, rPillX + rw / 2, rMidY + 0.5);
        }
      }
      ctx.restore();
    }

    // Bậc thang điểm vào nhiều chân (Entry Ladder — ví dụ 13 chân SELL GOLDmicro từ 3664.19 -> 3587.43)
    if (ladder.length > 0) {
      ctx.save();
      const ladderRevealMax = Math.ceil(clamp(progress / 0.58, 0, 1) * ladder.length);
      for (let li = 0; li < Math.min(ladder.length, ladderRevealMax); li++) {
        const lg = ladder[li];
        const ly = toY(Number(lg.price));
        const isEdge = li === 0 || li === ladder.length - 1;
        ctx.strokeStyle = isEdge ? 'rgba(232, 193, 103, 0.52)' : 'rgba(255, 138, 101, 0.28)';
        ctx.lineWidth = isEdge ? 1.2 : 0.9;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(plotX + 6, ly);
        ctx.lineTo(plotX + plotW - 6, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = isEdge ? '#E8C167' : '#FB923C';
        ctx.beginPath();
        ctx.arc(plotX + 10, ly, isEdge ? 3.2 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Đường ENTRY & SL/TP
    const lineDrawU = shotIdx === 0 ? 1 : applyEasing(clamp(localTime / 0.35, 0, 1), 'out');
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(243, 245, 248, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(plotX, entryY);
    ctx.lineTo(plotX + (plotW + 18) * lineDrawU, entryY);
    ctx.stroke();

    if (slY !== null) {
      ctx.strokeStyle = (!isWin && !isEarlyExit && state.hit) ? '#FF4D62' : 'rgba(255, 77, 98, 0.68)';
      ctx.lineWidth = (!isWin && !isEarlyExit && state.hit) ? 2.0 : 1.4;
      ctx.beginPath();
      ctx.moveTo(plotX, slY);
      ctx.lineTo(plotX + plotW + 18, slY);
      ctx.stroke();
    }
    if (tpY !== null) {
      ctx.strokeStyle = isWin && state.hit ? '#27D17F' : 'rgba(39, 209, 127, 0.65)';
      ctx.lineWidth = isWin && state.hit ? 2.0 : 1.4;
      ctx.beginPath();
      ctx.moveTo(plotX, tpY);
      ctx.lineTo(plotX + plotW + 18, tpY);
      ctx.stroke();
    }
    ctx.restore();

    // Nhãn STOP LOSS gọn ngay cạnh đường SL bên trái (tự né mép trên khi là lệnh SELL!)
    if (slY !== null) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#F28A95';
      ctx.font = `14.5px "${F.sansSemi}"`;
      if (slY < plotY + 28) {
        ctx.textBaseline = 'top';
        ctx.fillText(`STOP LOSS ${formatPrice(sl, digits)}  ·  -1.00R`, plotX + 4, slY + 7);
      } else {
        ctx.textBaseline = 'bottom';
        ctx.fillText(`STOP LOSS ${formatPrice(sl, digits)}  ·  -1.00R`, plotX + 4, slY - 8);
      }
    }

    // Vẽ chuỗi nến MT5 thật
    const cPadL = 18;
    const cPadR = 14;
    const innerW = plotW - cPadL - cPadR;
    const step = innerW / Math.max(1, candles.length);
    const bodyW = clamp(step * 0.56, 12, 34);
    const wickW = candles.length > 15 ? 2.0 : 2.6;
    const isSellSide = String(trade.side || 'BUY').toUpperCase() === 'SELL';
    let firstCx = plotX + cPadL + step * 0.5;
    let lastCx = firstCx;

    for (let i = 0; i < candles.length; i++) {
      if (i > state.doneCount) break;
      const c = candles[i];
      const frac = i < state.doneCount ? 1 : clamp(state.partialFrac, 0.06, 1);
      const curC = lerp(c.o, c.c, frac);
      let targetH = c.h;
      let targetL = c.l;
      if (i === candles.length - 1) {
        if (!isSellSide) {
          if (isWin) targetH = Math.max(c.h, exit);
          else if (!isEarlyExit) targetL = Math.min(c.l, exit);
        } else {
          if (isWin) targetL = Math.min(c.l, exit);
          else if (!isEarlyExit) targetH = Math.max(c.h, exit);
        }
      }
      const curH = lerp(c.o, targetH, frac);
      const curL = lerp(c.o, targetL, frac);
      const cx = plotX + cPadL + i * step + step * 0.5;
      if (i === 0) firstCx = cx;
      const bull = curC >= c.o;
      const col = bull ? '#27D17F' : '#FF4D62';

      ctx.save();
      if (i === state.doneCount || (state.hit && i === candles.length - 1)) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 16;
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = wickW;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, toY(curH));
      ctx.lineTo(cx, toY(curL));
      ctx.stroke();

      const ty = toY(Math.max(c.o, curC));
      const by = toY(Math.min(c.o, curC));
      const bh = Math.max(5, by - ty);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(cx - bodyW / 2, ty, bodyW, bh, candles.length > 15 ? 2.5 : 4);
      ctx.fill();
      ctx.restore();

      lastCx = cx;
    }

    // Chấm vàng đánh dấu điểm vào lệnh trên cây nến đầu tiên
    if (progress > 0.01) {
      ctx.save();
      ctx.fillStyle = 'rgba(232, 193, 103, 0.28)';
      ctx.beginPath();
      ctx.arc(firstCx, entryY, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E8C167';
      ctx.beginPath();
      ctx.arc(firstCx, entryY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Chú thích Ghim Nến Kỹ Thuật (Callout Pin chỉ thẳng vào cây nến quét râu / bứt phá!)
    for (const ov of taOverlays) {
      if (!ov || ov.type !== 'callout' || !candles.length) continue;
      const cIdx = clamp(Number(ov.candleIdx ?? 0), 0, candles.length - 1);
      const pAt = typeof ov.atProgress === 'number' ? ov.atProgress : ((cIdx + 0.5) / candles.length);
      if (progress < pAt || state.doneCount < cIdx) continue;
      const ovU = applyEasing(clamp((progress - pAt) / 0.12, 0, 1), 'out');
      const targetC = candles[cIdx];
      const anchorP = ov.anchor === 'high' ? targetC.h : (ov.anchor === 'close' ? targetC.c : targetC.l);
      const px = plotX + cPadL + cIdx * step + step * 0.5;
      const py = toY(anchorP);
      const ovCol = ov.color === 'green' ? '#27D17F' : (ov.color === 'red' ? '#FF4D62' : '#E8C167');

      ctx.save();
      ctx.globalAlpha = ovU;
      // Vòng mục tiêu nhấp nháy tại đúng râu nến thật
      const ringR = 11 + 4 * Math.sin(globalTime * 6.5);
      ctx.strokeStyle = ovCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.stroke();

      const lbl = String(ov.label || '').toUpperCase();
      ctx.font = `13px "${F.monoBold}"`;
      const bw = Math.ceil(ctx.measureText(lbl).width) + 22;
      const bh = 28;
      const preferAbove = ov.place === 'below'
        ? false
        : (ov.place === 'above' ? true : (ov.anchor === 'high' || py > plotY + plotH * 0.55));
      let bx = clamp(px + (px > plotX + plotW * 0.55 ? -bw - 18 : 18), plotX + 8, plotX + plotW - bw - 8);
      let by = clamp(preferAbove ? py - 46 : py + 32, plotY + 10, plotY + plotH - bh - 10);

      // Đường nối gọn từ vòng mục tiêu tới hộp nhãn
      ctx.strokeStyle = ovCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(bx + bw / 2, by + (preferAbove ? bh : 0));
      ctx.stroke();

      ctx.fillStyle = 'rgba(10, 15, 26, 0.92)';
      ctx.strokeStyle = ovCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F3F5F8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }

    // Nhãn Chốt Lệnh nổi bật (Verdict Chip) hỗ trợ góc linh hoạt để không bao giờ đè chú thích nến
    if (meta.verdictBadge && hitU > 0.02) {
      ctx.save();
      ctx.globalAlpha = hitU;
      const vCol = isWin ? '#27D17F' : (isEarlyExit ? '#E8C167' : '#FF4D62');
      const vText = String(meta.verdictBadge).toUpperCase();
      ctx.font = `13.5px "${F.monoBold}"`;
      const vw = Math.ceil(ctx.measureText(vText).width) + 28;
      const vh = 30;
      const vCorner = String(meta.verdictCorner || 'top-left');
      const vx = vCorner.endsWith('right') ? (plotX + plotW - vw - 12) : (plotX + 12);
      const topLeftSafeY = (slIsAbove && slY !== null) ? Math.max(plotY + 34, slY + 30) : (plotY + 8);
      const baseVy = vCorner === 'top-right'
        ? (plotY + 62)
        : (vCorner.startsWith('bottom') ? (plotY + plotH - vh - 10) : topLeftSafeY);
      const vy = baseVy + (1 - hitU) * -8;
      ctx.fillStyle = 'rgba(7, 11, 19, 0.94)';
      ctx.strokeStyle = vCol;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(vx, vy, vw, vh, 15);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = vCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(vText, vx + vw / 2, vy + vh / 2 + 0.5);
      ctx.restore();
    }

    ctx.restore(); // end clipped micro-zoom plot area

    // Nhãn ENTRY cố định bên phải ngang đường Entry (ngoài vùng micro-zoom nên luôn sắc nét tuyệt đối!)
    const lblX = plotX + plotW + 22;
    const lblW = cardX + cardW - 26 - lblX;
    const entryLblText = meta.entryLabel
      || (Number(trade.legsCount || 0) > 1
        ? `AVG ${formatPrice(entry, digits)}`
        : `ENTRY ${formatPrice(entry, digits)}`);
    ctx.fillStyle = '#141B29';
    ctx.strokeStyle = 'rgba(243, 245, 248, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(lblX, entryY - 19, lblW, 38, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F3F5F8';
    ctx.font = `${entryLblText.length > 13 ? 13.5 : 15}px "${F.monoBold}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(entryLblText, lblX + lblW / 2, entryY + 1);

    // Nhãn giá chạy LIVE -> Khóa thành EXIT + Trượt giá / Thoát sớm khi khớp lệnh!
    const livePillAlpha = state.hit ? 1 : clamp((progress - 0.035) / 0.055, 0, 1);
    const rawLiveY = state.hit ? exitY : clamp(toY(state.curPrice), plotY + 18, plotY + plotH - 18);
    let badgeY = rawLiveY;
    if (Math.abs(badgeY - entryY) < 46) {
      badgeY = badgeY >= entryY ? entryY + 46 : entryY - 46;
    }
    badgeY = clamp(badgeY, plotY + 20, plotY + plotH - 22);

    const liveCol = state.hit
      ? (isWin ? '#27D17F' : (isEarlyExit ? '#E8C167' : '#FF4D62'))
      : (Math.abs(state.liveUsd) < 0.05 ? '#B8C2D4' : (state.liveUsd > 0 ? '#27D17F' : '#FF4D62'));

    if (livePillAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha *= livePillAlpha;
      const elbowX = plotX + plotW + 10;
      ctx.strokeStyle = liveCol;
      ctx.globalAlpha = livePillAlpha * (state.hit ? 0.85 : 0.72);
      ctx.lineWidth = 1.6;
      ctx.setLineDash(state.hit ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(lastCx, rawLiveY);
      if (Math.abs(rawLiveY - badgeY) > 1.5) {
        ctx.lineTo(elbowX, rawLiveY);
        ctx.lineTo(elbowX, badgeY);
      }
      ctx.lineTo(lblX, badgeY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = livePillAlpha;

      if (state.hit) {
        const pulseR = 11 + 16 * applyEasing(clamp(hitElapsed / 0.55, 0, 1), 'out');
        const pulseA = clamp(1 - hitElapsed / 0.65, 0, 1);
        if (pulseA > 0) {
          ctx.strokeStyle = liveCol;
          ctx.globalAlpha = pulseA * 0.85;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(lastCx, exitY, pulseR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = liveCol;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(lastCx, exitY, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = liveCol;
        ctx.beginPath();
        ctx.arc(lastCx, exitY, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      const exitBadgeText = state.hit ? `EXIT ${formatPrice(exit, digits)}` : formatPrice(state.curPrice, digits);
      ctx.fillStyle = liveCol;
      ctx.beginPath();
      ctx.roundRect(lblX, badgeY - 19, lblW, 38, 8);
      ctx.fill();
      ctx.fillStyle = '#070B13';
      ctx.font = `${exitBadgeText.length > 13 ? 13.5 : 15}px "${F.monoBold}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(exitBadgeText, lblX + lblW / 2, badgeY + 1);

      if (hitU > 0) {
        ctx.globalAlpha = hitU;
        ctx.fillStyle = '#F3F5F8';
        ctx.font = `13.5px "${F.sansSemi}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        let subBadge = '';
        if (isEarlyExit) {
          const rVal = Number(trade.rMultiple || 0);
          subBadge = isWin
            ? `CHỦ ĐỘNG CHỐT · +${Math.abs(rVal).toFixed(2)}R`
            : `CHỦ ĐỘNG THOÁT · ${rVal.toFixed(2)}R`;
        } else if (isStopOut) {
          const capUsd = Number(trade.subAccountCapUsd || 50);
          subBadge = `TRẦN VỐN $${Math.round(capUsd)} · ${Number(trade.rMultiple || -1).toFixed(2)}R`;
        } else if (!isWin && sl > 0) {
          const slipVal = Math.abs(sl - exit);
          subBadge = slipVal > 0.01
            ? `TRƯỢT ${formatPrice(slipVal, digits)} → ${Number(trade.rMultiple || 0).toFixed(2)}R`
            : `KHỚP SL · ${Number(trade.rMultiple || 0).toFixed(2)}R`;
        } else if (isWin) {
          subBadge = `CHỐT LỜI · +${Math.abs(Number(trade.rMultiple || 0)).toFixed(2)}R`;
        }
        if (subBadge) {
          ctx.fillText(subBadge, lblX + lblW / 2, badgeY + 25, lblW + 12);
        }
      }
      ctx.restore();
    }

    // Trục thời gian gọn dưới chân đồ thị
    const timeTicks = buildTimeTicks(trade, candles.length);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `15px "${F.monoReg}"`;
    for (const tk of timeTicks) {
      const tx = plotX + cPadL + tk.idx * step + step * 0.5;
      ctx.fillStyle = tk.idx <= state.doneCount ? '#B8C2D4' : '#556078';
      ctx.fillText(tk.label, tx, cardY + cardH - 64);
    }

    // Thanh Live R-Gauge kiến trúc ở đáy thẻ biểu đồ (-1.0R SL <--- 0R ---> +1.5R TP)
    const gX = cardX + 106;
    const gW = cardW - 212;
    const gY = cardY + cardH - 28;
    const minGaugeR = -1.0;
    const maxGaugeR = Math.max(1.5, Math.ceil((Math.abs(Number(trade.rMultiple || 1.2)) + 0.25) * 2) / 2);
    const toGaugeX = rVal => gX + ((clamp(rVal, minGaugeR, maxGaugeR) - minGaugeR) / (maxGaugeR - minGaugeR)) * gW;
    const zeroX = toGaugeX(0);
    const curGX = toGaugeX(state.liveR);

    ctx.textBaseline = 'middle';
    ctx.font = `12.5px "${F.monoBold}"`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#F28A95';
    ctx.fillText(isStopOut ? `-1.0R CAP` : '-1.0R SL', cardX + 30, gY);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#27D17F';
    ctx.fillText(`+${maxGaugeR.toFixed(1)}R`, cardX + cardW - 30, gY);

    ctx.fillStyle = 'rgba(243, 245, 248, 0.09)';
    ctx.beginPath();
    ctx.roundRect(gX, gY - 4, gW, 8, 4);
    ctx.fill();

    // Thanh màu động chạy từ 0R -> liveR
    const barCol = state.liveR >= 0 ? '#27D17F' : '#FF4D62';
    const bStart = Math.min(zeroX, curGX);
    const bLen = Math.max(2, Math.abs(curGX - zeroX));
    ctx.fillStyle = barCol;
    ctx.beginPath();
    ctx.roundRect(bStart, gY - 4, bLen, 8, 4);
    ctx.fill();

    // Vạch mốc 0R & điểm sáng liveR
    ctx.fillStyle = 'rgba(243, 245, 248, 0.55)';
    ctx.fillRect(zeroX - 1, gY - 8, 2, 16);
    ctx.save();
    ctx.shadowColor = barCol;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#F3F5F8';
    ctx.beginPath();
    ctx.arc(curGX, gY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore(); // end chart card

    // 3. Hàng 3 cột số liệu kiến trúc (số nhảy LIVE, tuyệt đối không spoil kết quả trước khi chốt lệnh!)
    const liveBal = state.hit && !shot.isColdOpen && typeof trade.balanceAfter === 'number'
      ? Number(trade.balanceAfter)
      : balanceBefore + state.liveUsd;
    const isNeutralUsd = !state.hit && Math.abs(state.liveUsd) < 0.05;
    const signedUsd = isNeutralUsd
      ? '$0.00'
      : `${state.liveUsd >= 0 ? '+' : '-'}$${Math.abs(state.liveUsd).toFixed(2)}`;
    const signedR = isNeutralUsd
      ? '0.00R'
      : `${state.liveR >= 0 ? '+' : ''}${state.liveR.toFixed(2)}R`;

    const orderPos = allTrades.findIndex(t => t.tradeNo === trade.tradeNo);
    const posLabel = meta.progressValue
      || `${String(orderPos >= 0 ? orderPos + 1 : Number(trade.tradeNo || 1)).padStart(2, '0')} / ${String(totalTradesInEp).padStart(2, '0')}`;

    const col1Label = state.hit
      ? (isWin
          ? 'CHỐT LỜI THÀNH CÔNG'
          : (isEarlyExit
              ? 'CHỦ ĐỘNG THOÁT SỚM'
              : (isStopOut ? 'CHẠM TRẦN VỐN TÁCH' : 'KHỚP CẮT LỖ CỨNG')))
      : 'BIẾN ĐỘNG TRỰC TIẾP';
    const col1Sub = !state.hit
      ? `${signedR}  ·  ĐANG CHẠY LỆNH`
      : (isEarlyExit
          ? (isWin
              ? `${signedR}  ·  CHỦ ĐỘNG CHỐT LỜI`
              : `${signedR}  ·  CỨU ${(1 - Math.abs(Number(trade.rMultiple || 0))).toFixed(2)}R`)
          : (isStopOut
              ? `${signedR}  ·  BẢO TOÀN VỐN CHÍNH`
              : `${signedR}  ·  ${isWin ? 'ĐÚNG KẾ HOẠCH' : 'KHÔNG DỜI SL'}`));
    const col3Sub = shot.isColdOpen
      ? (episodeNo === 1
          ? `CÒN ${Math.max(1, totalTradesInEp - 1)} LỆNH MỞ MÀN`
          : `TẬP ${String(episodeNo).padStart(2, '0')}  ·  ${totalTradesInEp} LỆNH THẬT`)
      : (state.hit ? formatHoldHuman(trade) : `KHUNG ${tfTag}  ·  ĐANG GIỮ LỆNH`);

    const initCap = Number(project.accountTimeline?.initialBalance || 1000.02);
    paintThreeColumnStats([
      {
        k: col1Label,
        v: signedUsd,
        s: col1Sub,
        col: isNeutralUsd ? '#F3F5F8' : (state.liveUsd >= 0 ? '#27D17F' : '#FF4D62')
      },
      {
        k: 'VỐN CÒN LẠI (MT5)',
        v: `$${formatUsd(liveBal)}`,
        s: shot.isColdOpen && Math.abs(balanceBefore - initCap) < 0.05
          ? `VỐN GỐC $${formatUsd(initCap)}`
          : `TRƯỚC LỆNH $${formatUsd(balanceBefore)}`,
        col: '#F3F5F8'
      },
      {
        k: `TIẾN ĐỘ TẬP ${String(episodeNo).padStart(2, '0')}`,
        v: posLabel,
        s: col3Sub,
        col: '#E8C167'
      }
    ]);

    // 4. Dòng câu hỏi mở / bài học nghiêng màu Champagne Gold (chỉ trượt lên rõ nét đúng nhịp chốt lệnh, không spoil mờ từ trước!)
    const quoteText = meta.quote || (shot.isColdOpen
      ? '“Kỷ luật cắt lỗ 43 giây — hay chuỗi 3 lệnh bão tin sẽ quét sạch lợi nhuận?”'
      : `“${meta.calloutText || 'Giữ nguyên kỷ luật cắt lỗ theo kế hoạch — minh bạch 100% lệnh thật MT5.'}”`);
    paintQuoteBlock(quoteText, hitU, (1 - hitU) * 12);

    ctx.restore();
    paintKaraokeFooter(globalTime, false);
  }

  function paintEquityScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const eqLayer = (shot.layers || []).find(l => l.type === 'live_equity');
    const eq = eqLayer?.equity || meta.equityData || {
      initialBalance: 1000.02,
      targetTrades: 100,
      series: [1000.02],
      results: [],
      totalR: 0,
      maxDdPct: 0
    };

    const introU = applyEasing(clamp(localTime / 0.36, 0, 1), 'out');
    const curveP = applyEasing(clamp((localTime - 0.35) / 4.4, 0, 1), 'out');
    const series = Array.isArray(eq.series) && eq.series.length ? eq.series : [eq.initialBalance || 1000];
    const initBal = Number(eq.initialBalance || series[0] || 1000);
    const finalBal = Number(series[series.length - 1] || initBal);
    const netTotal = finalBal - initBal;
    const isPos = netTotal >= 0;
    const totalR = Number(eq.totalR || 0);
    const maxDd = Number(eq.maxDdPct || 0);
    const doneTrades = Math.max(allTrades.length, series.length - 1);
    const targetTrades = Number(eq.targetTrades || 100);

    const epNetAll = typeof meta.episodeNet === 'number'
      ? Number(meta.episodeNet)
      : allTrades.reduce((s, t) => s + Number(t.netProfit || 0), 0);
    const isEpGreen = (typeof meta.episodeNet === 'number' || allTrades.length > 0) ? epNetAll >= 0 : isPos;
    paintBackdrop(globalTime, (isPos || isEpGreen) ? 'win' : 'loss', curveP);
    paintMasthead();

    ctx.save();
    ctx.globalAlpha = clamp(introU * 1.35, 0, 1);
    ctx.translate(0, (1 - introU) * 14);

    // 1. Tiêu đề Split-Serif
    const eyebrow = meta.kicker || `TỔNG KẾT TẬP ${String(episodeNo).padStart(2, '0')} · HÀNH TRÌNH ${targetTrades} LỆNH MT5`;
    const hParts = meta.headlineParts || ['Đứng vững ', 'sau bão tin.'];
    const subtitle = meta.subtitle || `Mới đi ${Math.round((doneTrades / targetTrades) * 100)}% chặng đường — Không dời cắt lỗ, không cháy tài khoản.`;

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#D6B36A';
    ctx.font = `16px "${F.sansSemi}"`;
    drawTracked(ctx, eyebrow.toUpperCase(), M, 134, 2.3, 'left');
    drawSplitSerifHeadline(ctx, M, 172, CW, hParts[0], hParts[1]);
    ctx.fillStyle = '#B8C2D4';
    ctx.font = `24px "${F.sansReg}"`;
    ctx.textAlign = 'left';
    ctx.fillText(subtitle, M, 270, CW);

    // 2. Thẻ Kính Tối Tổng Kết 2 Pha (Pha 1: Đường cong Equity + Bảng lệnh -> Pha 2: Bản đồ 100 lệnh + Bình chọn tương tác, XÓA SẠCH ĐỨNG HÌNH CHẾT!)
    const shotDur = Math.max(8, Number(shot.end || 0) - Number(shot.start || 0));
    const hasPhase2 = shotDur > 8.5;
    const phase2Start = hasPhase2 ? clamp(shotDur * 0.48, 5.0, Math.max(5.2, shotDur - 3.8)) : shotDur + 10;
    const p2U = hasPhase2 ? applyEasing(clamp((localTime - phase2Start) / 0.55, 0, 1), 'out') : 0;

    const cardX = M, cardY = 324, cardW = CW, cardH = 562;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 19, 31, 0.80)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 22);
    ctx.fill();
    ctx.strokeStyle = p2U > 0.3 ? 'rgba(214, 179, 106, 0.34)' : 'rgba(243, 245, 248, 0.14)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Tính trước chuỗi điểm Equity để dùng cho cả Phase 1 và 3 cột số liệu bên dưới
    const eqX = cardX + 46, eqY = cardY + 86, eqW = cardW - 122, eqH = 180;
    const sMin = Math.min(...series, initBal) - 18;
    const sMax = Math.max(...series, initBal) + 18;
    const toEqY = v => eqY + ((sMax - v) / Math.max(1, sMax - sMin)) * eqH;
    const baseLineY = toEqY(initBal);
    const pts = series.map((v, i) => ({
      x: eqX + (i / Math.max(1, series.length - 1)) * eqW,
      y: toEqY(v),
      v
    }));
    const segTotal = Math.max(1, pts.length - 1);
    const curSegF = curveP * segTotal;
    const drawPts = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (curSegF >= i) {
        drawPts.push(pts[i]);
      } else if (curSegF > i - 1) {
        const f = curSegF - (i - 1);
        drawPts.push({
          x: lerp(pts[i - 1].x, pts[i].x, f),
          y: lerp(pts[i - 1].y, pts[i].y, f),
          v: lerp(pts[i - 1].v, pts[i].v, f)
        });
        break;
      }
    }

    // === PHA 1: ĐƯỜNG CONG EQUITY + BẢNG LỆNH MT5 THẬT ===
    if (p2U < 0.99) {
      ctx.save();
      ctx.globalAlpha *= (1 - p2U);
      ctx.translate(0, -14 * p2U);

      // Header thẻ Equity
      const hdrY = cardY + 42;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F3F5F8';
      ctx.font = `24px "${F.sansBold}"`;
      ctx.fillText('ĐƯỜNG CONG VỐN THỰC (MT5)', cardX + 30, hdrY);

      const ddText = `MAX DD -${Math.abs(maxDd).toFixed(1)}%`;
      ctx.font = `14px "${F.monoBold}"`;
      const ddW = Math.ceil(ctx.measureText(ddText).width) + 28;
      ctx.fillStyle = isPos ? 'rgba(39, 209, 127, 0.14)' : 'rgba(255, 77, 98, 0.16)';
      ctx.strokeStyle = isPos ? '#27D17F' : '#FF4D62';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(cardX + cardW - ddW - 28, hdrY - 16, ddW, 32, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isPos ? '#27D17F' : '#FF4D62';
      ctx.textAlign = 'center';
      ctx.fillText(ddText, cardX + cardW - ddW / 2 - 28, hdrY + 1);

      // Đường vốn gốc đứt nét
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(214, 179, 106, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(eqX, baseLineY);
      ctx.lineTo(eqX + eqW, baseLineY);
      ctx.stroke();
      ctx.restore();

      const placeBaseRight = pts.length >= 6 && pts.at(-1).y > baseLineY + 26;
      ctx.textAlign = placeBaseRight ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#D6B36A';
      ctx.font = `13px "${F.monoReg}"`;
      ctx.fillText(
        `VỐN GỐC $${formatUsd(initBal)}`,
        placeBaseRight ? (eqX + eqW) : eqX,
        placeBaseRight ? (baseLineY - 7) : (pts.length >= 6 && pts[1] && Math.abs(pts[1].y - baseLineY) < 22 ? baseLineY - 22 : baseLineY - 6)
      );

      if (drawPts.length >= 2) {
        const areaPos = isPos || (drawPts.at(-1).v > drawPts.at(-2).v);
        const areaG = ctx.createLinearGradient(0, eqY, 0, eqY + eqH);
        areaG.addColorStop(0, areaPos ? 'rgba(39, 209, 127, 0.22)' : 'rgba(255, 77, 98, 0.20)');
        areaG.addColorStop(1, 'rgba(13, 19, 31, 0)');
        ctx.fillStyle = areaG;
        ctx.beginPath();
        ctx.moveTo(drawPts[0].x, eqY + eqH);
        drawPts.forEach(pt => ctx.lineTo(pt.x, pt.y));
        ctx.lineTo(drawPts[drawPts.length - 1].x, eqY + eqH);
        ctx.closePath();
        ctx.fill();

        for (let k = 1; k < drawPts.length; k++) {
          const p0 = drawPts[k - 1];
          const p1 = drawPts[k];
          const segUp = p1.v >= p0.v;
          const segCol = segUp ? '#27D17F' : '#FF4D62';
          ctx.save();
          ctx.strokeStyle = segCol;
          ctx.lineWidth = 3.2;
          ctx.shadowColor = segCol;
          ctx.shadowBlur = 12;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Khi đường cong có >= 11 mốc (Tập 4..100), tự động lọc các điểm uốn chiến lược cách nhau >= 96px để nhãn tuyệt đối không đè nhau!
      const labelIndices = new Set();
      if (pts.length < 11) {
        for (let i = 1; i < pts.length; i++) labelIndices.add(i);
      } else {
        labelIndices.add(1);
        labelIndices.add(pts.length - 1);
        let minIdx = 1;
        let maxIdx = 1;
        for (let i = 1; i < pts.length - 1; i++) {
          if (pts[i].v < pts[minIdx].v) minIdx = i;
          if (pts[i].v > pts[maxIdx].v) maxIdx = i;
        }
        const candidates = new Set([minIdx, maxIdx]);
        for (let i = 2; i < pts.length - 1; i++) {
          const prevDir = pts[i].v - pts[i - 1].v;
          const nextDir = pts[i + 1].v - pts[i].v;
          if ((prevDir < 0 && nextDir > 0) || (prevDir > 0 && nextDir < 0) || i % 3 === 0) {
            candidates.add(i);
          }
        }
        const sortedCands = [...candidates].sort((a, b) => a - b);
        for (const idxC of sortedCands) {
          const tooClose = [...labelIndices].some(existing => Math.abs(pts[existing].x - pts[idxC].x) < 96);
          if (!tooClose) labelIndices.add(idxC);
        }
      }

      for (let i = 0; i < pts.length; i++) {
        if (curSegF + 0.02 < i) break;
        const pt = pts[i];
        const isEnd = i === pts.length - 1;
        const nodeUp = i > 0 && pt.v >= pts[i - 1].v;
        ctx.fillStyle = i === 0 ? '#D6B36A' : (nodeUp ? '#27D17F' : '#FF4D62');
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isEnd ? 6.5 : (pts.length >= 12 ? 4.2 : 5), 0, Math.PI * 2);
        ctx.fill();
        if (i > 0 && labelIndices.has(i)) {
          ctx.fillStyle = nodeUp ? '#27D17F' : '#D6B36A';
          ctx.font = `${pts.length >= 9 ? 11 : 12}px "${F.monoBold}"`;
          ctx.textAlign = isEnd ? 'right' : 'center';
          ctx.textBaseline = 'bottom';
          const trNo = (series.length - 1 === allTrades.length && allTrades[i - 1]?.tradeNo)
            ? allTrades[i - 1].tradeNo
            : i;
          ctx.fillText(`#${String(trNo).padStart(3, '0')}`, isEnd ? pt.x + 8 : pt.x, pt.y - 10);

          ctx.fillStyle = '#F3F5F8';
          ctx.font = `${pts.length >= 9 ? 12.5 : 14}px "${F.monoBold}"`;
          ctx.textAlign = isEnd ? 'right' : 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(`$${formatUsd(pt.v)}`, isEnd ? pt.x + 24 : pt.x, pt.y + 12);
        }
      }

      const divY = cardY + 300;
      ctx.fillStyle = 'rgba(243, 245, 248, 0.12)';
      ctx.fillRect(cardX + 30, divY, cardW - 60, 1);

      const customRows = Array.isArray(meta.summaryRows) && meta.summaryRows.length ? meta.summaryRows.slice(0, 4) : null;
      const rows = customRows || allTrades.slice(0, 3);
      const isFourRows = rows.length >= 4;
      const rowH = isFourRows ? 35 : 42;
      const rowStartY = rows.length <= 2 ? divY + 32 : (isFourRows ? divY + 12 : divY + 16);
      const rowGap = rows.length <= 2 ? 58 : (isFourRows ? 42 : 50);
      rows.forEach((tr, idx) => {
        const rowY = rowStartY + idx * rowGap;
        const segTarget = customRows
          ? ((idx + 1) / Math.max(1, rows.length)) * segTotal * 0.72
          : ((series.length - 1 >= Number(tr.tradeNo || 0) && Number(tr.tradeNo || 0) > 0)
              ? (Number(tr.tradeNo) - 1)
              : idx);
        const rowReveal = applyEasing(clamp((curSegF - (customRows ? segTarget * 0.65 : segTarget + 0.72)) / 0.35, 0, 1), 'out');
        if (rowReveal <= 0.01) return;
        const win = Number(tr.netProfit || 0) >= 0;
        ctx.save();
        ctx.globalAlpha *= rowReveal;
        ctx.translate(0, (1 - rowReveal) * 8);
        ctx.fillStyle = 'rgba(243, 245, 248, 0.035)';
        ctx.beginPath();
        ctx.roundRect(cardX + 30, rowY, cardW - 60, rowH, 9);
        ctx.fill();

        const cyR = rowY + rowH / 2 + 1;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#D6B36A';
        ctx.font = `${isFourRows ? 13 : 14}px "${F.monoBold}"`;
        const tagStr = tr.tag || `#${String(tr.tradeNo).padStart(3, '0')}`;
        ctx.fillText(tagStr, cardX + 46, cyR);

        ctx.fillStyle = '#F3F5F8';
        ctx.font = `${isFourRows ? 14.5 : 16}px "${F.sansBold}"`;
        const titleStr = tr.title || `${tr.symbol} ${tr.side}`;
        ctx.fillText(titleStr, cardX + (tagStr.length > 5 ? 146 : 106), cyR);

        ctx.fillStyle = '#8F9BB3';
        ctx.font = `${isFourRows ? 13 : 14}px "${F.monoReg}"`;
        const reasonTxt = tr.detail || (
          tr.exitReason === 'BOT_EXIT'
            ? `${tr.waveTimeframe || 'MT5'}  ·  ${win ? 'CHỦ ĐỘNG CHỐT' : 'CHỦ ĐỘNG THOÁT'}`
            : (tr.exitReason === 'STOP_OUT'
                ? `${tr.waveTimeframe || 'MT5'}  ·  CHẠM TRẦN VỐN TÁCH`
                : `${tr.waveTimeframe || 'MT5'}  ·  ${win ? 'CHỐT LỜI TP' : 'KHỚP SL CỨNG'}`)
        );
        ctx.fillText(reasonTxt, cardX + 324, cyR, 340);

        ctx.textAlign = 'right';
        ctx.fillStyle = win ? '#27D17F' : '#FF4D62';
        ctx.font = `${isFourRows ? 15 : 16}px "${F.monoBold}"`;
        const pTxt = `${win ? '+' : '-'}$${Math.abs(Number(tr.netProfit || 0)).toFixed(2)}  (${Number(tr.rMultiple || 0) >= 0 ? '+' : ''}${Number(tr.rMultiple || 0).toFixed(2)}R)`;
        ctx.fillText(pTxt, cardX + cardW - 46, cyR);
        ctx.restore();
      });

      const progY = cardY + cardH - 34;
      const progW = cardW - 60;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#8F9BB3';
      ctx.font = `13px "${F.monoReg}"`;
      ctx.fillText(`TIẾN ĐỘ HÀNH TRÌNH: ${String(doneTrades).padStart(3, '0')} / ${targetTrades} LỆNH`, cardX + 30, progY - 8);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#E8C167';
      ctx.font = `13px "${F.monoBold}"`;
      ctx.fillText(`${((doneTrades / targetTrades) * 100).toFixed(0)}% HOÀN THÀNH`, cardX + cardW - 30, progY - 8);

      ctx.fillStyle = 'rgba(243, 245, 248, 0.10)';
      ctx.beginPath();
      ctx.roundRect(cardX + 30, progY, progW, 8, 4);
      ctx.fill();
      ctx.fillStyle = '#E8C167';
      ctx.beginPath();
      ctx.roundRect(cardX + 30, progY, Math.max(24, progW * (doneTrades / targetTrades) * curveP), 8, 4);
      ctx.fill();
      ctx.restore();
    }

    // === PHA 2: BẢN ĐỒ LƯỚI 100 LỆNH (20×5) + BÌNH CHỌN DỰ ĐOÁN TẬP TIẾP THEO ===
    if (p2U > 0.01) {
      const poll = meta.finalePoll || {};
      const nextNo = Number(poll.nextTradeNo || (doneTrades + 1));
      const nextPad = `#${String(nextNo).padStart(3, '0')}`;
      ctx.save();
      ctx.globalAlpha *= p2U;
      ctx.translate(0, (1 - p2U) * 16);

      // Header Pha 2
      const hdrY = cardY + 42;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F3F5F8';
      ctx.font = `23px "${F.sansBold}"`;
      ctx.fillText(`BẢN ĐỒ ${targetTrades} LỆNH THỰC CHIẾN`, cardX + 30, hdrY);

      const liveTag = poll.nextLabel || `LỆNH ${nextPad} ĐANG CHẠY · ?`;
      ctx.font = `13.5px "${F.monoBold}"`;
      const ltW = Math.ceil(ctx.measureText(liveTag).width) + 34;
      const pulseB = 0.55 + 0.45 * Math.sin(globalTime * 5.2);
      ctx.fillStyle = 'rgba(232, 193, 103, 0.14)';
      ctx.strokeStyle = `rgba(232, 193, 103, ${0.45 + 0.45 * pulseB})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(cardX + cardW - ltW - 28, hdrY - 16, ltW, 32, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E8C167';
      ctx.textAlign = 'center';
      ctx.fillText(liveTag, cardX + cardW - ltW / 2 - 28, hdrY + 1);

      // Lưới 20 cột × 5 hàng = 100 ô lệnh cực sắc nét
      const resultsArr = Array.isArray(eq.results) ? eq.results : [];
      const colsN = 20;
      const rowsN = 5;
      const cellS = 38;
      const cellGapX = 7;
      const cellGapY = 8;
      const gridTotalW = colsN * cellS + (colsN - 1) * cellGapX;
      const gx0 = cardX + Math.round((cardW - gridTotalW) / 2);
      const gy0 = cardY + 78;

      for (let idx = 0; idx < Math.min(100, targetTrades); idx++) {
        const col = idx % colsN;
        const row = Math.floor(idx / colsN);
        const cx = gx0 + col * (cellS + cellGapX);
        const cy = gy0 + row * (cellS + cellGapY);
        const res = resultsArr[idx];
        const isNext = idx === doneTrades;

        ctx.save();
        if (res === 'W') {
          ctx.fillStyle = 'rgba(16, 62, 42, 0.92)';
          ctx.strokeStyle = '#27D17F';
          ctx.lineWidth = 1.8;
        } else if (res === 'L') {
          ctx.fillStyle = 'rgba(64, 18, 28, 0.90)';
          ctx.strokeStyle = '#FF4D62';
          ctx.lineWidth = 1.4;
        } else if (isNext) {
          const glowN = 0.5 + 0.5 * Math.sin(globalTime * 6.0);
          ctx.fillStyle = `rgba(62, 46, 16, ${0.86 + 0.10 * glowN})`;
          ctx.strokeStyle = '#E8C167';
          ctx.lineWidth = 2.2;
        } else {
          ctx.fillStyle = 'rgba(243, 245, 248, 0.04)';
          ctx.strokeStyle = 'rgba(243, 245, 248, 0.11)';
          ctx.lineWidth = 1;
        }
        ctx.beginPath();
        ctx.roundRect(cx, cy, cellS, cellS, 7);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isNext) {
          ctx.fillStyle = '#FFE49E';
          ctx.font = `20px "${F.serifBold}"`;
          ctx.fillText('?', cx + cellS / 2, cy + cellS / 2 + 1);
        } else if (res === 'W' || res === 'L') {
          ctx.fillStyle = res === 'W' ? '#6EE7B7' : '#FF8A98';
          ctx.font = `14px "${F.monoBold}"`;
          ctx.fillText(String(idx + 1), cx + cellS / 2, cy + cellS / 2 + 0.5);
        } else {
          ctx.fillStyle = 'rgba(143, 155, 179, 0.36)';
          ctx.font = `11px "${F.monoReg}"`;
          ctx.fillText(String(idx + 1), cx + cellS / 2, cy + cellS / 2 + 0.5);
        }
        ctx.restore();
      }

      // Khung Bình Chọn 2 Lựa Chọn kích bình luận (A vs B)
      const pollTopY = gy0 + rowsN * (cellS + cellGapY) + 18;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#D6B36A';
      ctx.font = `13.5px "${F.sansSemi}"`;
      drawTracked(ctx, String(poll.title || `DỰ ĐOÁN CỦA BẠN CHO LỆNH ${nextPad}? · BÌNH LUẬN BÊN DƯỚI`).toUpperCase(), cardX + 30, pollTopY, 1.4, 'left');

      const optY = pollTopY + 28;
      const optW = Math.floor((cardW - 84) / 2);
      const optH = 98;
      const focusA = Math.sin(globalTime * 2.4) >= 0;
      const opts = [
        {
          key: 'A',
          title: poll.optionA || 'NỐI DÀI MẠCH XANH',
          sub: poll.subA || `Lệnh ${nextPad} tiếp tục chốt lời giữ đà`,
          col: '#27D17F',
          bg: 'rgba(39, 209, 127, 0.10)',
          active: focusA
        },
        {
          key: 'B',
          title: poll.optionB || 'QUAY LẠI CHẠM SL',
          sub: poll.subB || 'Thị trường đảo chiều kiểm định lại',
          col: '#FF4D62',
          bg: 'rgba(255, 77, 98, 0.10)',
          active: !focusA
        }
      ];

      opts.forEach((op, oi) => {
        const ox = cardX + 30 + oi * (optW + 24);
        ctx.save();
        ctx.fillStyle = op.bg;
        ctx.strokeStyle = op.active ? op.col : 'rgba(243, 245, 248, 0.16)';
        ctx.lineWidth = op.active ? 2.0 : 1.2;
        ctx.beginPath();
        ctx.roundRect(ox, optY, optW, optH, 14);
        ctx.fill();
        ctx.stroke();

        // Huy hiệu chữ cái A / B
        ctx.fillStyle = op.col;
        ctx.beginPath();
        ctx.arc(ox + 34, optY + optH / 2, 19, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#070B13';
        ctx.font = `20px "${F.sansBold}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(op.key, ox + 34, optY + optH / 2 + 1);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#F3F5F8';
        ctx.font = `18px "${F.sansBold}"`;
        ctx.fillText(op.title, ox + 66, optY + 34, optW - 82);
        ctx.fillStyle = '#A8B7CE';
        ctx.font = `14px "${F.sansReg}"`;
        ctx.fillText(op.sub, ox + 66, optY + 64, optW - 82);
        ctx.restore();
      });

      // Dải CTA theo dõi kênh & sao chép qua XM Copy Trading ở chân thẻ (gọn, không chèn QR)
      const ctaBarY = optY + optH + 18;
      ctx.fillStyle = 'rgba(232, 193, 103, 0.13)';
      ctx.strokeStyle = 'rgba(232, 193, 103, 0.48)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(cardX + 30, ctaBarY, cardW - 60, 40, 10);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#E8C167';
      ctx.font = `14px "${F.monoBold}"`;
      ctx.fillText(
        poll.ctaBar || 'THEO DÕI KÊNH  ·  SAO CHÉP QUA XM COPY TRADING (LINK Ở MÔ TẢ)',
        cardX + cardW / 2,
        ctaBarY + 21,
        cardW - 88
      );
      ctx.restore();
    }

    ctx.restore(); // end equity glass card

    // 3. Hàng 3 cột số liệu tổng kết (đồng bộ 100% đúng giá trị tại đầu đường cong Equity đang chạy!)
    const curShownBal = Number(drawPts[drawPts.length - 1]?.v ?? initBal);
    const curShownNet = curShownBal - initBal;
    const isNeutralTot = Math.abs(curShownNet) < 0.05;
    const isCumulative = doneTrades > allTrades.length;
    const epNet = typeof meta.episodeNet === 'number'
      ? Number(meta.episodeNet)
      : allTrades.reduce((s, t) => s + Number(t.netProfit || 0), 0);
    const epNetTxt = `${epNet >= 0 ? '+' : '-'}$${Math.abs(epNet).toFixed(2)}`;
    paintThreeColumnStats([
      {
        k: isCumulative ? 'TỔNG LŨY KẾ' : `TỔNG TẬP ${String(episodeNo).padStart(2, '0')}`,
        v: isNeutralTot ? '$0.00' : `${curShownNet >= 0 ? '+' : '-'}$${Math.abs(curShownNet).toFixed(2)}`,
        s: isCumulative
          ? `${totalR >= 0 ? '+' : ''}${totalR.toFixed(2)}R  ·  TẬP ${String(episodeNo).padStart(2, '0')} ${epNetTxt}`
          : `${totalR >= 0 ? '+' : ''}${totalR.toFixed(2)}R  ·  ${doneTrades} LỆNH ĐÓNG`,
        col: isNeutralTot ? '#F3F5F8' : (curShownNet >= 0 ? '#27D17F' : '#FF4D62')
      },
      {
        k: 'SỐ DƯ HIỆN TẠI',
        v: `$${formatUsd(curShownBal)}`,
        s: `MAX DD -${Math.abs(maxDd).toFixed(1)}%  ·  AN TOÀN`,
        col: '#F3F5F8'
      },
      {
        k: 'HÀNH TRÌNH MT5',
        v: `${String(doneTrades).padStart(2, '0')} / ${targetTrades}`,
        s: 'THEO DÕI TỚI LỆNH #100',
        col: '#E8C167'
      }
    ]);

    // 4. Câu hỏi tương tác khán giả Champagne Gold nghiêng (trượt hiện khớp pha 2!)
    const ctaStartLocal = hasPhase2 ? Math.max(3.6, phase2Start - 0.35) : Math.max(5.5, shotDur * 0.54);
    const ctaAlpha = applyEasing(clamp((localTime - ctaStartLocal) / 0.55, 0, 1), 'out');
    const ctaQuote = meta.ctaQuote || '“Gặp bão tin mạnh, bạn giữ kỷ luật giao dịch hay đứng ngoài né tin? Bình luận bên dưới!”';
    paintQuoteBlock(ctaQuote, ctaAlpha, (1 - ctaAlpha) * 12);

    ctx.restore();
    paintKaraokeFooter(globalTime, true);
  }

  return function paintMidnightFrame(globalTime) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, project.width, project.height);
    const scaleX = project.width / LOGICAL_W;
    const scaleY = project.height / LOGICAL_H;
    const uniform = Math.min(scaleX, scaleY);
    const offX = (project.width - LOGICAL_W * uniform) / 2;
    const offY = (project.height - LOGICAL_H * uniform) / 2;
    if (offX > 0 || offY > 0) {
      ctx.fillStyle = '#070B13';
      ctx.fillRect(0, 0, project.width, project.height);
    }
    ctx.translate(offX, offY);
    ctx.scale(uniform, uniform);

    const shotIdxFound = (project.shots || []).findIndex(s => globalTime >= s.start && globalTime < s.end);
    const shotIdx = shotIdxFound >= 0 ? shotIdxFound : Math.max(0, (project.shots || []).length - 1);
    const shot = project.shots[shotIdx];
    const localTime = shot ? Math.max(0, globalTime - shot.start) : 0;

    if (shot?.isColdOpen && shot?.midnightMeta?.hook) {
      paintCinemaHookScene(shot, localTime, globalTime);
      return canvas;
    }

    if (shot?.midnightMeta?.rapidRecap) {
      paintRapidRecapScene(shot, localTime, globalTime);
      return canvas;
    }

    const hasEquity = Boolean(
      shot?.layers?.some(l => l.type === 'live_equity') || shot?.midnightMeta?.equityData
    );
    const hasTrade = Boolean(
      shot?.layers?.some(l => l.type === 'live_candlestick' && l.trade) || shot?.midnightMeta?.tradeData
    );

    if (hasEquity && !hasTrade) {
      paintEquityScene(shot, localTime, globalTime);
    } else if (hasTrade) {
      paintTradeScene(shot, shotIdx, localTime, globalTime);
    } else {
      paintEquityScene(shot || {}, localTime, globalTime);
    }

    return canvas;
  };
}
