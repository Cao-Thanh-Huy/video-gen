import {
  BGM_PRESET_MAP,
  EpisodeSchema,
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

function toLines(narration) {
  const arr = Array.isArray(narration) ? narration : [narration];
  return arr.map(s => String(s || '').trim()).filter(Boolean);
}

function splitExpectedSentences(lines) {
  const out = [];
  for (const line of lines) {
    if (line.length <= 185) {
      out.push(line);
    } else {
      for (const part of line.split(/(?<=[.?!…])\s+/)) {
        const clean = part.trim();
        if (clean) out.push(clean);
      }
    }
  }
  return out;
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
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

export function computeTtsSignature(voiceCfg = {}, script = '') {
  return sha256(JSON.stringify({
    script,
    provider: voiceCfg.provider || 'vieneu',
    voiceId: voiceCfg.voiceId || 'Hải Đăng',
    rate: voiceCfg.rate || '',
    pitch: voiceCfg.pitch || '',
    refAudio: voiceCfg.refAudio || '',
    refText: voiceCfg.refText || ''
  }));
}

function computeZoneTimings(zones, lead, tail, wordsData, voiceDurationSec) {
  const sentCounts = [];
  const wordCounts = [];
  for (const z of zones) {
    const lines = toLines(z.narration);
    const sents = splitExpectedSentences(lines);
    sentCounts.push(sents.length);
    wordCounts.push(Math.max(1, countWords(lines.join(' '))));
  }

  const sentOffsets = [];
  const wordOffsets = [];
  let sAcc = 0;
  let wAcc = 0;
  for (let i = 0; i < zones.length; i++) {
    sentOffsets.push(sAcc);
    wordOffsets.push(wAcc);
    sAcc += sentCounts[i];
    wAcc += wordCounts[i];
  }

  const totalExpectedSentences = sAcc;
  const totalExpectedWords = Math.max(1, wAcc);
  const sentences = wordsData?.sentences || [];
  const words = wordsData?.words || [];

  const starts = [0];
  let totalDuration;

  if (voiceDurationSec > 0) {
    totalDuration = Number((voiceDurationSec + lead + tail).toFixed(3));
    if (sentences.length === totalExpectedSentences && sentences.length > 0) {
      for (let i = 1; i < zones.length; i++) {
        const idx = Math.min(sentences.length - 1, sentOffsets[i]);
        const prev = starts[i - 1];
        starts.push(Math.max(Number((prev + 1.2).toFixed(2)), Number((lead + sentences[idx].start - 0.12).toFixed(2))));
      }
    } else if (words.length > 0) {
      for (let i = 1; i < zones.length; i++) {
        const idx = Math.min(words.length - 1, Math.round((wordOffsets[i] / totalExpectedWords) * words.length));
        const prev = starts[i - 1];
        starts.push(Math.max(Number((prev + 1.2).toFixed(2)), Number((lead + words[idx].start - 0.12).toFixed(2))));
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

function buildZoneLayers({ zone, index, totalZones, shotDur, plane, badgeFromLocal }) {
  const accentColor = ACCENT_HEX[zone.accent || 'red'] || '#DC2626';
  const headingFrom = index === 0 ? 0 : 0.35;
  const underFrom = index === 0 ? 0.90 : 1.10;
  const layers = [];

  if (plane.isPortrait) {
    layers.push(
      { type: 'text', text: zone.heading, font: 'hand', size: 46, color: '#1E1C1A', x: 100, y: 120, w: 1080, align: 'center', from: headingFrom, handWrite: true, writeDuration: 0.95 },
      { type: 'underline', x: 240, y: 196, w: 800, color: accentColor, lineWidth: 7, from: underFrom, keys: [{ t: underFrom, progress: 0 }, { t: underFrom + 0.4, progress: 1, easing: 'out' }] },
      { type: 'sketch_image', path: zone.image, x: 260, y: 270, w: 760, h: 570, from: 0.70, drawDuration: 2.50, colorReveal: 'brush' }
    );

    let y = 910;
    if (zone.subhead) {
      const sh = typeof zone.subhead === 'string' ? { text: zone.subhead, color: 'muted' } : zone.subhead;
      layers.push({ type: 'text', text: sh.text, font: 'hand', size: 38, color: SUBHEAD_HEX[sh.color || 'muted'], x: 120, y, w: 1040, align: 'center', from: 2.10, handWrite: true, writeDuration: 0.90 });
      y += 95;
    }
    if (zone.card) {
      layers.push({
        type: 'stat_card',
        label: zone.card.label,
        value: zone.card.value,
        subtext: zone.card.subtext,
        x: 240,
        y,
        w: 800,
        h: 210,
        accentColor: ACCENT_HEX[zone.card.accent || zone.accent || 'red'],
        from: 2.30,
        keys: [{ t: 2.30, alpha: 0, scale: 0.90 }, { t: 2.75, alpha: 1, scale: 1, easing: 'bounce' }]
      });
      y += 245;
    }
    if (zone.badge) {
      const bColor = ACCENT_HEX[zone.badge.color || zone.accent || 'red'];
      layers.push({ type: 'text', text: zone.badge.text, font: 'hand', size: 52, color: bColor, x: 120, y, w: 1040, align: 'center', from: badgeFromLocal, handWrite: true, writeDuration: 0.85 });
      if (zone.badge.style === 'underline') {
        layers.push({ type: 'underline', x: 280, y: y + 70, w: 720, color: bColor, lineWidth: 7, from: badgeFromLocal + 0.55, keys: [{ t: badgeFromLocal + 0.55, progress: 0 }, { t: badgeFromLocal + 1.0, progress: 1, easing: 'out' }] });
      } else {
        layers.push({ type: 'circle_highlight', x: 240, y: y - 16, w: 800, h: 104, color: bColor, lineWidth: 6, from: badgeFromLocal + 0.55, keys: [{ t: badgeFromLocal + 0.55, progress: 0 }, { t: badgeFromLocal + 1.05, progress: 1, easing: 'out' }] });
      }
      y += 140;
    }
    if (zone.callout) {
      const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'alert' } : zone.callout;
      const coFrom = Number(Math.max(2.6, Math.min(shotDur - 1.5, badgeFromLocal + 1.05)).toFixed(2));
      layers.push({
        type: 'callout', kind: co.kind || 'alert', tailDir: 'none', text: co.text,
        x: 160, y, w: 960, size: 34, from: coFrom,
        keys: [{ t: coFrom, alpha: 0, scale: 0.90 }, { t: coFrom + 0.4, alpha: 1, scale: 1, easing: 'bounce' }]
      });
      y += 160;
    }
    for (const [nIdx, note] of (zone.notes || []).entries()) {
      const nFrom = Number(Math.min(shotDur - 1.0, badgeFromLocal + 1.10 + nIdx * 0.95).toFixed(2));
      layers.push({ type: 'text', text: note, font: 'hand', size: 36, color: nIdx === 0 && !zone.card && !zone.badge ? '#1E1C1A' : '#57534E', x: 120, y, w: 1040, align: 'center', from: nFrom, handWrite: true, writeDuration: 0.90 });
      y += 72;
    }
    return layers;
  }

  // Bố cục ngang 16:9 (1280x720) bám sát tọa độ an toàn đã kiểm chứng trên S00
  const side = zone.imageSide || (index % 2 === 1 && index < totalZones - 1 ? 'right' : 'left');
  const titleSize = zone.heading.length > 30 ? 40 : 42;
  const underW = Math.min(760, Math.max(420, Math.round(zone.heading.length * 20.5)));

  layers.push(
    { type: 'text', text: zone.heading, font: 'hand', size: titleSize, color: '#1E1C1A', x: 75, y: 44, w: 1040, align: 'left', from: headingFrom, handWrite: true, writeDuration: 0.95 },
    { type: 'underline', x: 75, y: 98, w: underW, color: accentColor, lineWidth: 6, from: underFrom, keys: [{ t: underFrom, progress: 0 }, { t: underFrom + 0.4, progress: 1, easing: 'out' }] }
  );

  if (side === 'left') {
    layers.push({ type: 'sketch_image', path: zone.image, x: 70, y: 135, w: 500, h: 375, from: 0.70, drawDuration: 2.60, colorReveal: 'brush' });
  } else {
    layers.push({ type: 'sketch_image', path: zone.image, x: 685, y: 130, w: 510, h: 382, from: 0.70, drawDuration: 2.50, colorReveal: 'brush' });
  }

  const colX = side === 'left' ? (zone.arrowToBadge ? 705 : 615) : 75;
  const colW = side === 'left' ? (zone.arrowToBadge ? 525 : 600) : 565;
  let cursorY = 165;

  if (zone.subhead) {
    const sh = typeof zone.subhead === 'string' ? { text: zone.subhead, color: 'muted' } : zone.subhead;
    layers.push({
      type: 'text',
      text: sh.text,
      font: 'hand',
      size: 30,
      color: SUBHEAD_HEX[sh.color || 'muted'],
      x: colX,
      y: cursorY,
      w: colW,
      align: 'left',
      from: 2.00,
      handWrite: true,
      writeDuration: 0.90
    });
    cursorY += 74;
  }

  if (zone.card) {
    const cardFrom = index === 0 ? 3.40 : 1.85;
    layers.push({
      type: 'stat_card',
      label: zone.card.label,
      value: zone.card.value,
      subtext: zone.card.subtext,
      x: colX,
      y: cursorY,
      w: Math.min(colW, 560),
      h: 172,
      accentColor: ACCENT_HEX[zone.card.accent || zone.accent || 'red'],
      from: cardFrom,
      keys: [{ t: cardFrom, alpha: 0, scale: 0.90 }, { t: cardFrom + 0.45, alpha: 1, scale: 1, easing: 'bounce' }]
    });
    cursorY += 205;
  }

  if (zone.badge) {
    const bColor = ACCENT_HEX[zone.badge.color || zone.accent || 'red'];
    const bSize = zone.badge.text.length > 20 ? 40 : 45;
    if (zone.arrowToBadge && side === 'left') {
      const aFrom = Number(Math.max(1.2, badgeFromLocal - 0.35).toFixed(2));
      layers.push({
        type: 'arrow',
        x: 590,
        y: cursorY + 28,
        w: 102,
        color: bColor,
        lineWidth: 6,
        from: aFrom,
        keys: [{ t: aFrom, progress: 0 }, { t: aFrom + 0.45, progress: 1, easing: 'out' }]
      });
    }
    layers.push({
      type: 'text',
      text: zone.badge.text,
      font: 'hand',
      size: bSize,
      color: bColor,
      x: colX,
      y: cursorY,
      w: colW,
      align: 'left',
      from: badgeFromLocal,
      handWrite: true,
      writeDuration: 0.85
    });
    if (zone.badge.style === 'underline') {
      layers.push({
        type: 'underline',
        x: colX,
        y: cursorY + 58,
        w: Math.min(colW, 540),
        color: bColor,
        lineWidth: 7,
        from: badgeFromLocal + 0.55,
        keys: [{ t: badgeFromLocal + 0.55, progress: 0 }, { t: badgeFromLocal + 1.00, progress: 1, easing: 'out' }]
      });
      cursorY += 98;
    } else {
      layers.push({
        type: 'circle_highlight',
        x: colX - 16,
        y: cursorY - 16,
        w: Math.min(colW + 15, 605),
        h: 88,
        color: bColor,
        lineWidth: 6,
        from: badgeFromLocal + 0.55,
        keys: [{ t: badgeFromLocal + 0.55, progress: 0 }, { t: badgeFromLocal + 1.05, progress: 1, easing: 'out' }]
      });
      cursorY += 108;
    }
  }

  if (zone.callout) {
    const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'alert' } : zone.callout;
    const coFrom = Number(Math.max(2.6, Math.min(shotDur - 1.4, badgeFromLocal + 1.05)).toFixed(2));
    layers.push({
      type: 'callout',
      kind: co.kind || 'alert',
      tailDir: side === 'left' ? 'left' : 'right',
      text: co.text,
      x: colX,
      y: cursorY,
      w: Math.min(colW, 565),
      size: 27,
      from: coFrom,
      keys: [{ t: coFrom, alpha: 0, scale: 0.90 }, { t: coFrom + 0.40, alpha: 1, scale: 1, easing: 'bounce' }]
    });
    cursorY += 120;
  }

  for (const [nIdx, note] of (zone.notes || []).entries()) {
    const nBase = zone.card ? 4.40 : (zone.badge ? badgeFromLocal + 1.15 : 3.00);
    const nFrom = Number(Math.max(1.8, Math.min(shotDur - 1.0, nBase + nIdx * 0.95)).toFixed(2));
    layers.push({
      type: 'text',
      text: note,
      font: 'hand',
      size: 31,
      color: nIdx === 0 && !zone.badge ? '#1E1C1A' : '#57534E',
      x: colX,
      y: cursorY,
      w: colW,
      align: 'left',
      from: nFrom,
      handWrite: true,
      writeDuration: 0.90
    });
    cursorY += 54;
  }

  return layers;
}

export function compileEpisodeToManifest(episodeInput, { wordsData = null, voiceDurationSec = 0 } = {}) {
  const ep = EpisodeSchema.parse(episodeInput);
  const isPortrait = ep.ratio === '9:16';
  const width = isPortrait ? 1080 : 1920;
  const height = isPortrait ? 1920 : 1080;
  const plane = getDesignPlane(width, height);
  const lead = ep.voice?.lead ?? 0.15;
  const tail = ep.voice?.tail ?? (ep.zoomOutAtEnd ? 3.15 : 0.6);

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
      sfx.push({ time: 0.08, kind: 'marker', gain: 0.11 });
    } else {
      sfx.push({ time: Number(Math.max(0.05, start - 0.06).toFixed(2)), kind: 'swoosh', gain: 0.14 });
      sfx.push({ time: Number((start + 0.30).toFixed(2)), kind: 'marker', gain: 0.11 });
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

    let cameraKeys = [
      { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
      { t: Number((dur * 0.52).toFixed(2)), x: i % 2 === 0 ? 18 : -20, y: i % 2 === 0 ? -6 : 6, zoom: 1.04, easing: 'smooth' },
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
      transition: 'cut',
      boardZone: zonesXY[i],
      connectorFromPrev: i > 0,
      camera: { keys: cameraKeys },
      layers: buildZoneLayers({ zone, index: i, totalZones: ep.zones.length, shotDur: dur, plane, badgeFromLocal })
    });
  }

  let bgm = { path: BGM_PRESET_MAP.B1, gain: 0.50, ducking: true };
  if (ep.bgm?.path) {
    bgm = { path: ep.bgm.path, gain: ep.bgm.gain ?? 0.50, ducking: ep.bgm.ducking ?? true };
  } else if (ep.bgm?.preset) {
    if (ep.bgm.preset in BGM_PRESET_MAP) {
      bgm = { path: BGM_PRESET_MAP[ep.bgm.preset], gain: ep.bgm.gain ?? 0.50, ducking: ep.bgm.ducking ?? true };
    } else {
      bgm = { procedural: ep.bgm.preset, gain: ep.bgm.gain ?? 0.50, ducking: ep.bgm.ducking ?? true };
    }
  }

  return {
    version: 1,
    mode: 'whiteboard',
    title: ep.title,
    style: 'whiteboard',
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
      provider: ep.voice.provider,
      voiceId: ep.voice.voiceId,
      ...(ep.voice.rate ? { rate: ep.voice.rate } : {}),
      ...(ep.voice.pitch ? { pitch: ep.voice.pitch } : {}),
      ...(ep.voice.refAudio ? { refAudio: ep.voice.refAudio } : {}),
      ...(ep.voice.refText ? { refText: ep.voice.refText } : {}),
      lead,
      tail
    },
    bgm,
    captionConfig: {
      mode: ep.captions.mode,
      font: 'sansBold',
      size: isPortrait ? 50 : 42
    },
    captions,
    sfx,
    shots
  };
}

export function createEpisodeTemplate(slug, { template = 'daily', bgmPreset, ratio = '16:9', voiceId = 'Hải Đăng' } = {}) {
  const isWeekly = template === 'weekly';
  const chosenBgm = bgmPreset || (isWeekly ? 'B7' : 'B1');

  if (isWeekly) {
    return {
      version: 1,
      title: `Tổng Kết Tuần Bot MT5 (${slug})`,
      template: 'weekly',
      ratio,
      fps: 30,
      zoomOutAtEnd: true,
      hand: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
      voice: { provider: 'vieneu', voiceId, lead: 0.15, tail: 3.15 },
      bgm: { preset: chosenBgm, gain: 0.50, ducking: true },
      captions: { mode: 'none' },
      zones: [
        {
          id: 'zone-1-overview',
          heading: 'TỔNG QUAN TUẦN GIAO DỊCH MT5',
          accent: 'red',
          image: '@assets/illustrations/trading/bot-mt5-desk.png',
          imageSide: 'left',
          narration: [
            'Tuần này bót em ti năm vận hành trọn vẹn năm phiên từ thứ hai đến thứ sáu.',
            'Tổng cộng bốn lệnh hợp lệ theo đúng bộ lọc xu hướng và kỷ luật vốn một phần trăm.'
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
            'Thứ ba bót chạm *cắt lỗ* ở nhịp đảo chiều nhanh, dừng đúng âm một Rờ không do dự.'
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
            'Đến phiên thứ năm, giá bứt phá đúng cấu trúc giúp bót *chốt lời* dương bốn Rờ trọn vẹn.'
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
            'Có một lệnh bị quét sát mép chỉ *nửa píp* vì độ giãn spread đầu phiên.'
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
          notes: ['Giữ vốn sống sót -> Chờ sóng lớn']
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
    version: 1,
    title: `Nhật Ký Bot MT5 (${slug})`,
    template: 'daily',
    ratio,
    fps: 30,
    zoomOutAtEnd: true,
    hand: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
    voice: { provider: 'vieneu', voiceId, lead: 0.15, tail: 3.15 },
    bgm: { preset: chosenBgm, gain: 0.50, ducking: true },
    captions: { mode: 'none' },
    zones: [
      {
        id: 'zone-1-context',
        heading: 'NHẬT KÝ PHIÊN BOT MT5 HÔM NAY',
        accent: 'red',
        image: '@assets/illustrations/trading/bot-mt5-desk.png',
        imageSide: 'left',
        narration: [
          'Hôm nay bót em ti năm quét thị trường và chỉ vào đúng hai lệnh khi tín hiệu hội tụ đủ.'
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
          'Lệnh đầu tiên giá đảo chiều, bót tự chạm *cắt lỗ* cứng âm một Rờ để bảo toàn tài khoản.'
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
          'Sang phiên Mỹ, lệnh thứ hai đi đúng xu hướng và *chốt lời* dương ba Rờ rất gọn gàng.'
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
          'Kết ngày dương hai Rờ nhờ phân bổ vốn đều tay và tuyệt đối không can thiệp cảm tính!'
        ],
        subhead: { text: 'Phân bổ vốn chuẩn · Tâm lý vững', color: 'red' },
        badge: { text: 'KẾT NGÀY +2.0R', color: 'green', style: 'underline' },
        notes: ['Tin vào xác suất dài hạn của hệ thống']
      }
    ]
  };
}
