import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { applyEasing, clamp, lerp } from './motion-fx.mjs';

const LOGICAL_W = 1080;
const LOGICAL_H = 1350;

let storyFontsLoaded = false;
function ensureStoryFonts() {
  if (storyFontsLoaded) return;
  const winFonts = 'C:/Windows/Fonts';
  const map = {
    MS_Med: 'Montserrat-Medium.ttf',
    MS_Semi: 'Montserrat-SemiBold.ttf',
    MS_Bold: 'Montserrat-Bold.ttf',
    MS_Extra: 'Montserrat-ExtraBold.ttf',
    MS_MonoBold: 'consolab.ttf'
  };
  for (const [alias, file] of Object.entries(map)) {
    const full = path.join(winFonts, file);
    if (fs.existsSync(full)) {
      try { GlobalFonts.registerFromPath(full, alias); } catch { /* ignore */ }
    }
  }
  storyFontsLoaded = true;
}

const F = {
  med: 'MS_Med',
  semi: 'MS_Semi',
  bold: 'MS_Bold',
  extra: 'MS_Extra',
  mono: 'MS_MonoBold'
};

const PALETTE = {
  bg: '#07090D',
  white: '#F5F7FA',
  muted: '#8C98A9',
  watermark: '#6B7788',
  disclaimer: '#535E6E',
  gold: '#E5C16B',
  green: '#2DD4A0',
  red: '#F44E6B',
  pillBg: 'rgba(22, 27, 36, 0.94)',
  pillBorder: 'rgba(255, 255, 255, 0.09)'
};

function toneColor(tone) {
  if (tone === 'green') return PALETTE.green;
  if (tone === 'red') return PALETTE.red;
  if (tone === 'gold') return PALETTE.gold;
  return PALETTE.white;
}

function fmtVnUsd(n, decimals = 2) {
  const abs = Math.abs(Number(n || 0));
  const [intPart, decPart] = abs.toFixed(decimals).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimals > 0 ? `${grouped},${decPart}` : grouped;
}

