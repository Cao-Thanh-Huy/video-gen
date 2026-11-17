import {
  BGM_PRESET_MAP,
  SERIES_100_TEMPLATES,
  parseEpisode,
  getDesignPlane
} from '../core/schema.mjs';
import { sha256 } from '../core/cache.mjs';
import { buildCaptionsFromWords } from '../engine/captions.mjs';

const ACCENT_HEX = Object.freeze({
  red: '#DC2626',
  green: '#15803D',
  amber: '#D97706',
  ink: '#1E1C1A'
});

const SUBHEAD_HEX = Object.freeze({
  muted: '#57534E',
  red: '#DC2626',
  green: '#15803D',
  ink: '#1E1C1A'
});

const PAUSE_TAG_RE = /\[(?:ngắt|ngat|pause)\s*:?\s*\d+(?:[.,]\d+)?\s*s?\]/gi;

function toLines(narration) {
  const arr = Array.isArray(narration) ? narration : [narration];
  return arr.map(s => String(s || '').trim()).filter(Boolean);
}

function stripPauseTags(text) {
  return String(text || '').replace(PAUSE_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
}

function splitExpectedSentences(lines) {
  return lines.flatMap(line =>
    stripPauseTags(line).split(/(?<=[.?!…]|\.\.\.)\s+/).map(p => p.trim()).filter(Boolean)
  );
}

function countWords(text) {
  return stripPauseTags(text).split(/\s+/).filter(Boolean).length;
}

function normalizeToken(w) {
  return String(w || '').toLowerCase().replace(/[.,!?;:"'*–—\-…]/g, '');
}

function findPhraseTimeInWindow(words, phrase, lead, winStart, winEnd) {
  if (!phrase || !Array.isArray(words) || !words.length) return null;
  const tokens = phrase.trim().split(/\s+/).map(normalizeToken).filter(Boolean);
  if (!tokens.length) return null;

  for (let i = 0; i <= words.length - tokens.length; i++) {
    const tSec = lead + words[i].start;
    if (tSec < winStart - 0.05 || tSec > winEnd) continue;
    let matched = true;
    for (let j = 0; j < tokens.length; j++) {
      if (normalizeToken(words[i + j].word) !== tokens[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return Number(tSec.toFixed(2));
  }
  return null;
}

export function extractEpisodeScript(episode) {
  const zones = episode?.zones || [];
  return zones.flatMap(z => toLines(z.narration)).join('\n');
}

export function extractEpisodeZonesPayload(episode) {
  const zones = episode?.zones || [];
  return zones.map((z, idx) => ({
    index: idx,
    lines: toLines(z.narration)
  }));
}

export function computeTtsSignature(voiceCfg = {}, script = '', zonesPayload = null) {
  return sha256(JSON.stringify({
    version: 'v3-normalized',
    script,
    zonesPayload,
    provider: 'vieneu',
    voiceId: voiceCfg.voiceId || 'Hải Đăng',
    refAudio: voiceCfg.refAudio || '',
    refText: voiceCfg.refText || ''
  }));
}

function computeZoneTimings(zones, lead, tail, wordsData, voiceDurationSec) {
  const sentCounts = [];
  const wordCounts = [];
  for (const z of zones) {
    const lines = toLines(z.narration);
    sentCounts.push(splitExpectedSentences(lines).length);
    wordCounts.push(Math.max(1, countWords(lines.join(' '))));
  }

  const sentOffsets = [];
  let sAcc = 0;
  for (let i = 0; i < zones.length; i++) {
    sentOffsets.push(sAcc);
    sAcc += sentCounts[i];
  }

  const totalExpectedSentences = sAcc;
  const totalExpectedWords = Math.max(1, wordCounts.reduce((a, b) => a + b, 0));
  const sentences = wordsData?.sentences || [];

  const starts = [0];
  let totalDuration;
  const hasZoneIndex = sentences.some(s => typeof s.zoneIndex === 'number');

  if (voiceDurationSec > 0) {
    totalDuration = Number((voiceDurationSec + lead + tail).toFixed(3));
    if (hasZoneIndex) {
      for (let i = 1; i < zones.length; i++) {
        const firstSent = sentences.find(s => s.zoneIndex === i);
        const prevSents = sentences.filter(s => s.zoneIndex === i - 1);
        const prevSent = prevSents.length ? prevSents[prevSents.length - 1] : null;
        const prevStart = starts[i - 1];
        if (firstSent) {
          const midTransition = prevSent
            ? (prevSent.end + firstSent.start) * 0.5
            : firstSent.start - 0.16;
          starts.push(Math.max(Number((prevStart + 1.2).toFixed(2)), Number((lead + midTransition).toFixed(2))));
        } else {
          starts.push(Number((prevStart + Math.max(2.0, voiceDurationSec / zones.length)).toFixed(2)));
        }
      }
    } else if (sentences.length === totalExpectedSentences && sentences.length > 0) {
      for (let i = 1; i < zones.length; i++) {
        const idx = Math.min(sentences.length - 1, sentOffsets[i]);
        const prev = starts[i - 1];
        starts.push(Math.max(Number((prev + 1.2).toFixed(2)), Number((lead + sentences[idx].start - 0.12).toFixed(2))));
      }
    } else {
      let cur = 0;
      for (let i = 1; i < zones.length; i++) {
        cur += (wordCounts[i - 1] / totalExpectedWords) * voiceDurationSec;
        starts.push(Number((lead + cur).toFixed(2)));
      }
    }
  } else {
    let cur = 0;
    for (let i = 0; i < zones.length; i++) {
      if (i > 0) starts.push(Number(cur.toFixed(2)));
      cur += Math.max(5.0, wordCounts[i] * 0.26);
    }
    totalDuration = Number((cur + tail).toFixed(3));
  }

  const ends = starts.map((_, i) => (i < zones.length - 1 ? starts[i + 1] : totalDuration));
  return { starts, ends, totalDuration };
}

function buildZoneLayers({ zone, index, totalZones, shotDur, plane, badgeFromLocal, followCueLocal = null }) {
  const accentColor = ACCENT_HEX[zone.accent || 'red'] || '#DC2626';
  const isPortrait = plane.isPortrait;
  const isChartZone = /images\/(trade-wave-|equity-)/i.test(zone.image || '');
  const cx = 640;
  const layers = [];

  const imgW = isPortrait ? (isChartZone ? 1140 : 920) : (isChartZone ? 684 : (zone.arrowToBadge ? 520 : 540));
  const imgH = isPortrait ? (isChartZone ? 1020 : 690) : (isChartZone ? 512 : 432);
  const marginX = 56;
  const side = isPortrait
    ? 'center'
    : (isChartZone ? 'left' : (zone.imageSide || (index % 2 === 1 && index < totalZones - 1 && !zone.cta ? 'right' : 'left')));
  const colGap = isChartZone ? 28 : (zone.arrowToBadge ? 112 : 32);
  const imgX = isPortrait ? cx - imgW / 2 : (side === 'left' ? marginX : 1280 - marginX - imgW);
  const colW = isPortrait ? 1080 : (1280 - marginX * 2 - imgW - colGap);
  const colX = isPortrait ? cx - colW / 2 : (side === 'left' ? imgX + imgW + colGap : marginX);
  const cardW = isPortrait ? 1100 : colW;
  const cardX = isPortrait ? cx - cardW / 2 : colX;

  // 1. Khối thông tin đi kèm biểu đồ / tranh (dùng chung 1 vòng lặp cho cả 16:9 và 9:16)
  const noteList = zone.notes || [];
  const notesFirst = Boolean(!isPortrait && isChartZone && zone.badge && !zone.cta && noteList.length > 0);
  const blocks = [];

  const pushNotes = () => {
    for (const [nIdx, note] of noteList.entries()) {
      const fSize = isPortrait ? 34 : (isChartZone ? 25 : 27);
      const charsPerLine = Math.max(20, Math.floor(colW / (fSize * 0.50)));
      const estLines = isPortrait ? 1 : Math.max(1, Math.min(2, Math.ceil(note.length / charsPerLine)));
      blocks.push({ kind: 'note', nIdx, text: note, fSize, h: isPortrait ? 64 : estLines * Math.round(fSize * 1.28) + 18 });
    }
  };

  if (notesFirst) pushNotes();
  if (zone.subhead) {
    const sh = typeof zone.subhead === 'string' ? { text: zone.subhead, color: 'muted' } : zone.subhead;
    blocks.push({ kind: 'subhead', sh, h: isPortrait ? 66 : 52 });
  }
  if (zone.card) {
    blocks.push({ kind: 'card', card: zone.card, h: isPortrait ? 220 : 172, gap: isPortrait ? 28 : 22 });
  }
  if (zone.badge) {
    const bSize = isPortrait ? (zone.badge.text.length > 22 ? 44 : 50) : (zone.badge.text.length > 20 ? 35 : 40);
    const h = isPortrait ? (zone.badge.style === 'underline' ? 108 : 116) : 96;
    blocks.push({ kind: 'badge', badge: zone.badge, bSize, h, gap: isPortrait ? 0 : 16 });
  }
  if (zone.callout) {
    const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'alert' } : zone.callout;
    const fSize = isPortrait ? 33 : (isChartZone ? 25 : 26);
    const charsPerLine = isPortrait ? 44 : Math.max(24, Math.floor((colW - 52) / (fSize * 0.48)));
    const estLines = Math.max(1, Math.min(4, Math.ceil(co.text.length / charsPerLine)));
    const boxH = Math.round(estLines * (fSize * 1.34) + (isPortrait ? 50 : 38));
    blocks.push({ kind: 'callout', co, fSize, h: boxH, gap: isPortrait ? 26 : 20 });
  }
  if (!notesFirst) pushNotes();
  if (zone.cta) {
    blocks.push({ kind: 'cta', cta: zone.cta, h: isPortrait ? 215 : 194, gap: 14 });
  }

  // 2. Tính vị trí Header & Ảnh căn tâm
  const totalBlockH = blocks.reduce((acc, b, idx) => acc + b.h + (idx < blocks.length - 1 ? (b.gap || 0) : 0), 0);
  const kickerH = zone.kicker ? (isPortrait ? 44 : 28) : 0;
  const underOffset = isPortrait ? 72 : 50;
  const headerH = isPortrait ? (kickerH + 102) : (kickerH + 72);
  const bodyH = isPortrait ? imgH : Math.max(imgH, totalBlockH);
  const topY = isPortrait ? 148 : Math.max(34, Math.min(92, Math.round((plane.height - (headerH + bodyH)) / 2)));

  const seqHeadingFrom = index === 0 ? 0.20 : 0.48;
  const headWriteDur = Number(Math.min(0.95, Math.max(0.68, shotDur * 0.088)).toFixed(2));
  const seqUnderFrom = Number((seqHeadingFrom + headWriteDur + 0.18).toFixed(2));
  const underDur = 0.44;

  let headerCurY = topY;
  if (zone.kicker) {
    layers.push({
      type: 'text',
      text: zone.kicker,
      font: 'sansBold',
      size: isPortrait ? 27 : 20,
      color: '#64748B',
      x: cx,
      y: headerCurY,
      w: isPortrait ? 1140 : 1120,
      align: 'center',
      from: seqHeadingFrom,
      keys: [{ t: seqHeadingFrom, alpha: 0 }, { t: seqHeadingFrom + 0.25, alpha: 1 }]
    });
    headerCurY += kickerH;
  }

  const titleSize = isPortrait ? (zone.heading.length > 28 ? 44 : 48) : (zone.heading.length > 34 ? 36 : 40);
  const underW = isPortrait
    ? Math.min(820, Math.max(460, Math.round(zone.heading.length * 22)))
    : Math.min(720, Math.max(400, Math.round(zone.heading.length * 19)));
  const imgY = isPortrait ? (headerCurY + underOffset + 30) : (topY + headerH + Math.round((bodyH - imgH) / 2));

  const chartFrom = Number((seqUnderFrom + underDur + 0.20).toFixed(2));
  const baseChartDur = isPortrait
    ? Math.min(2.80, Math.max(1.75, shotDur * 0.28))
    : (isChartZone
        ? (zone.cta ? Math.min(3.35, Math.max(2.05, shotDur * 0.30)) : Math.min(3.75, Math.max(2.15, shotDur * 0.33)))
        : Math.min(2.55, Math.max(1.75, shotDur * 0.34)));
  const reserveAfterChart = zone.badge ? 2.15 : 1.25;
  const rawChartDur = Math.min(baseChartDur, Math.max(1.35, shotDur - chartFrom - reserveAfterChart));
  const chartDur = Number(rawChartDur.toFixed(2));
  const chartEnd = Number((chartFrom + chartDur).toFixed(2));

  layers.push(
    { type: 'text', text: zone.heading, font: 'hand', size: titleSize, color: '#1E1C1A', x: cx, y: headerCurY, w: 1120, align: 'center', from: seqHeadingFrom, handWrite: true, writeDuration: headWriteDur },
    { type: 'underline', x: cx - underW / 2, y: headerCurY + underOffset, w: underW, color: accentColor, lineWidth: isPortrait ? 7 : 6, from: seqUnderFrom, keys: [{ t: seqUnderFrom, progress: 0 }, { t: Number((seqUnderFrom + underDur).toFixed(2)), progress: 1, easing: 'smooth' }] },
    { type: 'sketch_image', path: zone.image, x: imgX, y: imgY, w: imgW, h: imgH, from: chartFrom, drawDuration: chartDur, colorReveal: 'brush' }
  );

  // 3. Xếp tuần tự 3 nhịp tay (Tiêu đề -> Biểu đồ -> Kết quả), các thẻ phụ fade êm
  let cursorY = isPortrait ? (imgY + imgH + 28) : (topY + headerH + Math.round((bodyH - totalBlockH) / 2));
  let lastHandEnd = chartEnd;
  const textAlign = isPortrait ? 'center' : 'left';
  const textX = isPortrait ? cx : colX;

  for (const [bIdx, block] of blocks.entries()) {
    if (block.kind === 'note' && isPortrait && cursorY > 1960) break;
    if (block.kind === 'cta' && isPortrait && cursorY > 1850) break;

    if (block.kind === 'subhead') {
      const shFrom = Number(Math.min(shotDur - 1.2, lastHandEnd + 0.14).toFixed(2));
      layers.push({
        type: 'text',
        text: block.sh.text,
        font: 'hand',
        size: isPortrait ? 35 : 28,
        color: SUBHEAD_HEX[block.sh.color || 'muted'],
        x: textX,
        y: cursorY,
        w: colW,
        align: textAlign,
        from: shFrom,
        keys: [{ t: shFrom, alpha: 0 }, { t: Number((shFrom + 0.36).toFixed(2)), alpha: 1, easing: 'out' }]
      });
      lastHandEnd = Number(Math.max(lastHandEnd, shFrom + 0.28).toFixed(2));
    } else if (block.kind === 'card') {
      const cardFrom = Number(Math.min(shotDur - 1.4, Math.max(lastHandEnd + 0.12, isPortrait ? 2.95 : 2.55)).toFixed(2));
      layers.push({
        type: 'stat_card',
        label: block.card.label,
        value: block.card.value,
        subtext: block.card.subtext,
        x: colX,
        y: cursorY,
        w: isPortrait ? colW : Math.min(colW, 596),
        h: block.h,
        accentColor: ACCENT_HEX[block.card.accent || zone.accent || 'red'],
        from: cardFrom,
        keys: [{ t: cardFrom, alpha: 0, scale: 0.96 }, { t: cardFrom + 0.40, alpha: 1, scale: 1, easing: 'out' }]
      });
      lastHandEnd = Number(Math.max(lastHandEnd, cardFrom + 0.44).toFixed(2));
    } else if (block.kind === 'note') {
      const nFrom = notesFirst && block.nIdx === 0
        ? Number(Math.min(shotDur - 1.5, Math.max(chartFrom + 1.2, chartEnd - 0.35)).toFixed(2))
        : Number(Math.min(shotDur - 0.85, lastHandEnd + 0.16 + (isPortrait ? block.nIdx * 0.65 : 0)).toFixed(2));
      layers.push({
        type: 'text',
        text: block.text,
        font: 'hand',
        size: block.fSize,
        color: (block.nIdx === 0 && !zone.card && !(isPortrait && zone.badge)) ? '#1E1C1A' : '#57534E',
        x: textX,
        y: cursorY,
        w: colW,
        align: textAlign,
        from: nFrom,
        keys: [{ t: nFrom, alpha: 0 }, { t: Number((nFrom + 0.38).toFixed(2)), alpha: 1, easing: 'out' }]
      });
      if (!(notesFirst && block.nIdx === 0) && !zone.cta) {
        lastHandEnd = Number(Math.max(lastHandEnd, nFrom + 0.34).toFixed(2));
      }
    } else if (block.kind === 'badge') {
      const bColor = ACCENT_HEX[block.badge.color || zone.accent || 'red'];
      const bWriteDur = Number(Math.min(0.88, Math.max(0.68, shotDur * 0.078)).toFixed(2));
      const hlDur = block.badge.style === 'underline' ? 0.46 : 0.56;
      const bFrom = Number(Math.min(shotDur - (bWriteDur + hlDur + 0.42), Math.max(lastHandEnd + 0.18, badgeFromLocal)).toFixed(2));
      const hlFrom = Number(Math.min(shotDur - (hlDur + 0.18), bFrom + bWriteDur + 0.18).toFixed(2));

      if (!isPortrait && zone.arrowToBadge && side === 'left') {
        const aDur = 0.38;
        const aFrom = Number(Math.max(chartEnd + 0.14, bFrom - aDur - 0.16).toFixed(2));
        layers.push({
          type: 'arrow',
          x: imgX + imgW + 10,
          y: cursorY + 26,
          w: colGap - 22,
          color: bColor,
          lineWidth: 6,
          from: aFrom,
          keys: [{ t: aFrom, progress: 0 }, { t: Number((aFrom + aDur).toFixed(2)), progress: 1, easing: 'smooth' }]
        });
      }

      layers.push({
        type: 'text',
        text: block.badge.text,
        font: 'hand',
        size: block.bSize,
        color: bColor,
        x: colX + colW / 2,
        y: cursorY,
        w: colW,
        align: 'center',
        from: bFrom,
        handWrite: true,
        writeDuration: bWriteDur
      });

      if (block.badge.style === 'underline') {
        const uw = isPortrait ? 780 : Math.min(colW - 24, 380);
        layers.push({
          type: 'underline',
          x: colX + (colW - uw) / 2,
          y: cursorY + (isPortrait ? 66 : 54),
          w: uw,
          color: bColor,
          lineWidth: isPortrait ? 7 : 6,
          from: hlFrom,
          keys: [{ t: hlFrom, progress: 0 }, { t: Number((hlFrom + hlDur).toFixed(2)), progress: 1, easing: 'smooth' }]
        });
      } else {
        const cw = isPortrait ? 860 : Math.min(colW - 8, Math.max(268, block.badge.text.length * 20 + 68));
        layers.push({
          type: 'circle_highlight',
          x: colX + (colW - cw) / 2,
          y: cursorY - (isPortrait ? 14 : 12),
          w: cw,
          h: isPortrait ? 92 : 78,
          color: bColor,
          lineWidth: isPortrait ? 6 : 5.5,
          from: hlFrom,
          keys: [{ t: hlFrom, progress: 0 }, { t: Number((hlFrom + hlDur).toFixed(2)), progress: 1, easing: 'smooth' }]
        });
      }
      lastHandEnd = Number((hlFrom + hlDur).toFixed(2));
    } else if (block.kind === 'callout') {
      const co = block.co;
      const coAccent = ACCENT_HEX[co.accent || (co.kind === 'alert' ? 'red' : zone.accent || 'green')] || accentColor;
      const isHookPaced = !isPortrait && !zone.badge && Boolean(zone.card);
      const coTarget = isHookPaced
        ? Math.max(lastHandEnd + 0.80, shotDur * 0.58)
        : Math.max(lastHandEnd + 0.16, isPortrait ? badgeFromLocal + 0.45 : 0);
      const coFrom = Number(Math.min(shotDur - 1.05, coTarget).toFixed(2));
      layers.push({
        type: 'callout',
        kind: co.kind || 'alert',
        tailDir: 'none',
        fullWidth: true,
        align: 'center',
        accentColor: coAccent,
        text: co.text,
        x: cardX,
        y: cursorY,
        w: cardW,
        size: block.fSize,
        from: coFrom,
        keys: [{ t: coFrom, alpha: 0, scale: 0.96 }, { t: coFrom + 0.40, alpha: 1, scale: 1, easing: 'out' }]
      });
      lastHandEnd = Number(Math.max(lastHandEnd, coFrom + 0.40).toFixed(2));
    } else if (block.kind === 'cta') {
      const targetCue = followCueLocal !== null
        ? Math.max(followCueLocal - 0.12, lastHandEnd + 0.14)
        : Math.max(lastHandEnd + 0.18, shotDur - 3.5);
      const ctaFrom = Number(Math.min(shotDur - 0.95, targetCue).toFixed(2));
      layers.push({
        type: 'cta_card',
        title: block.cta.title || 'Theo dõi tập tiếp theo',
        subtext: block.cta.subtext || '',
        buttonText: block.cta.buttonText,
        accentColor: ACCENT_HEX[block.cta.accent || 'red'] || '#DC2626',
        x: cardX,
        y: cursorY,
        w: cardW,
        h: block.h,
        from: ctaFrom,
        keys: [{ t: ctaFrom, alpha: 0, scale: 0.96 }, { t: ctaFrom + 0.40, alpha: 1, scale: 1, easing: 'out' }]
      });
      lastHandEnd = Number(Math.max(lastHandEnd, ctaFrom + 0.42).toFixed(2));
    }

    cursorY += block.h + (bIdx < blocks.length - 1 ? (block.gap || 0) : 0);
  }

  return layers;
}

export function compileEpisodeToManifest(episodeInput, { wordsData = null, voiceDurationSec = 0 } = {}) {
  const ep = parseEpisode(episodeInput);
  const isPortrait = ep.ratio === '9:16';
  const width = isPortrait ? 1080 : 1920;
  const height = isPortrait ? 1920 : 1080;
  const plane = getDesignPlane(width, height);
  const lead = ep.voice?.lead ?? 0.15;
  const tail = ep.voice?.tail ?? (ep.zoomOutAtEnd ? 3.15 : 1.15);

  const { starts, ends } = computeZoneTimings(ep.zones, lead, tail, wordsData, voiceDurationSec);
  const words = wordsData?.words || [];
  const captions = words.length ? buildCaptionsFromWords(words, { lead, isPortrait }) : [];

  const cols = isPortrait ? 2 : (ep.zones.length <= 4 ? 2 : 3);
  const stepX = isPortrait ? 1560 : 1580;
  const stepY = isPortrait ? 2520 : 980;
  const zonesXY = ep.zones.map((_, i) => {
    const row = Math.floor(i / cols);
    const inRow = i % cols;
    const col = row % 2 === 0 ? inRow : cols - 1 - inRow;
    return { x: col * stepX, y: row * stepY, zoom: 1 };
  });

  const sfx = [];
  const shots = [];

  for (let i = 0; i < ep.zones.length; i++) {
    const zone = ep.zones[i];
    const start = starts[i];
    const end = ends[i];
    const dur = Number((end - start).toFixed(3));
    const isLast = i === ep.zones.length - 1;

    if (i === 0) {
      sfx.push({ time: 0.20, kind: 'marker', gain: 0.11 });
    } else {
      sfx.push({ time: Number(Math.max(0.05, start - 0.04).toFixed(2)), kind: 'swoosh', gain: 0.14 });
      sfx.push({ time: Number((start + 0.48).toFixed(2)), kind: 'marker', gain: 0.11 });
    }

    let badgeFromLocal = Number(Math.min(3.5, Math.max(1.4, dur * 0.44)).toFixed(2));
    if (zone.sfx) {
      const cueSec =
        findPhraseTimeInWindow(words, zone.sfx.matchPhrase, lead, start, end) ??
        Number((start + dur * 0.52).toFixed(2));
      sfx.push({
        time: Number(Math.max(start + 0.4, cueSec - 0.05).toFixed(2)),
        kind: zone.sfx.kind,
        gain: zone.sfx.gain ?? 0.58
      });
      badgeFromLocal = Number(Math.max(1.2, Math.min(dur - 1.2, cueSec - start - 0.25)).toFixed(2));
    }

    const followPhraseSec = zone.cta ? findPhraseTimeInWindow(words, 'follow', lead, start, end) : null;
    const followCueLocal = followPhraseSec !== null ? Number((followPhraseSec - start).toFixed(2)) : null;

    let cameraKeys = ep.zoomOutAtEnd
      ? [
          { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
          { t: Number((dur * 0.52).toFixed(2)), x: i % 2 === 0 ? 18 : -20, y: i % 2 === 0 ? -6 : 6, zoom: 1.04, easing: 'smooth' },
          { t: Number((dur * 0.94).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
        ]
      : [
          { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
          { t: Number((dur * 0.52).toFixed(2)), x: 0, y: 0, zoom: 1.018, easing: 'smooth' },
          { t: Number((dur * 0.94).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
        ];

    if (isLast && ep.zoomOutAtEnd && ep.zones.length > 1) {
      const zoneContentH = isPortrait ? 1850 : 560;
      const minX = Math.min(...zonesXY.map(z => z.x));
      const maxX = Math.max(...zonesXY.map(z => z.x + plane.width));
      const minY = Math.min(...zonesXY.map(z => z.y));
      const maxY = Math.max(...zonesXY.map(z => z.y + zoneContentH));
      const lastZ = zonesXY[i];
      const camX = Math.round((minX + maxX) / 2 - (lastZ.x + plane.width / 2));
      const camY = Math.round((minY + maxY) / 2 - (lastZ.y + plane.height / 2));
      const zoom = Number((Math.min(plane.width / (maxX - minX), plane.height / (maxY - minY)) * 0.92).toFixed(3));
      const voiceEndLocal = Math.max(2.4, Number((dur - tail).toFixed(2)));
      const zoomStartLocal = Math.max(2.0, Number((voiceEndLocal - 0.35).toFixed(2)));
      const zoomEndLocal = Math.min(Number((dur - 0.5).toFixed(2)), Number((voiceEndLocal + 1.35).toFixed(2)));

      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: Number((zoomStartLocal * 0.5).toFixed(2)), x: 18, y: -6, zoom: 1.04, easing: 'smooth' },
        { t: zoomStartLocal, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: zoomEndLocal, x: camX, y: camY, zoom, easing: 'smooth' },
        { t: Number(dur.toFixed(2)), x: camX, y: camY, zoom, easing: 'smooth' }
      ];
      sfx.push({ time: Number((start + zoomStartLocal).toFixed(2)), kind: 'swoosh', gain: 0.13 });
    }

    shots.push({
      id: zone.id || `shot-${String(i + 1).padStart(2, '0')}`,
      name: zone.name || zone.heading,
      start,
      end,
      boardZone: zonesXY[i],
      connectorFromPrev: Boolean(ep.zoomOutAtEnd && i > 0),
      camera: { keys: cameraKeys },
      layers: buildZoneLayers({ zone, index: i, totalZones: ep.zones.length, shotDur: dur, plane, badgeFromLocal, followCueLocal })
    });
  }

  let bgm;
  if (ep.bgm?.preset !== 'none') {
    const bgmPath = ep.bgm?.path || BGM_PRESET_MAP[ep.bgm?.preset || 'B1'];
    if (bgmPath) {
      bgm = { path: bgmPath, gain: ep.bgm?.gain ?? 0.38, ducking: ep.bgm?.ducking ?? true };
    }
  }

  return {
    version: 1,
    title: ep.title,
    width,
    height,
    fps: ep.fps,
    handConfig: {
      style: ep.hand.style,
      scale: ep.hand.scale,
      parkOffscreen: ep.hand.parkOffscreen
    },
    voice: {
      script: extractEpisodeScript(ep),
      path: 'audio/narration.wav',
      wordsPath: 'audio/words.json',
      provider: 'vieneu',
      voiceId: ep.voice.voiceId,
      ...(ep.voice.refAudio ? { refAudio: ep.voice.refAudio } : {}),
      ...(ep.voice.refText ? { refText: ep.voice.refText } : {}),
      lead,
      tail
    },
    ...(bgm ? { bgm } : {}),
    ...(ep.resources ? { resources: ep.resources } : {}),
    captions,
    sfx,
    shots
  };
}

export const followCta = (title, subtext) => ({
  title,
  subtext,
  buttonText: 'Follow kênh',
  accent: 'red'
});

export function createEpisodeTemplate(slug, { template = 'daily', bgmPreset, ratio, voiceId = 'Hải Đăng' } = {}) {
  const isSeries100 = SERIES_100_TEMPLATES.includes(template);
  const resolvedRatio = ratio || '16:9';
  const defaultBgmByTpl = {
    daily: 'B1',
    weekly: 'B7',
    'trade-batch': 'B1',
    'hot-news': 'B8',
    topic: 'B5',
    'weekly-100': 'B7'
  };
  const chosenBgm = bgmPreset || defaultBgmByTpl[template] || 'B1';
  const base = {
    version: 1,
    title: template === 'weekly' || template === 'weekly-100'
      ? `Tổng Kết Tuần Bot MT5 (${slug})`
      : (isSeries100 ? `Hành Trình 100 Lệnh (${slug})` : `Nhật Ký Bot MT5 (${slug})`),
    template,
    ratio: resolvedRatio,
    fps: 30,
    zoomOutAtEnd: !isSeries100 && resolvedRatio !== '9:16',
    hand: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
    voice: { provider: 'vieneu', voiceId, lead: 0.15, tail: isSeries100 ? 1.15 : 3.15 },
    bgm: { preset: chosenBgm, gain: isSeries100 ? 0.38 : 0.50, ducking: true }
  };

  if (template === 'trade-batch') {
    return {
      ...base,
      zones: [
        {
          id: 'zone-1-hook',
          kicker: 'HÀNH TRÌNH 100 LỆNH · CỤM MỚI',
          heading: 'MỞ MÀN CỤM LỆNH THỰC CHIẾN',
          accent: 'red',
          image: '@assets/illustrations/trading/bot-mt5-desk.png',
          narration: [
            'Hành trình 100 lệnh kiểm chứng hệ thống Bot MT5... [ngắt 0.45s] Hôm nay cùng mổ xẻ xem đường giá đi thực tế ra sao.'
          ],
          card: { label: 'TIẾN ĐỘ 100 LỆNH', value: '002 / 100', subtext: 'Số dư cập nhật trực tiếp từ MT5' },
          callout: { text: 'Mục tiêu không phải thắng mọi lệnh, mà kiểm tra kỷ luật qua đủ 100 lệnh.', kind: 'note', accent: 'green' }
        },
        {
          id: 'zone-2-trade-1',
          kicker: 'LỆNH #001 · CẮT LỖ KỶ LUẬT',
          heading: 'LỆNH #001 · ĐÓNG GỌN TẠI SL',
          accent: 'red',
          image: '@assets/illustrations/trading/sl-scissors-cut.png',
          narration: [
            'Lệnh #1 giá đi ngược xu hướng, Bot chạm *cắt lỗ* cứng -1R, đóng gọn không gồng.'
          ],
          badge: { text: '-1.0R · CẮT LỖ', color: 'red', style: 'circle' },
          callout: { text: 'Không dời SL hay gồng lỗ khi cấu trúc nến gãy sớm.', kind: 'alert', accent: 'red' },
          sfx: { kind: 'sl-shield', matchPhrase: 'cắt lỗ', gain: 0.58 }
        },
        {
          id: 'zone-3-trade-2',
          kicker: 'LỆNH #002 · CHỐT LỜI ĐÚNG SÓNG',
          heading: 'LỆNH #002 · BẮT TRỌN ĐÀ TĂNG',
          accent: 'green',
          image: '@assets/illustrations/trading/tp-breakout-chest.png',
          narration: [
            'Lệnh #2 sóng chạy rất mượt, chạm mục tiêu *chốt lời* +2,5R bù sạch nhịp thua trước.'
          ],
          badge: { text: '+2.5R · CHỐT LỜI', color: 'green', style: 'circle' },
          callout: { text: 'Một lệnh R:R +2.5R đủ bù lệnh thua trước và kéo tài khoản đi lên.', kind: 'note', accent: 'green' },
          sfx: { kind: 'tp-chime', matchPhrase: 'chốt lời', gain: 0.62 }
        },
        {
          id: 'zone-4-summary',
          kicker: 'CHỐT SỔ · ĐƯỜNG CONG VỐN',
          heading: 'HIỆU SUẤT & BƯỚC TIẾP THEO',
          accent: 'green',
          image: '@assets/illustrations/trading/maxdd-risk-shield.png',
          narration: [
            'Tạm chốt 2 lệnh +1,5R... [ngắt 0.45s] Bấm follow kênh để theo dõi hành trình tới lệnh #100!'
          ],
          badge: { text: 'TIẾN ĐỘ +1.5R', color: 'green', style: 'underline' },
          cta: followCta('Theo dõi hành trình tới lệnh #100', 'Cập nhật mỗi tuần · Minh bạch dữ liệu thật MT5')
        }
      ]
    };
  }

  if (template === 'hot-news') {
    return {
      ...base,
      zones: [
        {
          id: 'zone-1-shock',
          kicker: 'GÓC NHÌN THỊ TRƯỜNG 24H',
          heading: 'TIN NÓNG THỊ TRƯỜNG 24H QUA',
          accent: 'red',
          image: '@assets/illustrations/trading/wick-sweep-lens.png',
          narration: [
            'Thị trường vừa trải qua một nhịp biến động cực mạnh sau tin kinh tế vĩ mô mới công bố.'
          ],
          card: { label: 'BIẾN ĐỘNG MẠNH', value: 'QUÉT 2 ĐẦU', subtext: 'Spread giãn · Râu nến dài bất thường' },
          callout: { text: 'Khi râu nến quét cả 2 chiều, kỷ luật đứng ngoài hay giữ size mới cứu được tài khoản.', kind: 'alert', accent: 'red' }
        },
        {
          id: 'zone-2-crowd',
          kicker: 'TÂM LÝ ĐÁM ĐÔNG',
          heading: 'ĐÁM ĐÔNG FOMO & CÁI BẪY TÂM LÝ',
          accent: 'red',
          image: '@assets/illustrations/trading/sl-scissors-cut.png',
          narration: [
            'Đuổi theo cây nến tin tức lúc này rất dễ dính *cắt lỗ* liên tiếp hoặc trượt giá nặng ngoài dự kiến.'
          ],
          badge: { text: 'TRÁNH ĐUỔI TIN', color: 'red', style: 'circle' },
          callout: { text: 'FOMO đuổi nến tin = Tự đưa stop loss vào vùng trượt giá.', kind: 'alert', accent: 'red' },
          sfx: { kind: 'sl-alert', matchPhrase: 'cắt lỗ', gain: 0.52 }
        },
        {
          id: 'zone-3-system',
          kicker: 'CƠ CHẾ BẢO VỆ HỆ THỐNG',
          heading: 'CÁCH HỆ THỐNG BÓT XỬ LÝ',
          accent: 'green',
          image: '@assets/illustrations/trading/maxdd-risk-shield.png',
          narration: [
            'Thay vì đoán đỉnh đáy theo tin, hệ thống giữ nguyên *phòng thủ* bằng bộ lọc spread và khối lượng cố định.'
          ],
          badge: { text: 'KHÓA RỦI RO 1%', color: 'green', style: 'circle' },
          callout: { text: 'Kỷ luật lọc spread quan trọng hơn mọi dự đoán tin tức.', kind: 'note', accent: 'green' },
          sfx: { kind: 'tp-bot', matchPhrase: 'phòng thủ', gain: 0.55 }
        },
        {
          id: 'zone-4-takeaway',
          kicker: 'CHUỖI KIỂM CHỨNG 100 LỆNH',
          heading: 'BÀI HỌC CHO 100 LỆNH ĐẦU TIÊN',
          accent: 'green',
          image: '@assets/illustrations/trading/vps-single-chart.png',
          narration: [
            'Tin tức chỉ là phép thử áp lực, sống sót qua một trăm lệnh mới chứng minh hệ thống ổn định! [ngắt 0.45s] Bấm follow đón xem cụm lệnh tiếp theo.'
          ],
          badge: { text: 'GIỮ VỐN LÀ SỐ 1', color: 'green', style: 'underline' },
          cta: followCta('Đón xem các lệnh đóng thật tiếp theo', 'Theo dõi hành trình kiểm chứng bot tới lệnh #100')
        }
      ]
    };
  }

  if (template === 'topic') {
    return {
      ...base,
      zones: [
        {
          id: 'zone-1-paradox',
          kicker: 'TƯ DUY HỆ THỐNG ĐỊNH LƯỢNG',
          heading: 'VÌ SAO THẮNG ÍT VẪN CÓ LÃI?',
          accent: 'red',
          image: '@assets/illustrations/trading/bot-mt5-desk.png',
          narration: [
            'Nhiều người mới nghĩ phải thắng 80% mới kiếm được tiền... [ngắt 0.45s] nhưng thực tế lại ngược lại.'
          ],
          card: { label: 'NGHỊCH LÝ XÁC SUẤT', value: 'WIN 45% · VẪN LÃI', subtext: 'Nhờ tỷ lệ lời lỗ R:R bất đối xứng' },
          callout: { text: 'Thắng ít vẫn có lãi nếu mỗi lệnh thắng lớn hơn rõ rệt lệnh thua.', kind: 'note', accent: 'green' }
        },
        {
          id: 'zone-2-math',
          kicker: 'BÀI TOÁN XÁC SUẤT 10 LỆNH',
          heading: 'BÀI TOÁN 10 LỆNH THỰC TẾ',
          accent: 'red',
          image: '@assets/illustrations/trading/sl-scissors-cut.png',
          narration: [
            'Nếu thua 6 lệnh mất 6R, nhưng 4 lệnh đúng xu hướng mỗi lệnh ăn 2,5R là *chốt lời* +4R.'
          ],
          badge: { text: 'KỲ VỌNG DƯƠNG', color: 'green', style: 'circle' },
          callout: { text: 'Thua nhỏ -1R · Thắng +2.5R — sau 10 lệnh vẫn dương ròng +4R.', kind: 'note', accent: 'green' },
          sfx: { kind: 'tp-chime', matchPhrase: 'chốt lời', gain: 0.58 }
        },
        {
          id: 'zone-3-drawdown',
          kicker: 'KỶ LUẬT TRONG CHUỖI THUA',
          heading: 'VƯỢT QUA CHUỖI THUA LIÊN TIẾP',
          accent: 'red',
          image: '@assets/illustrations/trading/maxdd-risk-shield.png',
          narration: [
            'Điều khó nhất không phải công thức, mà là không tự tay sửa Bot khi gặp chuỗi thua ngẫu nhiên.'
          ],
          callout: { text: 'Sửa thông số giữa chừng = Phá hỏng mẫu thống kê 100 lệnh!', kind: 'alert', accent: 'red' },
          notes: ['Tin vào phân bổ vốn đã kiểm thử']
        },
        {
          id: 'zone-4-action',
          kicker: 'CỘT MỐC KIỂM CHỨNG',
          heading: 'MỤC TIÊU CHUỖI 100 LỆNH',
          accent: 'green',
          image: '@assets/illustrations/trading/vps-single-chart.png',
          narration: [
            'Đủ 100 lệnh đóng thật trên MT5, mọi con số sẽ tự trả lời! [ngắt 0.45s] Bấm follow để đi cùng mình tới lệnh cuối cùng.'
          ],
          badge: { text: 'ĐỦ 100 LỆNH MỚI CHẤM ĐIỂM', color: 'green', style: 'underline' },
          cta: followCta('Theo dõi tới cột mốc lệnh #100', 'Phân tích số liệu MT5 trung thực từng chặng')
        }
      ]
    };
  }

  if (template === 'weekly-100') {
    return {
      ...base,
      zones: [
        {
          id: 'zone-1-week-overview',
          kicker: 'BÁO CÁO CUỐI TUẦN · MT5',
          heading: 'TỔNG KẾT TUẦN · HÀNH TRÌNH 100 LỆNH',
          accent: 'green',
          image: '@assets/illustrations/trading/bot-mt5-desk.png',
          narration: [
            'Cuối tuần nhìn lại bảng thống kê thật từ tài khoản MT5 sau thêm 1 tuần giao dịch thực chiến.'
          ],
          card: { label: 'TIẾN ĐỘ HIỆN TẠI', value: '015 / 100 LỆNH', subtext: 'Tổng kết trung thực mọi lệnh đã đóng' },
          callout: { text: 'Cuối tuần không mở lệnh — Dành trọn thời gian đọc dữ liệu thật.', kind: 'note', accent: 'green' }
        },
        {
          id: 'zone-2-best-win',
          kicker: 'LỆNH TỐT NHẤT TUẦN',
          heading: 'ĐIỂM SÁNG ĐÁNG NHỚ TRONG TUẦN',
          accent: 'green',
          image: '@assets/illustrations/trading/tp-breakout-chest.png',
          narration: [
            'Cú bắt sóng đẹp nhất tuần đạt mục tiêu *chốt lời* gọn gàng, bù trọn cho những nhịp nhiễu đầu tuần.'
          ],
          badge: { text: '+2.8R · CHỐT LỜI', color: 'green', style: 'circle' },
          callout: { text: 'Một lệnh giữ đúng kỳ vọng bù lại toàn bộ chi phí cắt lỗ trong tuần.', kind: 'note', accent: 'green' },
          sfx: { kind: 'tp-fanfare', matchPhrase: 'chốt lời', gain: 0.56 }
        },
        {
          id: 'zone-3-friction',
          kicker: 'CHI PHÍ & TRƯỢT GIÁ',
          heading: 'LỆNH THUA & MA SÁT THỊ TRƯỜNG',
          accent: 'red',
          image: '@assets/illustrations/trading/wick-sweep-lens.png',
          narration: [
            'Những lệnh chạm *cắt lỗ* đều được ghi nhận đầy đủ cả phí và độ trượt giá để đánh giá sát nhất.'
          ],
          badge: { text: 'CHẤP NHẬN MA SÁT', color: 'red', style: 'circle' },
          callout: { text: 'Không giấu lệnh lỗ · Cộng đủ spread, commission vào từng R.', kind: 'alert', accent: 'red' },
          sfx: { kind: 'sl-shield', matchPhrase: 'cắt lỗ', gain: 0.54 }
        },
        {
          id: 'zone-4-equity',
          kicker: 'QUẢN TRỊ RỦI RO',
          heading: 'ĐƯỜNG CONG VỐN & PHANH MAXDD',
          accent: 'green',
          image: '@assets/illustrations/trading/maxdd-risk-shield.png',
          narration: [
            'Nhìn vào đường cong vốn tích lũy, mức sụt giảm tối đa vẫn nằm gọn trong vùng kiểm soát an toàn.'
          ],
          card: { label: 'ĐỘ ỔN ĐỊNH HỆ THỐNG', value: 'MAXDD -2.1%', subtext: 'Đúng kỷ luật rủi ro 1% mỗi lệnh' },
          notes: ['Giữ vốn mượt — tự tin đi hết 100 lệnh']
        },
        {
          id: 'zone-5-close',
          kicker: 'KẾT THÚC TUẦN GIAO DỊCH',
          heading: 'CHỐT TUẦN · HẸN TUẦN SAU CHẠY TIẾP',
          accent: 'green',
          image: '@assets/illustrations/trading/vps-single-chart.png',
          narration: [
            'Đóng máy nghỉ cuối tuần và giữ nguyên kỷ luật trên một biểu đồ duy nhất! [ngắt 0.45s] Nhấn follow để xem tổng kết tuần tới.'
          ],
          badge: { text: 'HẸN LỆNH TIẾP THEO', color: 'green', style: 'underline' },
          cta: followCta('Theo dõi tuần tiếp theo hướng tới #100', 'Cập nhật lịch sử lệnh thật vào mỗi cuối tuần')
        }
      ]
    };
  }

  const isWeekly = template === 'weekly';

  if (isWeekly) {
    return {
      ...base,
      zones: [
        {
          id: 'zone-1-overview',
          heading: 'TỔNG QUAN TUẦN GIAO DỊCH MT5',
          accent: 'red',
          image: '@assets/illustrations/trading/bot-mt5-desk.png',
          imageSide: 'left',
          narration: [
            'Tuần này Bot MT5 vận hành trọn vẹn 5 phiên từ thứ hai đến thứ sáu.',
            'Tổng cộng 4 lệnh hợp lệ theo đúng bộ lọc xu hướng và kỷ luật vốn 1%.'
          ],
          card: { label: 'THỐNG KÊ TUẦN', value: '4 LỆNH · +3.0R', subtext: '2 thắng · 1 hòa · 1 cắt lỗ' },
          notes: ['Rủi ro cố định 1% / lệnh']
        },
        {
          id: 'zone-2-loss',
          heading: 'ĐIỂM CẮT LỖ KỶ LUẬT ĐẦU TUẦN',
          accent: 'red',
          image: '@assets/illustrations/trading/sl-scissors-cut.png',
          imageSide: 'left',
          arrowToBadge: true,
          narration: [
            'Thứ ba Bot chạm *cắt lỗ* ở nhịp đảo chiều nhanh, dừng đúng -1R không do dự.'
          ],
          subhead: 'Tuân thủ SL cứng theo ATR',
          badge: { text: '-1.0R · CẮT LỖ SẠCH', color: 'red', style: 'circle' },
          notes: ['Cắt sớm bảo vệ tâm lý cho nhịp sau'],
          sfx: { kind: 'sl-shield', matchPhrase: 'cắt lỗ', gain: 0.58 }
        },
        {
          id: 'zone-3-win',
          heading: 'NHỊP BREAKOUT BÙ SẠCH LỆNH LỖ',
          accent: 'green',
          image: '@assets/illustrations/trading/tp-breakout-chest.png',
          imageSide: 'right',
          narration: [
            'Đến phiên thứ năm, giá bứt phá đúng cấu trúc giúp Bot *chốt lời* +4R trọn vẹn.'
          ],
          subhead: 'Gồng lãi đúng kế hoạch R:R',
          badge: { text: '+4.0R · CHỐT LỜI', color: 'green', style: 'circle' },
          notes: ['Một lệnh đúng xu hướng nuôi cả tuần'],
          sfx: { kind: 'tp-chime', matchPhrase: 'chốt lời', gain: 0.62 }
        },
        {
          id: 'zone-4-friction',
          heading: 'BÀI HỌC TRƯỢT GIÁ & RÂU NẾN',
          accent: 'red',
          image: '@assets/illustrations/trading/wick-sweep-lens.png',
          imageSide: 'left',
          narration: [
            'Có một lệnh bị quét sát mép chỉ *0,5 pip* vì độ giãn spread đầu phiên.'
          ],
          subhead: 'Chấp nhận ma sát thực tế Live',
          badge: { text: 'SLIPPAGE 0.5 PIP', color: 'red', style: 'circle' },
          callout: 'Không sửa thông số vì một cú râu nến ngẫu nhiên!'
        },
        {
          id: 'zone-5-maxdd',
          heading: 'CƠ CHẾ PHANH VỐN TỰ ĐỘNG',
          accent: 'red',
          image: '@assets/illustrations/trading/maxdd-risk-shield.png',
          imageSide: 'right',
          narration: [
            'Khi có nhịp sụt giảm ngắn, *phanh vốn* tự hạ khối lượng để đường cong tài khoản luôn mượt.'
          ],
          card: { label: 'SỤT GIẢM TỐI ĐA', value: 'MAXDD -1.8%', subtext: 'Tự động thu nhỏ Lot khi rung lắc' },
          notes: ['Giữ vốn sống sót — chờ sóng lớn']
        },
        {
          id: 'zone-6-discipline',
          heading: 'CHỐT TUẦN · ĐÓNG MÁY NGHỈ NGƠI',
          accent: 'green',
          image: '@assets/illustrations/trading/vps-single-chart.png',
          imageSide: 'left',
          narration: [
            'Cuối tuần khóa biểu đồ và buông bàn phím để thị trường nghỉ ngơi, hẹn tuần sau chạy tiếp!'
          ],
          subhead: { text: 'Kỷ luật vận hành 1 Chart VPS', color: 'red' },
          badge: { text: 'KẾT TUẦN DƯƠNG +3.0R', color: 'green', style: 'underline' },
          notes: ['Cuối tuần không giao dịch — Chỉ tổng kết!']
        }
      ]
    };
  }

  return {
    ...base,
    zones: [
      {
        id: 'zone-1-context',
        heading: 'NHẬT KÝ PHIÊN BOT MT5 HÔM NAY',
        accent: 'red',
        image: '@assets/illustrations/trading/bot-mt5-desk.png',
        imageSide: 'left',
        narration: [
          'Hôm nay Bot MT5 quét thị trường và chỉ vào đúng 2 lệnh khi tín hiệu hội tụ đủ.'
        ],
        card: { label: 'KẾ HOẠCH PHIÊN', value: '2 LỆNH · RISK 1%', subtext: 'Không có tín hiệu đẹp thì đứng ngoài' },
        notes: ['Kiên nhẫn chờ điểm vào chất lượng']
      },
      {
        id: 'zone-2-trade-sl',
        heading: 'LỆNH 1 · CẮT LỖ DỨT KHOÁT',
        accent: 'red',
        image: '@assets/illustrations/trading/sl-scissors-cut.png',
        imageSide: 'left',
        arrowToBadge: true,
        narration: [
          'Lệnh đầu tiên giá đảo chiều, Bot tự chạm *cắt lỗ* cứng -1R để bảo toàn tài khoản.'
        ],
        subhead: 'Dừng lỗ tự động — Không dời SL',
        badge: { text: '-1.0R · CẮT LỖ', color: 'red', style: 'circle' },
        notes: ['Thua nhỏ là một phần của hệ thống'],
        sfx: { kind: 'sl-shield', matchPhrase: 'cắt lỗ', gain: 0.58 }
      },
      {
        id: 'zone-3-trade-tp',
        heading: 'LỆNH 2 · CHỐT LỜI ĐÚNG SÓNG',
        accent: 'green',
        image: '@assets/illustrations/trading/tp-breakout-chest.png',
        imageSide: 'right',
        narration: [
          'Sang phiên Mỹ, lệnh thứ hai đi đúng xu hướng và *chốt lời* +3R rất gọn gàng.'
        ],
        subhead: 'Tỷ lệ R:R 1:3 giữ nguyên kỷ luật',
        badge: { text: '+3.0R · CHỐT LỜI', color: 'green', style: 'circle' },
        notes: ['Kéo lại toàn bộ lệnh lỗ và có lãi'],
        sfx: { kind: 'tp-chime', matchPhrase: 'chốt lời', gain: 0.62 }
      },
      {
        id: 'zone-4-lesson',
        heading: 'BÀI HỌC QUẢN TRỊ CẢM XÚC',
        accent: 'green',
        image: '@assets/illustrations/trading/maxdd-risk-shield.png',
        imageSide: 'left',
        narration: [
          'Kết ngày +2R nhờ phân bổ vốn đều tay và tuyệt đối không can thiệp cảm tính!'
        ],
        subhead: { text: 'Phân bổ vốn chuẩn · Tâm lý vững', color: 'red' },
        badge: { text: 'KẾT NGÀY +2.0R', color: 'green', style: 'underline' },
        notes: ['Tin vào xác suất dài hạn của hệ thống']
      }
    ]
  };
}