function fmtUsdDot(n, decimals = 2) {
  return Math.abs(Number(n || 0)).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function normalizeTok(s) {
  return String(s || '').trim().replace(/^\*+|\*+$/g, '');
}

function classifySemanticColor(word) {
  const clean = String(word || '').trim();
  const low = clean.toLowerCase().replace(/[.,!?;:"'()…–—]/g, '');
  if (!low) return PALETTE.gold;
  if (/^\+\d|^\+\$/.test(clean)) return PALETTE.green;
  if (/^-\d|^-\$/.test(clean)) return PALETTE.red;
  if (['chốt', 'lời', 'xanh', 'thắng', 'lãi', 'bứt', 'phá', 'bật', 'dương', 'tăng', 'vọt', '50,08$', '52,24$', '44,58$', '88,88$', '2,89$', '5,92$', '8,87$', '1,13r', '37,5%', '38,5%', '40,6%', '893,32$'].includes(low)) {
    return PALETTE.green;
  }
  if (['cắt', 'lỗ', 'thua', 'đỏ', 'rũ', 'quét', 'âm', 'xả', 'tụt', 'sập', 'bẫy', 'sợ', 'cháy', '55$', '3,39$', '3,26$', '7,94$', '13', '6.000'].includes(low)) {
    return PALETTE.red;
  }
  return PALETTE.gold;
}

/**
 * Xây cụm phụ đề từ project.captions + project.words (1-2 dòng gọn, giữ nguyên cụm không cắt đôi từ ghép)
 */
function buildStoryCaptionCues(project) {
  const rawWords = Array.isArray(project.captionWords)
    ? project.captionWords
    : (Array.isArray(project.words) ? project.words : []);
  const captions = Array.isArray(project.captions) ? project.captions : [];
  const lead = Number(project.voice?.lead ?? project.voiceLead ?? 0);

  const wordTimeline = rawWords
    .map(w => ({
      word: normalizeTok(w.word),
      start: Number(w.start || 0) + lead,
      end: Number(w.end || 0) + lead
    }))
    .filter(w => w.word && !/^[—–\-]+$/.test(w.word));

  if (captions.length && wordTimeline.length) {
    const cues = [];
    let cursor = 0;
    for (const cap of captions) {
      const capToks = String(cap.text || '').trim().split(/\s+/).map(normalizeTok).filter(t => t && !/^[—–\-]+$/.test(t));
      if (!capToks.length) continue;
      const lineWords = [];
      for (let i = 0; i < capToks.length && cursor < wordTimeline.length; i++) {
        lineWords.push({ ...wordTimeline[cursor], word: capToks[i] });
        cursor++;
      }
      if (lineWords.length) cues.push(lineWords);
    }
    if (cursor < wordTimeline.length) {
      cues.push(wordTimeline.slice(cursor));
    }
    return cues;
  }

  if (captions.length) {
    return captions.map(c => {
      const toks = String(c.text || '').trim().split(/\s+/).map(normalizeTok).filter(t => t && !/^[—–\-]+$/.test(t));
      const dur = Math.max(0.1, Number(c.end || 0) - Number(c.start || 0));
      return toks.map((tok, i) => ({
        word: tok,
        start: Number(c.start || 0) + (i / Math.max(1, toks.length)) * dur,
        end: Number(c.start || 0) + ((i + 1) / Math.max(1, toks.length)) * dur
      }));
    }).filter(ch => ch.length > 0);
  }

  const cues = [];
  for (let i = 0; i < wordTimeline.length; i += 6) {
    cues.push(wordTimeline.slice(i, i + 6));
  }
  return cues;
}

function getShotTradeProgress(shot, localTime, globalTime, timeline) {
  const liveLayer = (shot.layers || []).find(l => l.type === 'live_candlestick' && l.trade);
  const trade = liveLayer?.trade || shot.midnightMeta?.tradeData || null;
  const story = shot.midnightMeta?.story || {};
  const shotDur = Math.max(4, Number(shot.end || 0) - Number(shot.start || 0));

  const drawFrom = typeof story.chartFromSec === 'number'
    ? story.chartFromSec
    : (shot.isColdOpen ? 0 : Math.min(0.45, Math.max(0.12, Number(liveLayer?.from ?? 0.25))));
  const defaultHit = typeof story.hitLocalSec === 'number'
    ? story.hitLocalSec
    : (liveLayer ? Math.max(drawFrom + 2.5, Number(liveLayer.from ?? 0.4) + Number(liveLayer.drawDuration ?? shotDur * 0.65)) : shotDur * 0.70);
  const hitLocal = clamp(defaultHit, drawFrom + 2.0, Math.max(drawFrom + 2.2, shotDur - 0.8));

  const rawP = clamp((localTime - drawFrom) / Math.max(0.8, hitLocal - drawFrom), 0, 1);
  // Mượt tự nhiên nhưng không đẩy quá sớm trước hitLocal
  const progress = rawP < 1 ? Math.pow(rawP, 1.06) : 1;

  let balanceBefore = Number(timeline?.initialBalance ?? 1000.02);
  if (trade && typeof trade.balanceAfter === 'number') {
    balanceBefore = Number((Number(trade.balanceAfter) - Number(trade.netProfit || 0)).toFixed(2));
  } else if (timeline?.events?.length) {
    for (const ev of timeline.events) {
      if (ev.time < Number(shot.start || 0) - 0.05) balanceBefore = Number(ev.balanceAfter);
    }
  }

  return { trade, progress, hitLocal, balanceBefore };
}

function evalTradeState(trade, progress) {
  const candles = Array.isArray(trade?.inTradeWave) && trade.inTradeWave.length >= 2
    ? trade.inTradeWave
    : (Array.isArray(trade?.wave) && trade.wave.length >= 2 ? trade.wave : []);
  const entry = Number(trade?.entryPrice || candles[0]?.o || 0);
  const exit = Number(trade?.exitPrice || candles.at(-1)?.c || entry);
  const net = Number(trade?.netProfit || 0);
  const rMult = Number(trade?.rMultiple || 0);
  const isBuy = String(trade?.side || 'BUY').toUpperCase() === 'BUY';

  if (!candles.length) {
    return { candles: [], doneCount: 0, partialFrac: 0, curPrice: lerp(entry, exit, progress), liveUsd: net * progress, liveR: rMult * progress, hit: progress >= 0.995 };
  }

  const total = candles.length;
  const exact = clamp(progress, 0, 1) * total;
  const doneCount = Math.min(total, Math.floor(exact));
  const partialFrac = doneCount < total ? exact - doneCount : 0;
  const hit = progress >= 0.995;

  let curPrice = entry;
  if (hit) {
    curPrice = exit;
  } else if (doneCount === 0) {
    curPrice = lerp(candles[0].o, candles[0].c, partialFrac);
  } else if (doneCount < total) {
    const c = candles[doneCount];
    curPrice = lerp(c.o, c.c, partialFrac);
  } else {
    curPrice = candles[total - 1].c;
  }

  const denom = Math.abs(exit - entry);
  let liveUsd = 0;
  let liveR = 0;
  if (hit) {
    liveUsd = net;
    liveR = rMult;
  } else if (denom > 1e-6) {
    const move = isBuy ? (curPrice - entry) : (entry - curPrice);
    const signFactor = (isBuy ? (exit - entry) : (entry - exit));
    const ratio = Math.abs(signFactor) > 1e-6 ? (move / signFactor) : progress;
    liveUsd = clamp(net * ratio, -Math.abs(net) * 1.6 - 10, Math.abs(net) * 1.6 + 10);
    liveR = clamp(rMult * ratio, -1.35, Math.max(1.5, Math.abs(rMult) * 1.5));
  } else {
    liveUsd = net * progress;
    liveR = rMult * progress;
  }

  return { candles, doneCount, partialFrac, curPrice, liveUsd, liveR, hit };
}

function resolveActiveBeat(beats, localTime, fallback) {
  if (!Array.isArray(beats) || !beats.length) {
    return { beat: fallback, beatElapsed: localTime };
  }
  let chosen = beats[0];
  for (const b of beats) {
    if (localTime >= Number(b.atSec ?? 0)) {
      chosen = b;
    }
  }
  return { beat: chosen, beatElapsed: Math.max(0, localTime - Number(chosen.atSec ?? 0)) };
}

export async function createMidnightStoryPainter(project) {
  ensureStoryFonts();
  const canvas = createCanvas(project.width || LOGICAL_W, project.height || LOGICAL_H);
  const ctx = canvas.getContext('2d');

  const captionCues = buildStoryCaptionCues(project);
  const totalDur = Math.max(0.1, Number(project.rangeEnd || project.totalDuration || 1));
  const brandWatermark = 'Trading · Hành Trình 100 Lệnh MT5';
  const disclaimerText = 'Dữ liệu thật MT5 · Không phải lời khuyên đầu tư';
  const M = 76;
  const CW = LOGICAL_W - M * 2; // 928px

  function paintBackdrop(globalTime, mood = 'gold', pulse = 0) {
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle ambient radial spotlight behind visual center
    const gx = LOGICAL_W * 0.5 + Math.sin(globalTime * 0.45) * 24;
    const gy = LOGICAL_H * 0.47;
    const rad = ctx.createRadialGradient(gx, gy, 30, gx, gy, 540);
    if (mood === 'green') {
      rad.addColorStop(0, `rgba(45, 212, 160, ${0.13 + 0.06 * pulse})`);
      rad.addColorStop(0.55, `rgba(22, 110, 84, ${0.05 + 0.03 * pulse})`);
    } else if (mood === 'red') {
      rad.addColorStop(0, `rgba(244, 78, 107, ${0.14 + 0.06 * pulse})`);
      rad.addColorStop(0.55, `rgba(128, 30, 50, ${0.05 + 0.03 * pulse})`);
    } else {
      rad.addColorStop(0, `rgba(229, 193, 107, ${0.12 + 0.05 * pulse})`);
      rad.addColorStop(0.55, `rgba(118, 92, 42, ${0.04 + 0.02 * pulse})`);
    }
    rad.addColorStop(1, 'rgba(7, 9, 13, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle faint floating dust specks (same understated depth as reference video)
    const dots = [
      [150, 290, 0.16], [910, 240, 0.14], [230, 990, 0.12],
      [940, 960, 0.15], [110, 680, 0.10], [975, 590, 0.12]
    ];
    for (const [dx, dy, a] of dots) {
      ctx.fillStyle = `rgba(245, 247, 250, ${a})`;
      ctx.beginPath();
      ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Top ultra-thin gold progress hairline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, 0, LOGICAL_W, 4);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(0, 0, LOGICAL_W * clamp(globalTime / totalDur, 0, 1), 4);
  }

  /**
   * Layer 1: Giant Centered 2-Line Headline (changes dynamically per beat!)
   */
  function paintStoryHeader(line1, line2, accent = 'gold', subLine = '', beatElapsed = 1, isFrameZero = false) {
    const u = isFrameZero ? 1 : applyEasing(clamp(beatElapsed / 0.24, 0, 1), 'out');
    ctx.save();
    ctx.globalAlpha = u;
    ctx.translate(0, (1 - u) * 14);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Auto-fit headline font size up to 62px
    let hSize = 62;
    while (hSize > 44) {
      ctx.font = `${hSize}px "${F.extra}"`;
      if (ctx.measureText(line1 || '').width <= CW && ctx.measureText(line2 || '').width <= CW) break;
      hSize -= 2;
    }

    const topY = subLine ? 88 : 104;
    ctx.font = `${hSize}px "${F.extra}"`;
    ctx.fillStyle = PALETTE.white;
    ctx.fillText(line1 || '', LOGICAL_W / 2, topY);

    if (line2) {
      ctx.fillStyle = toneColor(accent);
      ctx.fillText(line2, LOGICAL_W / 2, topY + Math.round(hSize * 1.18));
    }

    if (subLine) {
      ctx.fillStyle = PALETTE.muted;
      let sSize = 27;
      ctx.font = `${sSize}px "${F.med}"`;
      while (sSize > 21 && ctx.measureText(subLine).width > CW) {
        sSize -= 1;
        ctx.font = `${sSize}px "${F.med}"`;
      }
      ctx.fillText(subLine, LOGICAL_W / 2, topY + Math.round(hSize * 2.38) + 12);
    }
    ctx.restore();
  }

  /**
   * Floating top-right stage pill (like "• #23 · GOLD M5")
   */
  function paintStageTag(text, tone = 'gold', y = 266, alpha = 1) {
    if (!text || alpha <= 0.01) return;
    const col = toneColor(tone);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `22px "${F.bold}"`;
    const tw = ctx.measureText(text).width;
    const pw = Math.ceil(tw) + 56;
    const ph = 42;
    const px = LOGICAL_W - M - pw;

    ctx.fillStyle = 'rgba(16, 22, 32, 0.90)';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(px, y, pw, ph, 21);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(px + 22, y + ph / 2, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = PALETTE.white;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px + 36, y + ph / 2 + 1);
    ctx.restore();
  }

  /**
   * Account Health Bar ("VỐN MT5  $887,77  +$50,08")
   */
  function paintHealthBar({ y = 946, label = 'VỐN MT5', valText = '$837,69', deltaText = '', tone = 'gold', pct = 84, alpha = 1 }) {
    if (alpha <= 0.01) return;
    const col = toneColor(tone);
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `24px "${F.bold}"`;
    ctx.fillText(label.toUpperCase(), M, y);

    ctx.textAlign = 'right';
    let rightX = LOGICAL_W - M;
    if (deltaText) {
      ctx.fillStyle = col;
      ctx.font = `24px "${F.bold}"`;
      ctx.fillText(deltaText, rightX, y);
      rightX -= ctx.measureText(deltaText).width + 16;
    }
    ctx.fillStyle = col;
    ctx.font = `35px "${F.extra}"`;
    ctx.fillText(valText, rightX, y);

    const barY = y + 18;
    const barH = 22;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.beginPath();
    ctx.roundRect(M, barY, CW, barH, 11);
    ctx.fill();

    const fillW = Math.max(24, CW * clamp(pct / 100, 0.06, 1));
    ctx.shadowColor = col;
    ctx.shadowBlur = 18;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect(M, barY, fillW, barH, 11);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();
  }

  /**
   * Layer 3: Subtle Watermark + Bold Readable Karaoke Subtitle Pill + Tiny Disclaimer
   */
  function paintBottomDock(globalTime) {
    // 1. Subtle watermark right above subtitle pill
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = PALETTE.watermark;
    ctx.font = `22px "${F.semi}"`;
    ctx.fillText(brandWatermark, LOGICAL_W / 2, 1146);

    // 2. Active Karaoke Cue Pill (1-2 clean lines, bold 32px, semantic word highlight)
    const activeCue = captionCues.find(
      ch => globalTime >= ch[0].start - 0.05 && globalTime <= ch[ch.length - 1].end + 0.28
    );

    if (activeCue && activeCue.length > 0) {
      let activeIdx = -1;
      for (let i = 0; i < activeCue.length; i++) {
        if (globalTime >= activeCue[i].start - 0.03) activeIdx = i;
      }
      if (activeIdx >= 0 && globalTime > activeCue[activeIdx].end + 0.30) activeIdx = -1;

      ctx.font = `32px "${F.bold}"`;
      const gap = 11;
      const maxLineW = CW - 76;

      // Wrap cue cleanly into 1 or 2 balanced lines
      const lines = [];
      let curLine = [];
      let curW = 0;
      for (let i = 0; i < activeCue.length; i++) {
        const wObj = activeCue[i];
        const ww = ctx.measureText(wObj.word).width;
        if (curLine.length > 0 && curW + gap + ww > maxLineW) {
          lines.push({ items: curLine, width: curW });
          curLine = [{ ...wObj, width: ww, origIdx: i }];
          curW = ww;
        } else {
          curW = curLine.length > 0 ? (curW + gap + ww) : ww;
          curLine.push({ ...wObj, width: ww, origIdx: i });
        }
      }
      if (curLine.length) lines.push({ items: curLine, width: curW });

      const widest = Math.max(...lines.map(l => l.width));
      const pillW = Math.min(CW, Math.max(260, Math.ceil(widest) + 68));
      const lineH = 44;
      const pillH = lines.length === 1 ? 76 : (lines.length * lineH + 34);
      const pillCenterY = 1212;
      const pillTop = pillCenterY - pillH / 2;

      ctx.fillStyle = PALETTE.pillBg;
      ctx.strokeStyle = PALETTE.pillBorder;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(LOGICAL_W / 2 - pillW / 2, pillTop, pillW, pillH, 20);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const firstLineY = pillCenterY - ((lines.length - 1) * lineH) / 2;

      lines.forEach((ln, li) => {
        const ly = firstLineY + li * lineH;
        let cx = LOGICAL_W / 2 - ln.width / 2;
        for (const it of ln.items) {
          const isNow = it.origIdx === activeIdx;
          const isPast = activeIdx >= 0 ? it.origIdx < activeIdx : globalTime > it.end;
          const semCol = classifySemanticColor(it.word);

          if (isNow) {
            ctx.save();
            ctx.shadowColor = semCol;
            ctx.shadowBlur = 12;
            ctx.fillStyle = semCol;
            ctx.fillText(it.word, cx, ly);
            ctx.shadowBlur = 0;
            ctx.fillRect(cx, ly + 20, it.width, 3);
            ctx.restore();
          } else {
            const keepCol = isPast && semCol !== PALETTE.gold && /[0-9]/.test(it.word);
            ctx.fillStyle = isPast ? (keepCol ? semCol : PALETTE.white) : 'rgba(245, 247, 250, 0.48)';
            ctx.fillText(it.word, cx, ly);
          }
          cx += it.width + gap;
        }
      });
    }

    // 3. Tiny muted disclaimer below subtitle
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = PALETTE.disclaimer;
    ctx.font = `18px "${F.med}"`;
    ctx.fillText(disclaimerText, LOGICAL_W / 2, LOGICAL_H - 42);
    ctx.restore();
  }

  /**
   * SCENE 1: HOOK (5 Floating Color Chips + Giant Mystery Focal Box + Account HP Bar)
   */
  function paintHookStoryScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const hook = meta.hook || {};
    const story = meta.story || {};
    const fallbackBeat = {
      line1: (meta.headlineParts?.[0] || 'Bỏ cuộc ở lệnh 19,').trim(),
      line2: (meta.headlineParts?.[1] || 'bạn mất gì?').trim(),
      accent: 'gold',
      mood: 'gold'
    };
    const { beat, beatElapsed } = resolveActiveBeat(story.beats, localTime, fallbackBeat);

    paintBackdrop(globalTime, beat.mood || 'gold', 0.25 + 0.25 * Math.sin(globalTime * 2.5));
    paintStoryHeader(beat.line1, beat.line2, beat.accent || 'gold', beat.subLine || '', beatElapsed, localTime < 0.08);

    // 1. 5 Floating Color-Coded Trade Chips
    const items = Array.isArray(hook.streakItems) && hook.streakItems.length ? hook.streakItems : [];
    const n = items.length || 5;
    const gap = 14;
    const cW = Math.floor((CW - gap * (n - 1)) / n);
    const cH = 148;
    const rowY = 398;

    items.forEach((it, idx) => {
      // Zero-Blank Frame 0: first 3 visible immediately, #23 & #24 pop quickly in 0.45s
      const delay = idx < 3 ? 0 : (idx - 2) * 0.14;
      const u = idx < 3 ? 1 : applyEasing(clamp((localTime - delay) / 0.24, 0, 1), 'out');
      const pnlStr = String(it.pnl || '').trim();
      const isWin = pnlStr.startsWith('+');
      const isMys = pnlStr.includes('?');
      const ix = M + idx * (cW + gap);

      ctx.save();
      ctx.globalAlpha = u;
      const cx = ix + cW / 2;
      const cy = rowY + cH / 2;
      ctx.translate(cx, cy + (1 - u) * 14);
      const scale = isMys ? (1.06 + 0.015 * Math.sin(globalTime * 4.5)) : 1;
      ctx.scale(scale, scale);

      if (isMys) {
        ctx.shadowColor = 'rgba(229, 193, 107, 0.32)';
        ctx.shadowBlur = 28;
      }
      ctx.fillStyle = isWin
        ? 'rgba(45, 212, 160, 0.10)'
        : (isMys ? 'rgba(229, 193, 107, 0.17)' : 'rgba(244, 78, 107, 0.10)');
      ctx.strokeStyle = isWin
        ? 'rgba(45, 212, 160, 0.58)'
        : (isMys ? PALETTE.gold : 'rgba(244, 78, 107, 0.50)');
      ctx.lineWidth = isMys ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.roundRect(-cW / 2, -cH / 2, cW, cH, 18);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isMys ? PALETTE.gold : PALETTE.muted;
      ctx.font = `18px "${F.mono}"`;
      ctx.fillText(String(it.no || '').replace('#0', '#'), 0, -cH / 2 + 20);

      ctx.fillStyle = isMys ? PALETTE.gold : PALETTE.white;
      ctx.font = `24px "${F.extra}"`;
      ctx.fillText(it.sym || '', 0, -cH / 2 + 52);

      ctx.fillStyle = isWin ? PALETTE.green : (isMys ? PALETTE.gold : PALETTE.red);
      ctx.font = `26px "${F.extra}"`;
      ctx.fillText(pnlStr, 0, -cH / 2 + 94, cW - 14);
      ctx.restore();
    });

    // 2. Hero Mystery Focal Card (#23 Gold -36 giá)
    const boxY = 584;
    const boxH = 224;
    const mysU = applyEasing(clamp((localTime - 0.18) / 0.36, 0, 1), 'out');
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * mysU;
    ctx.translate(0, (1 - mysU) * 10);

    const mg = ctx.createLinearGradient(M, boxY, M + CW, boxY + boxH);
    mg.addColorStop(0, 'rgba(229, 193, 107, 0.13)');
    mg.addColorStop(1, 'rgba(45, 212, 160, 0.08)');
    ctx.fillStyle = mg;
    ctx.strokeStyle = 'rgba(229, 193, 107, 0.52)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(M, boxY, CW, boxH, 26);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `22px "${F.bold}"`;
    ctx.fillText(String(story.heroTag || 'LỆNH #23 · BÁN VÀNG').toUpperCase(), M + 40, boxY + 36);

    ctx.fillStyle = PALETTE.white;
    ctx.font = `50px "${F.extra}"`;
    ctx.fillText(story.heroTitle || 'Rơi thẳng -36 giá', M + 40, boxY + 76);

    ctx.fillStyle = toneColor(story.heroSubTone || 'green');
    ctx.font = `26px "${F.semi}"`;
    ctx.fillText(story.heroSub || 'Có gỡ sạch cú sốc Tập 4?', M + 40, boxY + 148);

    // Glowing right "?" badge
    const qS = 148;
    const qX = M + CW - qS - 40;
    const qY = boxY + (boxH - qS) / 2;
    ctx.fillStyle = 'rgba(7, 9, 13, 0.76)';
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(qX, qY, qS, qS, 28);
    ctx.fill();
    ctx.stroke();

    const qPulse = 0.8 + 0.2 * Math.sin(globalTime * 5.2);
    ctx.shadowColor = PALETTE.gold;
    ctx.shadowBlur = 24 * qPulse;
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `92px "${F.extra}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', qX + qS / 2, qY + qS / 2 + 4);
    ctx.shadowBlur = 0;
    ctx.restore();

    // 3. Account Health Bar
    paintHealthBar({
      y: 868,
      label: story.hpLabel || 'TÀI KHOẢN MT5',
      valText: story.hpValue || '$835 → ???',
      tone: 'gold',
      pct: Number(story.hpPct ?? 83.5)
    });

    paintBottomDock(globalTime);
  }

  /**
   * SCENE 2: RAPID RECAP (3 Giant Horizontal Color Bars + Live Account HP Bar)
   */
  function paintRapidStoryScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const rr = meta.rapidRecap || {};
    const story = meta.story || {};
    const items = Array.isArray(rr.items) ? rr.items.slice(0, 4) : [];
    const shotDur = Math.max(4, Number(shot.end || 0) - Number(shot.start || 0));

    const fallbackBeat = {
      line1: (meta.headlineParts?.[0] || 'Ba lệnh giằng co').trim(),
      line2: (meta.headlineParts?.[1] || 'thử thách thần kinh').trim(),
      accent: 'red',
      mood: 'red'
    };
    const { beat, beatElapsed } = resolveActiveBeat(story.beats, localTime, fallbackBeat);

    // Live running balance across revealed items
    const startBal = Number(rr.startBalance ?? 838.42);
    let shownNet = 0;
    const rows = items.map((it, idx) => {
      const atSec = typeof it.atSec === 'number' ? it.atSec : (1.5 + idx * ((shotDur - 3) / Math.max(1, items.length)));
      const u = applyEasing(clamp((localTime - atSec) / 0.38, 0, 1), 'out');
      const isCurrent = localTime >= atSec && (idx === items.length - 1 || localTime < (items[idx + 1]?.atSec ?? 999));
      shownNet += Number(it.netProfit || 0) * u;
      return { it, u, isCurrent };
    });
    const liveBal = startBal + shownNet;
    const ddPct = ((liveBal - 1000.02) / 1000.02) * 100;

    paintBackdrop(globalTime, beat.mood || (shownNet >= 0 ? 'green' : 'red'), 0.35);
    paintStoryHeader(beat.line1, beat.line2, beat.accent || 'red', beat.subLine || '', beatElapsed);

    // Giant Horizontal Bars (vertically centered cleanly whether 2 or 3 trades!)
    const barH = items.length <= 2 ? 142 : 124;
    const barGap = items.length <= 2 ? 32 : 24;
    const totBarsH = items.length * barH + Math.max(0, items.length - 1) * barGap;
    const startY = Math.round(370 + (454 - totBarsH) / 2);

    rows.forEach(({ it, u, isCurrent }, idx) => {
      if (u <= 0.01) return;
      const by = startY + idx * (barH + barGap);
      const win = Number(it.netProfit || 0) >= 0;
      const col = win ? PALETTE.green : PALETTE.red;

      ctx.save();
      ctx.globalAlpha = u;
      ctx.translate((1 - u) * 34, 0);

      const g = ctx.createLinearGradient(M, by, M + CW, by);
      g.addColorStop(0, win ? 'rgba(45, 212, 160, 0.16)' : 'rgba(244, 78, 107, 0.15)');
      g.addColorStop(1, win ? 'rgba(45, 212, 160, 0.03)' : 'rgba(244, 78, 107, 0.03)');
      ctx.fillStyle = g;
      ctx.strokeStyle = isCurrent ? col : (win ? 'rgba(45, 212, 160, 0.45)' : 'rgba(244, 78, 107, 0.42)');
      ctx.lineWidth = isCurrent ? 2.6 : 1.8;
      if (isCurrent) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 18;
      }
      ctx.beginPath();
      ctx.roundRect(M, by, CW, barH, 20);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Number circle badge
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(M + 62, by + barH / 2, 29, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.bg;
      ctx.font = `24px "${F.extra}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(it.tradeNo || idx + 1), M + 62, by + barH / 2 + 1);

      // Symbol + concise short note
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.white;
      ctx.font = `34px "${F.extra}"`;
      ctx.fillText(`${it.displaySymbol || it.symbol} ${String(it.side || '').toUpperCase()}`, M + 114, by + 26);

      ctx.fillStyle = PALETTE.muted;
      ctx.font = `22px "${F.semi}"`;
      ctx.fillText(it.shortNote || it.note || '', M + 114, by + 72, 520);

      // Giant right P&L
      const netVal = Number(it.netProfit || 0);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.font = `42px "${F.extra}"`;
      ctx.fillText(`${netVal >= 0 ? '+' : '-'}$${fmtUsdDot(netVal)}`, M + CW - 34, by + barH / 2 + 1);

      ctx.restore();
    });

    // Live Account Health Bar
    paintHealthBar({
      y: 882,
      label: 'VỐN MT5 HIỆN TẠI',
      valText: `$${fmtVnUsd(liveBal)}`,
      deltaText: `${ddPct >= 0 ? '+' : ''}${ddPct.toFixed(1).replace('.', ',')}%`,
      tone: liveBal >= startBal ? 'green' : 'red',
      pct: (liveBal / 1000.02) * 100
    });

    paintBottomDock(globalTime);
  }

  /**
   * SCENE 2B: PSYCHOLOGY / STRATEGY CONCEPT CARDS (3 Giant Scannable Visual Cards + Bottom Rule Bar)
   */
  function paintConceptStoryScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const story = meta.story || {};
    const cards = Array.isArray(story.conceptCards) ? story.conceptCards.slice(0, 3) : [];
    const shotDur = Math.max(4, Number(shot.end || 0) - Number(shot.start || 0));

    const fallbackBeat = {
      line1: (meta.headlineParts?.[0] || 'Hai cái bẫy tâm lý').trim(),
      line2: (meta.headlineParts?.[1] || 'sau lệnh thua lớn').trim(),
      accent: 'gold',
      mood: 'gold'
    };
    const { beat, beatElapsed } = resolveActiveBeat(story.beats, localTime, fallbackBeat);

    paintBackdrop(globalTime, beat.mood || 'gold', 0.32);
    paintStoryHeader(beat.line1, beat.line2, beat.accent || 'gold', beat.subLine || '', beatElapsed);

    const barH = cards.length <= 2 ? 148 : 132;
    const barGap = cards.length <= 2 ? 32 : 24;
    const totBarsH = cards.length * barH + Math.max(0, cards.length - 1) * barGap;
    const startY = Math.round(378 + (454 - totBarsH) / 2);

    cards.forEach((card, idx) => {
      const atSec = typeof card.atSec === 'number'
        ? card.atSec
        : (idx === 0 ? 0.35 : 0.35 + idx * ((shotDur - 3) / Math.max(1, cards.length)));
      const u = applyEasing(clamp((localTime - atSec) / 0.38, 0, 1), 'out');
      if (u <= 0.01) return;

      const nextAt = cards[idx + 1]?.atSec ?? (typeof story.ruleAtSec === 'number' ? story.ruleAtSec : 999);
      const isCurrent = localTime >= atSec && localTime < nextAt;
      const tone = card.tone || 'gold';
      const col = toneColor(tone);
      const by = startY + idx * (barH + barGap);

      ctx.save();
      ctx.globalAlpha = u * (isCurrent || localTime >= (story.ruleAtSec ?? 999) ? 1 : 0.72);
      ctx.translate((1 - u) * 32, 0);

      const g = ctx.createLinearGradient(M, by, M + CW, by);
      if (tone === 'green') {
        g.addColorStop(0, 'rgba(45, 212, 160, 0.17)');
        g.addColorStop(1, 'rgba(45, 212, 160, 0.04)');
      } else if (tone === 'red') {
        g.addColorStop(0, 'rgba(244, 78, 107, 0.16)');
        g.addColorStop(1, 'rgba(244, 78, 107, 0.04)');
      } else {
        g.addColorStop(0, 'rgba(229, 193, 107, 0.16)');
        g.addColorStop(1, 'rgba(229, 193, 107, 0.04)');
      }
      ctx.fillStyle = g;
      ctx.strokeStyle = isCurrent
        ? col
        : (tone === 'green' ? 'rgba(45, 212, 160, 0.45)' : (tone === 'red' ? 'rgba(244, 78, 107, 0.44)' : 'rgba(229, 193, 107, 0.44)'));
      ctx.lineWidth = isCurrent ? 2.8 : 1.8;
      if (isCurrent) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 20;
      }
      ctx.beginPath();
      ctx.roundRect(M, by, CW, barH, 22);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Left circle icon/number badge
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(M + 60, by + barH / 2, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.bg;
      ctx.font = `24px "${F.extra}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(card.num || `0${idx + 1}`), M + 60, by + barH / 2 + 1);

      // Right status pill (fixed clean width so title/sub never collide)
      const badgeText = String(card.badge || '').trim();
      const pillW = badgeText ? 176 : 0;
      const maxTextW = CW - 134 - (pillW ? pillW + 28 : 24);
      if (badgeText) {
        const px = M + CW - pillW - 24;
        const py = by + Math.round((barH - 46) / 2);
        ctx.fillStyle = isCurrent ? col : 'rgba(255, 255, 255, 0.06)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, 46, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isCurrent ? PALETTE.bg : col;
        ctx.font = `19px "${F.extra}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, px + pillW / 2, py + 24, pillW - 16);
      }

      // Big legible title + 1-line punchy subtitle
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.white;
      ctx.font = `32px "${F.extra}"`;
      ctx.fillText(String(card.title || ''), M + 112, by + 26, maxTextW);

      if (card.sub) {
        ctx.fillStyle = PALETTE.muted;
        ctx.font = `22px "${F.semi}"`;
        ctx.fillText(String(card.sub), M + 112, by + 74, maxTextW);
      }

      ctx.restore();
    });

    // Bottom Golden Psychology Rule Pill
    if (story.ruleBar) {
      const ruleAt = typeof story.ruleAtSec === 'number' ? story.ruleAtSec : 0.4;
      const ruleU = applyEasing(clamp((localTime - ruleAt) / 0.42, 0, 1), 'out');
      if (ruleU > 0.01) {
        const ry = 880;
        const rh = 76;
        const pulse = localTime >= ruleAt ? (0.72 + 0.28 * Math.sin(globalTime * 4.5)) : 0.6;
        ctx.save();
        ctx.globalAlpha = ruleU;
        ctx.translate(0, (1 - ruleU) * 14);
        ctx.fillStyle = 'rgba(229, 193, 107, 0.13)';
        ctx.strokeStyle = `rgba(229, 193, 107, ${0.46 + 0.42 * pulse})`;
        ctx.lineWidth = 2.2;
        ctx.shadowColor = 'rgba(229, 193, 107, 0.28)';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.roundRect(M, ry, CW, rh, 18);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.fillStyle = PALETTE.gold;
        ctx.font = `23px "${F.extra}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(story.ruleBar), LOGICAL_W / 2, ry + rh / 2 + 1, CW - 44);
        ctx.restore();
      }
    }

    paintBottomDock(globalTime);
  }

  /**
   * SCENE 3 & 4: HERO TRADE CANDLESTICKS (Floating Real MT5 Candles + Dim & Spotlight + Dynamic Beats + Live HP Bar)
   */
  function paintTradeStoryScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const story = meta.story || {};
    const { trade, progress, hitLocal, balanceBefore } = getShotTradeProgress(shot, localTime, globalTime, project.accountTimeline);
    const state = evalTradeState(trade, progress);
    const isWin = Number(trade?.netProfit || 0) >= 0;
    const hitElapsed = state.hit ? Math.max(0, localTime - hitLocal) : 0;
    const hitU = state.hit ? applyEasing(clamp(hitElapsed / 0.35, 0, 1), 'out') : 0;

    const fallbackBeat = {
      line1: (meta.headlineParts?.[0] || `${trade?.symbol || 'MT5'}`).trim(),
      line2: (meta.headlineParts?.[1] || '').trim(),
      accent: isWin ? 'green' : 'red',
      mood: isWin ? 'green' : 'red'
    };
    const { beat, beatElapsed } = resolveActiveBeat(story.beats, localTime, fallbackBeat);

    paintBackdrop(globalTime, beat.mood || (state.hit ? (isWin ? 'green' : 'red') : 'gold'), state.hit ? Math.exp(-hitElapsed * 2.2) : 0.25);
    paintStoryHeader(beat.line1, beat.line2, beat.accent || 'gold', beat.subLine || '', beatElapsed);

    // Top-right stage tag (can flip cleanly on beat!)
    const tagTxt = beat.stageTag || story.stageTag || `#${trade?.tradeNo || ''} · ${trade?.waveTimeframe || 'M5'}`;
    const tagTone = beat.stageTagTone || beat.accent || 'gold';
    paintStageTag(tagTxt, tagTone, 278, 1);

    // Floating Candlestick Plot Area (NO box frame, NO tiny axis numbers!)
    const candles = state.candles;
    const showHp = beat.showHpBar ?? story.showHpBar ?? state.hit;
    const plotX = M + 16;
    const plotW = CW - 32;
    const plotY = 368;
    const plotH = showHp ? 458 : 530;

    if (candles.length) {
      const entry = Number(trade.entryPrice || candles[0].o);
      const exit = Number(trade.exitPrice || candles.at(-1).c);
      const sl = Number(trade.sl || 0);
      const allP = [
        ...candles.flatMap(c => [Number(c.h), Number(c.l)]),
        entry,
        exit,
        ...(sl > 0 ? [sl] : [])
      ];
      const minP = Math.min(...allP);
      const maxP = Math.max(...allP);
      const span = Math.max(1e-5, maxP - minP);
      const hi = maxP + span * 0.14;
      const lo = minP - span * 0.14;
      const toY = p => plotY + ((hi - p) / (hi - lo)) * plotH;

      const step = plotW / candles.length;
      const bodyW = Math.max(18, Math.min(34, step * 0.56));
      const cxOf = i => plotX + i * step + step * 0.5;

      // 1. Clean horizontal reference lines (only visible when active in beat/progress)
      const linesCfg = Array.isArray(story.lines) ? story.lines : [];
      for (const ln of linesCfg) {
        const atSec = Number(ln.atSec ?? 0);
        if (localTime < atSec) continue;
        const lU = applyEasing(clamp((localTime - atSec) / 0.30, 0, 1), 'out');
        const ly = toY(Number(ln.price));
        const col = toneColor(ln.tone || 'gold');
        const dimNow = typeof ln.dimAfterSec === 'number' && localTime >= ln.dimAfterSec;
        const alpha = lU * (dimNow ? 0.38 : Number(ln.opacity ?? 0.88));

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = col;
        ctx.lineWidth = Number(ln.width ?? 2.4);
        if (ln.dashed !== false) ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(plotX, ly);
        ctx.lineTo(plotX + plotW, ly);
        ctx.stroke();
        ctx.setLineDash([]);

        if (ln.rightLabel) {
          ctx.fillStyle = col;
          ctx.font = `22px "${F.bold}"`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(ln.rightLabel, plotX + plotW, ly - 10);
        }
        if (ln.leftLabel) {
          ctx.fillStyle = col;
          ctx.font = `22px "${F.bold}"`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(ln.leftLabel, plotX, ly - 10);
        }
        ctx.restore();
      }

      // 2. Smooth Spotlight & Dimming index from active beat!
      const targetFocusFrom = typeof beat.focusFrom === 'number' ? beat.focusFrom : 0;
      const dimProgress = targetFocusFrom > 0 ? applyEasing(clamp(beatElapsed / 0.40, 0, 1), 'out') : 0;

      // 3. Draw Real MT5 Candlesticks live!
      for (let i = 0; i < candles.length; i++) {
        if (i > state.doneCount) break;
        const c = candles[i];
        const frac = i < state.doneCount ? 1 : state.partialFrac;
        if (frac <= 0.01) continue;

        const curC = lerp(c.o, c.c, frac);
        const curH = Math.max(c.o, curC, lerp(c.o, c.h, Math.min(1, frac * 1.15)));
        const curL = Math.min(c.o, curC, lerp(c.o, c.l, Math.min(1, frac * 1.15)));
        const bull = curC >= c.o;
        const col = bull ? PALETTE.green : PALETTE.red;
        const cx = cxOf(i);

        const isDimmed = i < targetFocusFrom;
        const cAlpha = isDimmed ? lerp(1.0, 0.24, dimProgress) : 1.0;

        ctx.save();
        ctx.globalAlpha = cAlpha;
        if (!isDimmed) {
          ctx.shadowColor = bull ? 'rgba(45, 212, 160, 0.42)' : 'rgba(244, 78, 107, 0.42)';
          ctx.shadowBlur = 12;
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 3.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, toY(curH));
        ctx.lineTo(cx, toY(curL));
        ctx.stroke();

        const ty = toY(Math.max(c.o, curC));
        const by = toY(Math.min(c.o, curC));
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(cx - bodyW / 2, ty, bodyW, Math.max(7, by - ty), 4);
        ctx.fill();
        ctx.restore();
      }

      // 4. Big High-Contrast Callout Pills (strictly timed, ZERO overlaps!)
      const pillsCfg = Array.isArray(story.pills) ? story.pills : [];
      for (const p of pillsCfg) {
        const atSec = Number(p.atSec ?? 0);
        const hideSec = typeof p.hideAfterSec === 'number' ? p.hideAfterSec : 9999;
        if (localTime < atSec || localTime >= hideSec) continue;
        const cIdx = clamp(Number(p.idx ?? 0), 0, candles.length - 1);
        if (state.doneCount < cIdx && !state.hit) continue;

        const popU = applyEasing(clamp((localTime - atSec) / 0.26, 0, 1), 'out');
        const fadeOutU = hideSec < 999 ? clamp((hideSec - localTime) / 0.22, 0, 1) : 1;
        const isDimmedPill = typeof p.dimAfterSec === 'number' && localTime >= p.dimAfterSec;
        const alpha = popU * fadeOutU * (isDimmedPill ? 0.42 : 1.0);
        if (alpha <= 0.02) continue;

        const targetC = candles[cIdx];
        const ax = cxOf(cIdx);
        const ay = toY(p.anchor === 'high' ? targetC.h : (p.anchor === 'close' ? targetC.c : targetC.l));

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `25px "${F.extra}"`;
        const bw = p.w || Math.ceil(ctx.measureText(p.text).width) + 52;
        const bh = 54;
        let bx = p.align === 'left' ? (ax - bw - 18) : (p.align === 'right' ? (ax + 18) : (ax - bw / 2));
        bx = clamp(bx, M, M + CW - bw);
        let by = (typeof p.dy === 'number' ? ay + p.dy : (ay - bh - 46)) + (1 - popU) * 10;
        by = clamp(by, plotY - 26, plotY + plotH - bh + 16);

        const bg = p.bg || PALETTE.green;
        const fg = p.fg || PALETTE.bg;
        const stemCol = p.stemCol || p.border || bg;
        const stemX = clamp(ax, bx + 24, bx + bw - 24);
        const stemY = by > ay ? by : (by + bh);

        ctx.strokeStyle = stemCol;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(stemX, stemY);
        ctx.stroke();

        ctx.fillStyle = stemCol;
        ctx.beginPath();
        ctx.arc(ax, ay, 7, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 14);
        ctx.fill();
        if (p.border) {
          ctx.strokeStyle = p.border;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.text, bx + bw / 2, by + bh / 2 + 1);
        ctx.restore();
      }
    }

    // 5. Account Health Bar (animates smoothly live, surges brightly on TP hit!)
    if (showHp) {
      const liveBal = state.hit && typeof trade?.balanceAfter === 'number'
        ? Number(trade.balanceAfter)
        : balanceBefore + state.liveUsd;
      const dUsd = liveBal - balanceBefore;
      const hpTone = state.hit ? (isWin ? 'green' : 'red') : (dUsd >= 0.05 ? 'green' : (dUsd <= -0.05 ? 'red' : 'gold'));
      const hpDelta = Math.abs(dUsd) >= 0.05 ? `${dUsd >= 0 ? '+' : '-'}$${fmtVnUsd(dUsd)}` : '';
      const hpAlpha = typeof story.hpStartSec === 'number'
        ? applyEasing(clamp((localTime - story.hpStartSec) / 0.32, 0, 1), 'out')
        : (state.hit ? hitU : 1);

      paintHealthBar({
        y: 896,
        label: state.hit ? (story.hpHitLabel || 'VỐN MT5 BẬT MẠNH') : (story.hpLiveLabel || 'VỐN MT5 TRỰC TIẾP'),
        valText: `$${fmtVnUsd(liveBal)}`,
        deltaText: hpDelta,
        tone: hpTone,
        pct: (liveBal / 1000.02) * 100,
        alpha: hpAlpha
      });
    }

    paintBottomDock(globalTime);
  }

  /**
   * SCENE 5: EQUITY SURGE -> ANTI-EUPHORIA A/B POLL + CLEAN XM CTA
   */
  function paintEquityStoryScene(shot, localTime, globalTime) {
    const meta = shot.midnightMeta || {};
    const story = meta.story || {};
    const eqLayer = (shot.layers || []).find(l => l.type === 'live_equity');
    const eq = eqLayer?.equity || meta.equityData || { initialBalance: 1000.02, targetTrades: 100, series: [1000.02], winRatePct: 0 };
    const shotDur = Math.max(8, Number(shot.end || 0) - Number(shot.start || 0));

    const phase2At = typeof story.phase2AtSec === 'number' ? story.phase2AtSec : clamp(shotDur * 0.46, 7.5, shotDur - 5.0);
    const p2U = applyEasing(clamp((localTime - phase2At) / 0.45, 0, 1), 'out');

    const fallbackBeat = {
      line1: 'Khép lại Tập 6',
      line2: 'cả cụm lãi +52,24$',
      accent: 'green',
      mood: 'green'
    };
    const { beat, beatElapsed } = resolveActiveBeat(story.beats, localTime, fallbackBeat);

    paintBackdrop(globalTime, beat.mood || (p2U > 0.5 ? 'gold' : 'green'), 0.35);
    paintStoryHeader(beat.line1, beat.line2, beat.accent || 'green', beat.subLine || '', beatElapsed);

    // === PHASE 1: SPOTLIGHT REAL 24-TRADE EQUITY CURVE ===
    if (p2U < 0.99) {
      const p1A = 1 - p2U;
      const series = Array.isArray(eq.series) && eq.series.length ? eq.series : [1000.02];
      const curveP = applyEasing(clamp((localTime - 0.15) / 4.2, 0, 1), 'out');
      const segTotal = Math.max(1, series.length - 1);
      const curSegF = curveP * segTotal;

      ctx.save();
      ctx.globalAlpha = p1A;
      ctx.translate(0, -18 * p2U);

      const eqX = M + 16, eqW = CW - 32, eqY = 398, eqH = 382;
      const minV = Math.min(...series) - 18;
      const maxV = Math.max(...series) + 18;
      const toX = i => eqX + (i / segTotal) * eqW;
      const toY = v => eqY + ((maxV - v) / Math.max(1, maxV - minV)) * eqH;

      // Dashed initial balance line
      const baseY = toY(series[0]);
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = 'rgba(229, 193, 107, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(eqX, baseY);
      ctx.lineTo(eqX + eqW, baseY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(229, 193, 107, 0.78)';
      ctx.font = `22px "${F.bold}"`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Vốn gốc $1.000', eqX + eqW, baseY - 12);
      ctx.restore();

      // Find lowest index for Spotlight dimming!
      let minIdx = 0;
      series.forEach((v, i) => { if (v < series[minIdx]) minIdx = i; });
      const dimPastU = applyEasing(clamp((curSegF - minIdx) / 2.2, 0, 1), 'out');

      for (let i = 1; i < series.length; i++) {
        if (curSegF < i - 1) break;
        const frac = clamp(curSegF - (i - 1), 0, 1);
        const x0 = toX(i - 1), y0 = toY(series[i - 1]);
        const x1 = lerp(x0, toX(i), frac), y1 = lerp(y0, toY(series[i]), frac);
        const isSurge = i > minIdx;
        const upStep = series[i] >= series[i - 1];
        const segCol = upStep ? PALETTE.green : PALETTE.red;

        ctx.save();
        ctx.globalAlpha = p1A * (isSurge ? 1.0 : lerp(0.85, 0.28, dimPastU));
        ctx.strokeStyle = segCol;
        ctx.lineWidth = isSurge ? 6.5 : 4;
        ctx.lineCap = 'round';
        if (isSurge) {
          ctx.shadowColor = upStep ? 'rgba(45, 212, 160, 0.65)' : 'rgba(244, 78, 107, 0.65)';
          ctx.shadowBlur = 16;
        }
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.restore();
      }

      // Bottom #20 pill
      if (curSegF >= minIdx) {
        const bU = applyEasing(clamp((curSegF - minIdx) / 0.8, 0, 1), 'out');
        const mx = toX(minIdx), my = toY(series[minIdx]);
        ctx.save();
        ctx.globalAlpha = p1A * bU;
        ctx.fillStyle = PALETTE.red;
        ctx.beginPath();
        ctx.arc(mx, my, 9, 0, Math.PI * 2);
        ctx.fill();

        const bw = 220, bh = 48;
        const bx = clamp(mx - bw / 2, M, M + CW - bw);
        const by = my + 22;
        ctx.fillStyle = 'rgba(244, 78, 107, 0.20)';
        ctx.strokeStyle = PALETTE.red;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 14);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = PALETTE.white;
        ctx.font = `24px "${F.extra}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Đáy $${Math.round(series[minIdx])}`, bx + bw / 2, by + bh / 2 + 1);
        ctx.restore();
      }

      // Final equity pill (adapts color & label cleanly for both positive and negative episodes)
      const endIdx = series.length - 1;
      const epNet = Number(meta.episodeNet ?? (series[endIdx] - series[Math.max(0, endIdx - 1)]));
      const epIsUp = epNet >= 0;
      const endCol = story.endPillTone ? toneColor(story.endPillTone) : (epIsUp ? PALETTE.green : PALETTE.red);
      const endLabel = story.endPillText || (epIsUp ? `Bật lên $${fmtVnUsd(series[endIdx])}` : `Số dư $${fmtVnUsd(series[endIdx])}`);
      if (curSegF >= endIdx - 0.15) {
        const eU = applyEasing(clamp((curSegF - (endIdx - 0.15)) / 0.15, 0, 1), 'out');
        const ex = toX(endIdx), ey = toY(series[endIdx]);
        ctx.save();
        ctx.globalAlpha = p1A * eU;
        ctx.shadowColor = endCol;
        ctx.shadowBlur = 16;
        ctx.fillStyle = endCol;
        ctx.beginPath();
        ctx.arc(ex, ey, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        const bw = 278, bh = 54;
        const bx = ex - bw;
        const by = clamp(ey - 84, eqY + 6, eqY + eqH - bh - 4);
        ctx.fillStyle = endCol;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 14);
        ctx.fill();

        ctx.fillStyle = epIsUp ? PALETTE.bg : PALETTE.white;
        ctx.font = `26px "${F.extra}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(endLabel, bx + bw / 2, by + bh / 2 + 1);
        ctx.restore();
      }

      // 2 Clean Large Stat Pills Below Curve
      const pillY = 890;
      const pGap = 20;
      const pW = Math.floor((CW - pGap) / 2);
      const pH = 88;
      const doneTrades = series.length - 1;
      const statCards = [
        { k: 'Hành trình', v: `${doneTrades} / ${eq.targetTrades || 100}`, col: PALETTE.gold },
        { k: 'Tỷ lệ thắng', v: `${Number(eq.winRatePct || 0).toFixed(1).replace('.', ',')}%`, col: PALETTE.green }
      ];
      statCards.forEach((sc, idx) => {
        const sx = M + idx * (pW + pGap);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(sx, pillY, pW, pH, 20);
        ctx.fill();
        ctx.stroke();

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = PALETTE.muted;
        ctx.font = `24px "${F.semi}"`;
        ctx.fillText(sc.k, sx + 28, pillY + pH / 2 + 1);

        ctx.textAlign = 'right';
        ctx.fillStyle = sc.col;
        ctx.font = `36px "${F.extra}"`;
        ctx.fillText(sc.v, sx + pW - 28, pillY + pH / 2 + 1);
      });

      ctx.restore();
    }

    // === PHASE 2: GIANT A/B CHOICE BARS + CLEAN XM COPY TRADING CTA ===
    if (p2U > 0.01) {
      const poll = meta.finalePoll || {};
      const opts = [
        {
          key: 'A',
          text: story.optionA || 'Giữ nguyên khối lượng nhỏ kỷ luật',
          col: PALETTE.green,
          bg0: 'rgba(45, 212, 160, 0.17)',
          bg1: 'rgba(45, 212, 160, 0.04)',
          focus: localTime >= phase2At && localTime < (story.focusBAtSec ?? phase2At + 4.2)
        },
        {
          key: 'B',
          text: story.optionB || 'Tăng khối lượng đẩy nhanh về bờ',
          col: PALETTE.red,
          bg0: 'rgba(244, 78, 107, 0.16)',
          bg1: 'rgba(244, 78, 107, 0.04)',
          focus: localTime >= (story.focusBAtSec ?? phase2At + 4.2) && localTime < (story.ctaAtSec ?? phase2At + 7.2)
        }
      ];

      ctx.save();
      ctx.globalAlpha = p2U;
      ctx.translate(0, (1 - p2U) * 18);

      const startY = 446;
      const barH = 136;
      const barGap = 28;
      opts.forEach((op, idx) => {
        const by = startY + idx * (barH + barGap);
        const g = ctx.createLinearGradient(M, by, M + CW, by);
        g.addColorStop(0, op.bg0);
        g.addColorStop(1, op.bg1);
        ctx.fillStyle = g;
        ctx.strokeStyle = op.focus ? op.col : (idx === 0 ? 'rgba(45, 212, 160, 0.55)' : 'rgba(244, 78, 107, 0.55)');
        ctx.lineWidth = op.focus ? 3.0 : 2.0;
        if (op.focus) {
          ctx.shadowColor = op.col;
          ctx.shadowBlur = 24;
        }
        ctx.beginPath();
        ctx.roundRect(M, by, CW, barH, 22);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Big A / B circle badge
        ctx.fillStyle = op.col;
        ctx.beginPath();
        ctx.arc(M + 68, by + barH / 2, 33, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.bg;
        ctx.font = `34px "${F.extra}"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(op.key, M + 68, by + barH / 2 + 2);

        // Big legible choice text
        ctx.textAlign = 'left';
        ctx.fillStyle = PALETTE.white;
        ctx.font = `33px "${F.extra}"`;
        ctx.fillText(op.text, M + 126, by + barH / 2 + 1, CW - 160);
      });

      // Clean XM Copy Trading CTA Pill (NO QR code!)
      const ctaY = startY + 2 * barH + barGap + 38;
      const ctaActive = localTime >= (story.ctaAtSec ?? phase2At + 6.5);
      const ctaPulse = ctaActive ? (0.75 + 0.25 * Math.sin(globalTime * 5.0)) : 0.7;
      ctx.fillStyle = 'rgba(229, 193, 107, 0.13)';
      ctx.strokeStyle = `rgba(229, 193, 107, ${0.48 + 0.42 * ctaPulse})`;
      ctx.lineWidth = ctaActive ? 2.4 : 1.8;
      if (ctaActive) {
        ctx.shadowColor = 'rgba(229, 193, 107, 0.35)';
        ctx.shadowBlur = 18;
      }
      ctx.beginPath();
      ctx.roundRect(M, ctaY, CW, 82, 18);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = PALETTE.gold;
      ctx.font = `25px "${F.bold}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        story.ctaBar || poll.ctaBar || 'Theo dõi kênh  ·  Copy Trade XM ở phần mô tả',
        LOGICAL_W / 2,
        ctaY + 42,
        CW - 48
      );
      ctx.restore();
    }

    paintBottomDock(globalTime);
  }

  return function paintStoryFrame(globalTime) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, project.width || LOGICAL_W, project.height || LOGICAL_H);
    const scaleX = (project.width || LOGICAL_W) / LOGICAL_W;
    const scaleY = (project.height || LOGICAL_H) / LOGICAL_H;
    const uniform = Math.min(scaleX, scaleY);
    const offX = ((project.width || LOGICAL_W) - LOGICAL_W * uniform) / 2;
    const offY = ((project.height || LOGICAL_H) - LOGICAL_H * uniform) / 2;
    if (offX > 0 || offY > 0) {
      ctx.fillStyle = PALETTE.bg;
      ctx.fillRect(0, 0, project.width || LOGICAL_W, project.height || LOGICAL_H);
    }
    ctx.translate(offX, offY);
    ctx.scale(uniform, uniform);

    const shotIdxFound = (project.shots || []).findIndex(s => globalTime >= s.start && globalTime < s.end);
    const shotIdx = shotIdxFound >= 0 ? shotIdxFound : Math.max(0, (project.shots || []).length - 1);
    const shot = project.shots[shotIdx];
    const localTime = shot ? Math.max(0, globalTime - shot.start) : 0;

    if (shot?.isColdOpen && shot?.midnightMeta?.hook) {
      paintHookStoryScene(shot, localTime, globalTime);
      return canvas;
    }
    if (Array.isArray(shot?.midnightMeta?.story?.conceptCards) && shot.midnightMeta.story.conceptCards.length) {
      paintConceptStoryScene(shot, localTime, globalTime);
      return canvas;
    }
    if (shot?.midnightMeta?.rapidRecap) {
      paintRapidStoryScene(shot, localTime, globalTime);
      return canvas;
    }
    const hasEquity = Boolean(shot?.layers?.some(l => l.type === 'live_equity') || shot?.midnightMeta?.equityData);
    const hasTrade = Boolean(shot?.layers?.some(l => l.type === 'live_candlestick' && l.trade) || shot?.midnightMeta?.tradeData);
    if (hasEquity && !hasTrade) {
      paintEquityStoryScene(shot, localTime, globalTime);
    } else if (hasTrade) {
      paintTradeStoryScene(shot, localTime, globalTime);
    } else {
      paintEquityStoryScene(shot || {}, localTime, globalTime);
    }
    return canvas;
  };
}
