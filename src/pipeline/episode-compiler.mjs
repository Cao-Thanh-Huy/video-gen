import {
  BGM_PRESET_MAP,
  SERIES_100_TEMPLATES,
  parseEpisode,
  getDesignPlane
} from '../core/schema.mjs';
import { sha256 } from '../core/cache.mjs';
import { buildCaptionsFromWords } from '../engine/captions.mjs';
import { computeTradeRMeterBounds } from '../engine/live-charts.mjs';

const ACCENT_HEX = Object.freeze({
  red: '#DC2626',
  green: '#15803D',
  amber: '#D97706',
  sky: '#0284C7',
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
    version: 'v9-natural-pacing-ro',
    script,
    zonesPayload,
    provider: 'vieneu',
    voiceId: voiceCfg.voiceId || 'Hải Đăng',
    speed: Number(voiceCfg.speed ?? 1.0),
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

function resolveEffectiveLayout(zone) {
  if (zone.layout && zone.layout !== 'auto') return zone.layout;
  if (zone.coldOpen) return 'cold-open';
  if (zone.tradeData) return 'chart-focus';
  if (zone.equityData) return 'equity-scoreboard';
  if (zone.compare) return 'split-compare';
  if (Array.isArray(zone.steps) && zone.steps.length > 0) return 'timeline-steps';
  if (Array.isArray(zone.kpis) && zone.kpis.length >= 2) return 'hero-hook';
  return 'classic';
}

function enrichZonesWithMt5Context(zones, mt5Context) {
  if (!mt5Context || !Array.isArray(mt5Context.trades)) return zones;
  const tradeByImg = new Map();
  const tradeByNo = new Map();
  for (const t of mt5Context.trades) {
    if (t.chartImage) tradeByImg.set(t.chartImage, t);
    if (typeof t.tradeNo === 'number') tradeByNo.set(t.tradeNo, t);
  }

  // Xây chuỗi equityData tổng hợp từ các lệnh trong mt5Context
  const buildEquityData = () => {
    const trades = [...mt5Context.trades].sort((a, b) => (a.tradeNo || 0) - (b.tradeNo || 0));
    if (!trades.length) return null;
    const stats = mt5Context.ledgerStats || {};
    const first = trades[0];
    const initBal = Number(
      (typeof first.balanceAfter === 'number' ? first.balanceAfter - Number(first.netProfit || 0) : 1000).toFixed(2)
    );
    const series = [initBal];
    const results = [];
    for (const t of trades) {
      series.push(Number(t.balanceAfter ?? (series.at(-1) + Number(t.netProfit || 0))));
      const net = Number(t.netProfit || 0);
      results.push(net > 0.01 ? 'W' : net < -0.01 ? 'L' : 'B');
    }
    return {
      initialBalance: initBal,
      targetTrades: Number(stats.targetTrades || 100),
      series,
      results,
      winRatePct: Number(stats.winRatePct ?? 0),
      totalR: Number(stats.totalR ?? 0),
      maxDdPct: Number(stats.maxDrawdownPct ?? 0)
    };
  };

  const sharedEquity = buildEquityData();

  return zones.map((zone, idx) => {
    if (zone.layout && zone.layout !== 'auto' && zone.layout === 'classic') return zone;
    let enriched = zone;

    // Hook mở màn gây tò mò (Curiosity Gap): thay thẻ lộ kết quả lãi/lỗ sớm bằng 3 ô bí ẩn ?/?/?
    if (idx === 0 && !zone.tradeData && !zone.equityData && !zone.mysteryTrades && mt5Context.trades.length > 0) {
      enriched = {
        ...enriched,
        mysteryTrades: mt5Context.trades.slice(0, 3).map(t => ({
          tradeNo: t.tradeNo,
          symbol: t.symbol,
          side: t.side
        }))
      };
    }

    if (!zone.tradeData && zone.image) {
      let matched = tradeByImg.get(zone.image);
      if (!matched) {
        const m = String(zone.image).match(/trade-wave-(\d+)\.png$/i);
        if (m) matched = tradeByNo.get(Number(m[1]));
      }
      if (matched) {
        enriched = { ...enriched, tradeData: matched };
      }
    }

    if (!enriched.equityData && sharedEquity && /equity-\d+\.png$/i.test(enriched.image || '')) {
      enriched = { ...enriched, equityData: sharedEquity };
    }

    return enriched;
  });
}

function pushHeaderLayers(
  layers,
  {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare = false,
    isFeed45 = false,
    cx,
    topY,
    accentColor,
    initialHeading = null,
    revealAt = null,
    revealAccentColor = null
  }
) {
  const isCompactFeed = isSquare || isFeed45;
  const kickerH = zone.kicker ? (isPortrait ? 44 : (isFeed45 ? 38 : (isSquare ? 34 : 26))) : 0;
  const underOffset = isPortrait ? 70 : (isFeed45 ? 62 : (isSquare ? 58 : 48));
  const seqHeadingFrom = index === 0 ? 0.12 : 0.24;
  const headWriteDur = Number(Math.min(0.68, Math.max(0.48, shotDur * 0.068)).toFixed(2));
  const seqUnderFrom = Number((seqHeadingFrom + headWriteDur + 0.06).toFixed(2));
  const underDur = 0.34;

  let headerCurY = topY;
  if (zone.kicker) {
    layers.push({
      type: 'text',
      text: zone.kicker,
      font: 'sansBold',
      size: isPortrait ? 26 : (isFeed45 ? 24 : (isSquare ? 22 : 18)),
      color: 'muted',
      x: cx,
      y: headerCurY,
      w: isPortrait || isCompactFeed ? 1140 : 1120,
      align: 'center',
      from: seqHeadingFrom,
      enter: 'fade',
      enterDuration: 0.22
    });
    headerCurY += kickerH;
  }

  const displayHeading = initialHeading || zone.heading;
  const hasRevealSwap = Boolean(initialHeading && typeof revealAt === 'number' && initialHeading !== zone.heading);
  const longestLen = Math.max(displayHeading.length, zone.heading.length);
  const titleSize = isPortrait
    ? (longestLen > 28 ? 44 : 48)
    : (isFeed45
        ? (longestLen > 30 ? 42 : 46)
        : (isSquare
            ? (longestLen > 32 ? 40 : 44)
            : (longestLen > 34 ? 34 : 38)));
  const underW = isPortrait
    ? Math.min(820, Math.max(460, Math.round(longestLen * 22)))
    : (isCompactFeed
        ? Math.min(800, Math.max(440, Math.round(longestLen * 20)))
        : Math.min(700, Math.max(380, Math.round(longestLen * 18))));

  // Vệt bút dạ quang: nếu có chống spoiler thì quét đúng khoảnh khắc chốt kết quả (revealAt)
  const hlW = Math.min(360, Math.max(190, Math.round(underW * 0.48)));
  layers.push({
    type: 'highlighter',
    x: Math.round(cx + underW * 0.02),
    y: headerCurY + 4,
    w: hlW,
    h: Math.round(titleSize * 1.06),
    from: hasRevealSwap ? Number(revealAt.toFixed(2)) : Number((seqHeadingFrom + headWriteDur * 0.55).toFixed(2)),
    drawDuration: 0.42
  });

  layers.push(
    {
      type: 'text',
      text: displayHeading,
      ...(hasRevealSwap ? { revealAt: Number(revealAt.toFixed(2)), revealText: zone.heading } : {}),
      font: 'hand',
      size: titleSize,
      color: 'ink',
      x: cx,
      y: headerCurY,
      w: 1140,
      align: 'center',
      from: seqHeadingFrom,
      handWrite: true,
      writeDuration: headWriteDur
    },
    {
      type: 'underline',
      x: cx - underW / 2,
      y: headerCurY + underOffset,
      w: underW,
      color: hasRevealSwap ? ACCENT_HEX.sky : accentColor,
      ...(hasRevealSwap && revealAccentColor ? { revealAt: Number(revealAt.toFixed(2)), revealColor: revealAccentColor } : {}),
      lineWidth: isPortrait ? 7 : (isCompactFeed ? 6.5 : 5.5),
      from: seqUnderFrom,
      keys: [
        { t: seqUnderFrom, progress: 0 },
        { t: Number((seqUnderFrom + underDur).toFixed(2)), progress: 1, easing: 'smooth' }
      ]
    }
  );

  return {
    contentTopY: headerCurY + underOffset + (isPortrait ? 28 : (isFeed45 ? 28 : (isSquare ? 24 : 22))),
    afterHeaderSec: Number((seqUnderFrom + underDur + 0.08).toFixed(2)),
    earlyContentSec: Number((seqHeadingFrom + headWriteDur - 0.04).toFixed(2))
  };
}

function buildChartFocusLayout({ zone, index, shotDur, plane, badgeFromLocal, verdictCueLocal = null, dramaCueLocal = null, accentColor, extraSfx, vfxEvents }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const cx = 640;
  const layers = [];
  const trade = zone.tradeData || {};
  const isWin = Number(trade.netProfit || 0) >= 0;
  const accentKey = isWin ? 'green' : 'red';

  // Tính mốc thời gian nội dung & mốc chốt kết quả TRƯỚC để đồng bộ tiêu đề không spoiler + nhịp nến
  const seqHeadingFrom = index === 0 ? 0.12 : 0.24;
  const headWriteDur = Number(Math.min(0.68, Math.max(0.48, shotDur * 0.068)).toFixed(2));
  const chartFrom = Number(Math.max(0.56, seqHeadingFrom + headWriteDur - 0.04).toFixed(2));

  // Khóa chính xác thời điểm nến cuối chạm TP/SL trùng khớp 100% lúc giọng đọc nói "chốt lời" / "cắt lỗ"
  const fallbackHit = Math.min(shotDur - 1.15, Math.max(chartFrom + 2.2, shotDur * 0.64));
  const targetHitLocal = verdictCueLocal !== null
    ? Math.min(shotDur - 0.72, Math.max(chartFrom + 1.8, verdictCueLocal))
    : fallbackHit;
  const chartDur = Number(Math.max(1.8, (targetHitLocal - chartFrom) / 0.96).toFixed(2));
  const hitLocalSec = Number((chartFrom + chartDur * 0.96).toFixed(2));

  // Tính dramaRatio để khóa cây nến quét sát SL / đỉnh xanh trùng khớp đúng lúc giọng đọc kể "quét ngược" / "xanh nhẹ"
  let dramaRatio = null;
  if (dramaCueLocal !== null && dramaCueLocal > chartFrom + 0.45 && dramaCueLocal < hitLocalSec - 0.65) {
    dramaRatio = Number(Math.min(0.68, Math.max(0.24, (dramaCueLocal - chartFrom) / chartDur)).toFixed(3));
  }

  // Tiêu đề trung tính không lộ kết quả (No-Spoiler): chỉ tiết lộ tiêu đề chốt thắng/thua đúng giây hitLocalSec!
  const tradeNoPad = String(trade.tradeNo || index).padStart(3, '0');
  const lotDisp = Number(trade.volume ?? trade.lot ?? 0.01).toFixed(2);
  const neutralHeading = trade.symbol
    ? `LỆNH #${tradeNoPad} · ${trade.symbol} ${String(trade.side || 'BUY').toUpperCase()} (${lotDisp} LOT)`
    : null;

  const { contentTopY } = pushHeaderLayers(layers, {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare,
    isFeed45,
    cx,
    topY: isPortrait ? 136 : (isFeed45 ? 84 : (isSquare ? 70 : 42)),
    accentColor,
    initialHeading: neutralHeading,
    revealAt: neutralHeading ? hitLocalSec : null,
    revealAccentColor: accentColor
  });

  // Đảo bố cục trái/phải xen kẽ (16:9); 1:1 & 4:5 đặt biểu đồ lớn phía trên + lưới 2 cột cân đối phía dưới
  const chartOnRight = !isPortrait && !isCompactFeed && (zone.imageSide === 'right' || (!zone.imageSide && index % 2 === 0));
  const chartW = isPortrait ? 1140 : (isCompactFeed ? 1176 : 736);
  const chartH = isPortrait ? 720 : (isFeed45 ? 730 : (isSquare ? 536 : 482));
  const chartX = isPortrait ? 70 : (isCompactFeed ? 52 : (chartOnRight ? 490 : 52));
  const chartY = contentTopY;
  const chartEnter = index % 3 === 1 ? 'slide-up' : (index % 3 === 2 ? (chartOnRight ? 'slide-left' : 'slide-right') : 'pop');

  layers.push({
    type: 'live_candlestick',
    trade,
    ...(dramaRatio !== null ? { dramaRatio } : {}),
    x: chartX,
    y: chartY,
    w: chartW,
    h: chartH,
    from: chartFrom,
    drawDuration: chartDur,
    enter: chartEnter,
    enterDuration: 0.42
  });

  const colW = isPortrait ? 1100 : (isCompactFeed ? 576 : 414);
  const colX = isPortrait ? 90 : (isCompactFeed ? 52 : (chartOnRight ? 52 : 812));
  const sideEnter = isPortrait || isCompactFeed ? 'slide-up' : (chartOnRight ? 'slide-right' : 'slide-left');
  const dashTopY = isCompactFeed ? chartY + chartH + (isFeed45 ? 30 : 22) : (isPortrait ? chartY + chartH + 24 : chartY);
  let curY = dashTopY;

  // 1. Thẻ Live P&L chạy số thực tế theo giá nến (KHÔNG lộ spoiler kết quả trước khi chốt!)
  const counterH = isPortrait ? 168 : (isFeed45 ? 172 : (isSquare ? 150 : 134));
  const moveNote = zone.notes?.[0] || '';
  layers.push({
    type: 'rolling_counter',
    label: 'TRẠNG THÁI LỆNH (LIVE)',
    trade,
    ...(dramaRatio !== null ? { dramaRatio } : {}),
    syncFrom: chartFrom,
    startValue: 0,
    endValue: Number(trade.netProfit || 0),
    prefix: '$',
    decimals: 2,
    showSign: true,
    subStart: 0,
    subEnd: Number(trade.rMultiple || 0),
    subSuffix: 'R',
    subNote: moveNote,
    accentColor: accentKey,
    x: colX,
    y: curY,
    w: colW,
    h: counterH,
    from: Number((chartFrom + 0.08).toFixed(2)),
    countDuration: chartDur,
    enter: sideEnter,
    enterDuration: 0.40
  });
  extraSfx.push({ timeOffset: Number((chartFrom + 0.08).toFixed(2)), kind: 'pop', gain: 0.14 });
  const counterGap = isPortrait ? 18 : (isFeed45 ? 20 : (isSquare ? 14 : 12));
  curY += counterH + counterGap;

  // 2. Thước đo cảm xúc Risk-Reward (R-Meter) tính chuẩn theo khoảng cách Entry -> SL / TP thực tế
  const meterH = isPortrait ? 86 : (isFeed45 ? 90 : (isSquare ? 80 : 66));
  const { minR, maxR } = computeTradeRMeterBounds(trade);
  layers.push({
    type: 'r_meter',
    trade,
    ...(dramaRatio !== null ? { dramaRatio } : {}),
    syncFrom: chartFrom,
    syncDuration: chartDur,
    minR,
    maxR,
    x: colX,
    y: curY,
    w: colW,
    h: meterH,
    from: Number((chartFrom + 0.18).toFixed(2)),
    enter: sideEnter,
    enterDuration: 0.38
  });
  curY += meterH + (isPortrait ? 18 : (isFeed45 ? 32 : (isSquare ? 34 : 12)));

  // 3. Nhân vật Bot MT5 hoạt hình phản ứng cảm xúc thật theo diễn biến giá (thoại theo đúng thông số từng lệnh!)
  const botX = isCompactFeed ? 652 : colX;
  const botY = isCompactFeed ? dashTopY : curY;
  const botH = isPortrait ? 210 : (isCompactFeed ? (counterH + counterGap + meterH) : 164);
  layers.push({
    type: 'bot_mascot',
    trade,
    ...(dramaRatio !== null ? { dramaRatio } : {}),
    syncFrom: chartFrom,
    syncDuration: chartDur,
    x: botX,
    y: botY,
    w: colW,
    h: botH,
    from: Number((chartFrom + 0.28).toFixed(2)),
    enter: 'pop',
    enterDuration: 0.42
  });
  extraSfx.push({ timeOffset: Number((chartFrom + 0.28).toFixed(2)), kind: 'pop', gain: 0.12 });
  if (!isCompactFeed) {
    curY += botH + (isPortrait ? 20 : 14);
  }

  // 4. Con dấu đóng mạnh TP HIT / SL CUT khớp 100% khoảnh khắc nến chạm TP/SL & giọng đọc
  const rVal = Number(trade.rMultiple || 0);
  const rStr = `${rVal >= 0 ? '+' : ''}${rVal.toFixed(2)}R`;
  const stampText = zone.stamp?.text || (isWin ? `TP HIT ${rStr}` : `SL CUT ${rStr}`);
  const stampSub = zone.stamp?.subtext || (isWin
    ? `+$${Math.abs(Number(trade.netProfit || 0)).toFixed(2)} · BẮT TRỌN SÓNG`
    : `-$${Math.abs(Number(trade.netProfit || 0)).toFixed(2)} · KHÔNG DỜI SL`);
  const stampW = isPortrait ? 380 : (isFeed45 ? 460 : (isSquare ? 420 : 284));
  const stampH = isPortrait ? 112 : (isFeed45 ? 112 : (isSquare ? 96 : 84));
  const stampX = isCompactFeed ? Math.round(cx - stampW / 2) : Math.round(colX + (colW - stampW) / 2);
  const stampY = isPortrait
    ? Math.min(1980, curY)
    : (isFeed45
        ? Math.min(1340, curY)
        : (isSquare ? Math.min(1044, curY) : Math.min(538, curY)));
  const stampFrom = Number(Math.min(shotDur - 0.55, hitLocalSec).toFixed(2));

  layers.push({
    type: 'stamp_verdict',
    text: stampText,
    subtext: stampSub,
    color: accentKey,
    x: stampX,
    y: stampY,
    w: stampW,
    h: stampH,
    from: stampFrom,
    stampDuration: 0.48
  });

  // Âm thanh kể chuyện khóa khớp đúng mốc kịch tính thực tế của giọng đọc
  const hbTime = dramaCueLocal !== null
    ? Number(Math.max(chartFrom + 0.3, dramaCueLocal - 0.12).toFixed(2))
    : Number((chartFrom + chartDur * 0.32).toFixed(2));
  if (isWin && Number(trade.maePips || 0) > 0) {
    extraSfx.push({ timeOffset: hbTime, kind: 'heartbeat', gain: 0.26 });
  }
  if (isWin && hitLocalSec - 0.85 > chartFrom + 0.6) {
    extraSfx.push({ timeOffset: Number((hitLocalSec - 0.82).toFixed(2)), kind: 'riser', gain: 0.16 });
  }

  extraSfx.push({ timeOffset: stampFrom, kind: 'stamp', gain: 0.24 });
  if (isWin) {
    extraSfx.push({ timeOffset: Number((hitLocalSec + 0.04).toFixed(2)), kind: 'confetti', gain: 0.20 });
  } else {
    vfxEvents.push({ kind: 'shake', at: hitLocalSec, duration: 0.42, amplitude: 7.5 });
  }

  return layers;
}

function buildEquityScoreboardLayout({ zone, index, shotDur, plane, balanceCueLocal, followCueLocal, accentColor, extraSfx }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const cx = 640;
  const layers = [];
  const eq = zone.equityData || {};

  const { contentTopY, earlyContentSec } = pushHeaderLayers(layers, {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare,
    isFeed45,
    cx,
    topY: isPortrait ? 136 : (isFeed45 ? 84 : (isSquare ? 70 : 42)),
    accentColor
  });

  const eqFrom = Number(Math.max(0.45, Math.min(earlyContentSec, 0.72)).toFixed(2));
  // Khóa đường cong vốn cán đích đúng khoảnh khắc giọng đọc công bố số dư (không bị trễ nhịp!)
  const targetEqEnd = typeof balanceCueLocal === 'number'
    ? Math.max(eqFrom + 1.15, Math.min(shotDur - 2.2, balanceCueLocal + 0.25))
    : Math.min(eqFrom + 2.15, shotDur * 0.32);
  const eqDur = Number(Math.max(1.15, Math.min(2.4, targetEqEnd - eqFrom)).toFixed(2));

  const eqX = isPortrait ? 70 : 52;
  const eqY = contentTopY;
  const eqW = isPortrait ? 1140 : (isCompactFeed ? 1176 : 684);
  const eqH = isPortrait ? 680 : (isFeed45 ? 740 : (isSquare ? 560 : 474));

  layers.push({
    type: 'live_equity',
    equity: eq,
    x: eqX,
    y: eqY,
    w: eqW,
    h: eqH,
    from: eqFrom,
    drawDuration: eqDur,
    enter: 'pop',
    enterDuration: 0.44
  });

  const bottomRowY = eqY + eqH + (isFeed45 ? 34 : (isSquare ? 28 : 26));
  const gridX = isPortrait ? 90 : (isCompactFeed ? 52 : 760);
  const gridY = isPortrait ? bottomRowY : (isCompactFeed ? bottomRowY : eqY);
  const gridW = isPortrait ? 1100 : (isCompactFeed ? 600 : 466);
  const gridH = isPortrait ? 340 : (isFeed45 ? 330 : (isSquare ? 300 : 264));

  const ctaX = isCompactFeed ? 676 : gridX;
  const ctaY = isCompactFeed ? bottomRowY : (gridY + gridH + (isPortrait ? 26 : 18));
  const ctaW = isCompactFeed ? 552 : gridW;
  const ctaH = isPortrait ? 215 : (isCompactFeed ? gridH : 192);

  // Bảng lưới 10x10 tiến độ 100 lệnh
  const gridFrom = Number((eqFrom + 0.35).toFixed(2));
  const winRateVal = Number(eq.winRatePct || 0);
  const winRateColor = winRateVal >= 50 ? 'green' : (winRateVal > 0 ? 'amber' : 'red');
  const stats = [
    { label: 'Winrate', value: `${winRateVal.toFixed(1)}%`, color: winRateColor },
    { label: 'Tổng R', value: `${Number(eq.totalR || 0) >= 0 ? '+' : ''}${Number(eq.totalR || 0).toFixed(2)}R`, color: Number(eq.totalR || 0) >= 0 ? 'green' : 'red' },
    { label: 'Max DD', value: `-${Math.abs(Number(eq.maxDdPct || 0)).toFixed(1)}%`, color: 'amber' }
  ];
  layers.push({
    type: 'trade_grid_100',
    title: `BẢNG TIẾN ĐỘ ${eq.targetTrades || 100} LỆNH (${(eq.results || []).length}/${eq.targetTrades || 100})`,
    results: eq.results || [],
    targetTrades: eq.targetTrades || 100,
    stats,
    accentColor: 'sky',
    x: gridX,
    y: gridY,
    w: gridW,
    h: gridH,
    from: gridFrom,
    enter: isPortrait || isCompactFeed ? 'slide-up' : 'slide-left',
    enterDuration: 0.45
  });
  extraSfx.push({ timeOffset: gridFrom, kind: 'pop', gain: 0.14 });

  if (zone.cta) {
    const ctaFrom = Number(
      Math.min(
        shotDur - 1.45,
        followCueLocal !== null ? Math.max(followCueLocal - 0.95, eqFrom + 0.6) : Math.max(eqFrom + eqDur * 0.55, shotDur - 3.6)
      ).toFixed(2)
    );
    const clickAt = Number(
      Math.min(
        shotDur - 0.55,
        followCueLocal !== null ? Math.max(ctaFrom + 0.55, followCueLocal + 0.12) : Math.max(ctaFrom + 0.85, shotDur - 1.55)
      ).toFixed(2)
    );
    layers.push({
      type: 'cta_card',
      title: zone.cta.title || 'Theo dõi hành trình tới lệnh #100',
      subtext: zone.cta.subtext || '',
      buttonText: zone.cta.buttonText,
      accentColor: ACCENT_HEX[zone.cta.accent || 'red'] || '#DC2626',
      x: ctaX,
      y: ctaY,
      w: ctaW,
      h: ctaH,
      from: ctaFrom,
      clickAt,
      enter: 'pop',
      enterDuration: 0.44,
      pulseButton: true
    });
    extraSfx.push({ timeOffset: ctaFrom, kind: 'pop', gain: 0.15 });
    extraSfx.push({ timeOffset: clickAt, kind: 'click', gain: 0.24 });
    extraSfx.push({ timeOffset: Number((clickAt + 0.08).toFixed(2)), kind: 'bell', gain: 0.18 });
  } else if (zone.card) {
    const cardFrom = Number((gridFrom + 0.5).toFixed(2));
    layers.push({
      type: 'stat_card',
      label: zone.card.label,
      value: zone.card.value,
      subtext: zone.card.subtext,
      accentColor: ACCENT_HEX[zone.card.accent || zone.accent || 'green'],
      x: ctaX,
      y: ctaY,
      w: ctaW,
      h: isCompactFeed ? gridH : 172,
      from: cardFrom,
      enter: 'pop',
      enterDuration: 0.42
    });
  }

  return layers;
}

function buildHeroHookLayout({ zone, index, shotDur, plane, accentColor, extraSfx }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const cx = 640;
  const layers = [];

  const { contentTopY, afterHeaderSec } = pushHeaderLayers(layers, {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare,
    isFeed45,
    cx,
    topY: isPortrait ? 160 : (isFeed45 ? 124 : (isSquare ? 92 : 54)),
    accentColor
  });

  const kpis = Array.isArray(zone.kpis) && zone.kpis.length ? zone.kpis.slice(0, 3) : [];
  if (isPortrait || isCompactFeed) {
    const cardW = isPortrait ? 1100 : 1140;
    const cardX = isPortrait ? 90 : 70;
    const cardH = isPortrait ? 210 : (isFeed45 ? 240 : 210);
    const cardGap = isPortrait ? 28 : (isFeed45 ? 34 : 24);
    let curY = contentTopY + (isFeed45 ? 30 : 20);
    kpis.forEach((kpi, idx) => {
      const kFrom = Number((afterHeaderSec + idx * 0.35).toFixed(2));
      layers.push({
        type: 'stat_card',
        label: kpi.label,
        value: kpi.value,
        subtext: kpi.subtext || '',
        accentColor: ACCENT_HEX[kpi.accent || zone.accent || 'green'] || kpi.accent || accentColor,
        x: cardX,
        y: curY,
        w: cardW,
        h: cardH,
        from: kFrom,
        enter: 'pop',
        enterDuration: 0.44,
        idle: 'float',
        idlePhase: idx * 1.4,
        idleAmp: 3
      });
      extraSfx.push({ timeOffset: kFrom, kind: 'pop', gain: 0.13 });
      curY += cardH + cardGap;
    });
    if (zone.callout) {
      const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'note' } : zone.callout;
      const coFrom = Number(Math.min(shotDur - 1.0, afterHeaderSec + 1.2).toFixed(2));
      layers.push({
        type: 'callout',
        kind: co.kind || 'note',
        tailDir: 'none',
        fullWidth: true,
        align: 'center',
        accentColor: ACCENT_HEX[co.accent || zone.accent || 'green'] || accentColor,
        text: co.text,
        x: cardX,
        y: curY + (isFeed45 ? 16 : 8),
        w: cardW,
        size: isFeed45 ? 33 : (isSquare ? 30 : 32),
        from: coFrom,
        enter: 'slide-up',
        enterDuration: 0.45
      });
      extraSfx.push({ timeOffset: coFrom, kind: 'pop', gain: 0.12 });
    }
    return layers;
  }

  // 16:9: 3 KPI Cards xếp ngang + Callout nhấn mạnh bên dưới
  const count = Math.max(1, kpis.length);
  const gap = 30;
  const cardW = Math.min(362, Math.floor((1140 - gap * (count - 1)) / count));
  const totalW = cardW * count + gap * (count - 1);
  const startX = Math.round(cx - totalW / 2);
  const cardY = Math.max(contentTopY + 26, 206);
  const cardH = 180;

  kpis.forEach((kpi, idx) => {
    const kFrom = Number((afterHeaderSec + idx * 0.32).toFixed(2));
    layers.push({
      type: 'stat_card',
      label: kpi.label,
      value: kpi.value,
      subtext: kpi.subtext || '',
      accentColor: ACCENT_HEX[kpi.accent || zone.accent || 'green'] || kpi.accent || accentColor,
      x: startX + idx * (cardW + gap),
      y: cardY,
      w: cardW,
      h: cardH,
      from: kFrom,
      enter: 'pop',
      enterDuration: 0.46,
      idle: 'float',
      idlePhase: idx * 1.35,
      idleAmp: 3.2
    });
    extraSfx.push({ timeOffset: kFrom, kind: 'pop', gain: 0.13 });
  });

  if (zone.callout) {
    const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'note' } : zone.callout;
    const coFrom = Number(Math.min(shotDur - 1.0, afterHeaderSec + count * 0.32 + 0.25).toFixed(2));
    layers.push({
      type: 'callout',
      kind: co.kind || 'note',
      tailDir: 'none',
      fullWidth: true,
      align: 'center',
      accentColor: ACCENT_HEX[co.accent || zone.accent || 'green'] || accentColor,
      text: co.text,
      x: 110,
      y: cardY + cardH + 40,
      w: 1060,
      size: 26,
      from: coFrom,
      enter: 'slide-up',
      enterDuration: 0.45
    });
    extraSfx.push({ timeOffset: coFrom, kind: 'pop', gain: 0.12 });
  }

  return layers;
}

function buildSplitCompareLayout({ zone, index, shotDur, plane, accentColor, extraSfx }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const cx = 640;
  const layers = [];
  const cmp = zone.compare || {};

  const { contentTopY, afterHeaderSec } = pushHeaderLayers(layers, {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare,
    isFeed45,
    cx,
    topY: isPortrait ? 140 : (isFeed45 ? 88 : (isSquare ? 74 : 44)),
    accentColor
  });

  const leftFrom = Number(afterHeaderSec.toFixed(2));
  const rightFrom = Number(Math.min(shotDur - 1.4, afterHeaderSec + 0.95).toFixed(2));

  if (isPortrait || isFeed45) {
    const panH = isPortrait ? 640 : 540;
    const panGap = isPortrait ? 54 : 32;
    layers.push(
      {
        type: 'compare_panel',
        title: cmp.leftTitle || 'FOMO CẢM XÚC',
        items: cmp.leftItems || [],
        tone: cmp.leftTone || 'bad',
        x: 70,
        y: contentTopY + 18,
        w: 1140,
        h: panH,
        from: leftFrom,
        enter: 'slide-right',
        enterDuration: 0.48
      },
      {
        type: 'compare_panel',
        title: cmp.rightTitle || 'KỶ LUẬT BOT MT5',
        items: cmp.rightItems || [],
        tone: cmp.rightTone || 'good',
        highlightIndex: cmp.highlightRightIndex ?? 1,
        x: 70,
        y: contentTopY + 18 + panH + panGap,
        w: 1140,
        h: panH,
        from: rightFrom,
        enter: 'slide-left',
        enterDuration: 0.48
      }
    );
  } else {
    const panH = isSquare ? 820 : 458;
    layers.push(
      {
        type: 'compare_panel',
        title: cmp.leftTitle || 'FOMO CẢM XÚC',
        items: cmp.leftItems || [],
        tone: cmp.leftTone || 'bad',
        x: 56,
        y: contentTopY + 18,
        w: 556,
        h: panH,
        from: leftFrom,
        enter: 'slide-right',
        enterDuration: 0.48
      },
      {
        type: 'compare_panel',
        title: cmp.rightTitle || 'KỶ LUẬT BOT MT5',
        items: cmp.rightItems || [],
        tone: cmp.rightTone || 'good',
        highlightIndex: cmp.highlightRightIndex ?? 1,
        x: 668,
        y: contentTopY + 18,
        w: 556,
        h: panH,
        from: rightFrom,
        enter: 'slide-left',
        enterDuration: 0.48
      }
    );
  }

  extraSfx.push({ timeOffset: leftFrom, kind: 'pop', gain: 0.14 });
  extraSfx.push({ timeOffset: rightFrom, kind: 'pop', gain: 0.14 });
  return layers;
}

function buildTimelineStepsLayout({ zone, index, shotDur, plane, accentColor, extraSfx }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const cx = 640;
  const layers = [];
  const steps = (zone.steps || []).slice(0, 3);

  const { contentTopY, afterHeaderSec } = pushHeaderLayers(layers, {
    zone,
    index,
    shotDur,
    isPortrait,
    isSquare,
    isFeed45,
    cx,
    topY: isPortrait ? 140 : (isFeed45 ? 88 : (isSquare ? 74 : 44)),
    accentColor
  });

  if (isPortrait || isCompactFeed) {
    const stepH = isPortrait ? 360 : (isFeed45 ? 345 : 276);
    const stepStride = isPortrait ? 410 : (isFeed45 ? 378 : 300);
    steps.forEach((st, idx) => {
      const sFrom = Number((afterHeaderSec + idx * 0.55).toFixed(2));
      layers.push({
        type: 'step_card',
        stepNumber: st.number || `0${idx + 1}`,
        title: st.title || '',
        body: st.body || '',
        accentColor: st.accent || (idx === steps.length - 1 ? 'green' : 'sky'),
        x: 70,
        y: contentTopY + 22 + idx * stepStride,
        w: 1140,
        h: stepH,
        from: sFrom,
        enter: 'pop',
        enterDuration: 0.45
      });
      extraSfx.push({ timeOffset: sFrom, kind: 'pop', gain: 0.13 });
    });
    return layers;
  }

  const count = Math.max(1, steps.length);
  const gap = 42;
  const cardW = Math.min(352, Math.floor((1140 - gap * (count - 1)) / count));
  const totalW = cardW * count + gap * (count - 1);
  const startX = Math.round(cx - totalW / 2);
  const cardY = contentTopY + 34;
  const cardH = 368;

  steps.forEach((st, idx) => {
    const sFrom = Number((afterHeaderSec + idx * 0.55).toFixed(2));
    const sx = startX + idx * (cardW + gap);
    layers.push({
      type: 'step_card',
      stepNumber: st.number || `0${idx + 1}`,
      title: st.title || '',
      body: st.body || '',
      accentColor: st.accent || (idx === count - 1 ? 'green' : 'sky'),
      x: sx,
      y: cardY,
      w: cardW,
      h: cardH,
      from: sFrom,
      enter: 'pop',
      enterDuration: 0.45,
      idle: 'float',
      idlePhase: idx * 1.2,
      idleAmp: 3
    });
    extraSfx.push({ timeOffset: sFrom, kind: 'pop', gain: 0.13 });

    if (idx < count - 1) {
      const aFrom = Number((sFrom + 0.35).toFixed(2));
      layers.push({
        type: 'arrow',
        x: sx + cardW + 4,
        y: cardY + cardH / 2,
        w: gap - 8,
        color: accentColor,
        lineWidth: 5,
        from: aFrom,
        keys: [
          { t: aFrom, progress: 0 },
          { t: Number((aFrom + 0.32).toFixed(2)), progress: 1, easing: 'smooth' }
        ]
      });
    }
  });

  return layers;
}

function pickColdOpenFlashTrade(allTrades, flashTradeNo) {
  if (!Array.isArray(allTrades) || !allTrades.length) return null;
  if (flashTradeNo) {
    const exact = allTrades.find(t => Number(t.tradeNo) === Number(flashTradeNo));
    if (exact) return exact;
  }
  // Ưu tiên lệnh có nhịp quét nhanh/kịch tính nhất để kéo chú ý ngay 3 giây đầu
  return [...allTrades].sort((a, b) => {
    const score = (t) => {
      const quickBonus = Number(t.holdMinutes || 99) <= 2 ? 4 : 0;
      return quickBonus + Math.abs(Number(t.rMultiple || 0)) * 2 + Math.abs(Number(t.netProfit || 0)) / 30;
    };
    return score(b) - score(a);
  })[0];
}

/**
 * Cold Open / Flash-Forward 3-5 giây đầu (Zero-Blank Frame 0.00s):
 * Mở thẳng cảnh cao trào nến thật MT5 đang chạy + Live P&L nhảy số + Bot MT5 + 3 ô bí ẩn ?/?/? trên nền Dark Fintech,
 * kích hoạt Sonic Hook (boom + alarm) và câu hỏi mở trước khi chuyển sang bảng trắng phân tích từng lệnh.
 */
function buildColdOpenLayout({ zone, shotDur, plane, allTrades = [], accentColor, extraSfx, vfxEvents }) {
  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const cx = 640;
  const layers = [];
  const cfg = zone.coldOpen && typeof zone.coldOpen === 'object' ? zone.coldOpen : {};
  const flashTrade = zone.tradeData || pickColdOpenFlashTrade(allTrades, cfg.flashTradeNo);
  const isWin = flashTrade ? Number(flashTrade.netProfit || 0) >= 0 : false;
  const accentKey = isWin ? 'green' : 'red';

  // Sonic Hook đập mạnh ngay giây 0.02s giữ chân khi bật âm thanh
  extraSfx.push({ timeOffset: 0.02, kind: 'boom', gain: 0.42 });

  const topY = isPortrait ? 136 : (isFeed45 ? 92 : (isSquare ? 74 : 42));
  const kickerText = cfg.badge || zone.kicker || 'CẢNH BÁO BIẾN ĐỘNG · MT5 LIVE';
  const headlineText = cfg.headline || zone.heading || 'BÃO TIN THỊ TRƯỜNG';

  // 1. Kicker & Headline hiện NGAY TỪ FRAME 0 (Zero-Blank Frame 0, không chờ bàn tay viết!)
  layers.push(
    {
      type: 'text',
      text: kickerText,
      font: 'sansBold',
      size: isPortrait ? 26 : (isFeed45 ? 23 : (isSquare ? 21 : 17)),
      color: '#FACC15',
      x: cx,
      y: topY,
      w: 1140,
      align: 'center',
      from: 0,
      enter: 'none'
    },
    {
      type: 'text',
      text: headlineText,
      font: 'sansBold',
      size: isPortrait ? 52 : (isFeed45 ? 49 : (isSquare ? 44 : 38)),
      color: '#F8FAFC',
      x: cx,
      y: topY + (isPortrait ? 44 : (isFeed45 ? 36 : (isSquare ? 32 : 24))),
      w: 1160,
      align: 'center',
      from: 0,
      enter: 'none'
    },
    {
      type: 'underline',
      x: cx - 360,
      y: topY + (isPortrait ? 116 : (isFeed45 ? 102 : (isSquare ? 90 : 72))),
      w: 720,
      color: accentColor,
      lineWidth: 6.5,
      from: 0.02,
      keys: [
        { t: 0.02, progress: 0.25 },
        { t: 0.34, progress: 1, easing: 'out' }
      ]
    }
  );

  const contentTopY = topY + (isPortrait ? 138 : (isFeed45 ? 120 : (isSquare ? 106 : 86)));

  // 2. Nến thật MT5 cao trào CHẠY NGAY TỪ FRAME 0.00s (cán mốc SL/TP ngay trong ~2.0–2.4s đầu!)
  const chartDur = Number(Math.min(2.65, Math.max(1.65, shotDur * 0.44)).toFixed(2));
  const hitLocalSec = Number((chartDur * 0.96).toFixed(2));

  if (flashTrade) {
    const chartW = isPortrait ? 1140 : (isCompactFeed ? 1176 : 730);
    const chartH = isPortrait ? 720 : (isFeed45 ? 620 : (isSquare ? 490 : 466));
    const chartX = isPortrait ? 70 : 52;
    const chartY = contentTopY;

    layers.push({
      type: 'live_candlestick',
      trade: flashTrade,
      x: chartX,
      y: chartY,
      w: chartW,
      h: chartH,
      from: 0,
      drawDuration: chartDur,
      enter: 'none'
    });

    // Live P&L + R-Meter + Bot MT5 hoạt động đồng bộ NGAY TỪ FRAME 0
    const colW = isPortrait ? 1100 : (isCompactFeed ? 576 : 420);
    const colX = isPortrait ? 90 : (isCompactFeed ? 52 : 808);
    const dashTopY = isPortrait || isCompactFeed ? chartY + chartH + (isFeed45 ? 24 : 18) : chartY;
    const counterH = isPortrait ? 160 : (isFeed45 ? 148 : (isSquare ? 138 : 132));
    const meterH = isPortrait ? 82 : (isFeed45 ? 74 : (isSquare ? 70 : 66));
    const gapY = isFeed45 ? 14 : 12;

    layers.push(
      {
        type: 'rolling_counter',
        label: cfg.counterLabel || 'CÚ QUÉT THỰC TẾ (LIVE)',
        trade: flashTrade,
        syncFrom: 0,
        startValue: 0,
        endValue: Number(flashTrade.netProfit || 0),
        prefix: '$',
        decimals: 2,
        showSign: true,
        subStart: 0,
        subEnd: Number(flashTrade.rMultiple || 0),
        subSuffix: 'R',
        subNote: cfg.flashNote || `${flashTrade.symbol} · ${flashTrade.waveTimeframe || 'MT5'}`,
        accentColor: accentKey,
        x: colX,
        y: dashTopY,
        w: colW,
        h: counterH,
        from: 0,
        countDuration: chartDur,
        enter: 'none'
      },
      {
        type: 'r_meter',
        trade: flashTrade,
        syncFrom: 0,
        syncDuration: chartDur,
        ...computeTradeRMeterBounds(flashTrade),
        x: colX,
        y: dashTopY + counterH + gapY,
        w: colW,
        h: meterH,
        from: 0,
        enter: 'none'
      }
    );

    const botX = isCompactFeed ? 652 : colX;
    const botY = isCompactFeed ? dashTopY : (dashTopY + counterH + gapY + meterH + gapY);
    const botH = isCompactFeed ? (counterH + gapY + meterH) : (isPortrait ? 196 : 156);
    layers.push({
      type: 'bot_mascot',
      trade: flashTrade,
      syncFrom: 0,
      syncDuration: chartDur,
      x: botX,
      y: botY,
      w: colW,
      h: botH,
      from: 0,
      enter: 'none'
    });

    // Con dấu sốc đóng vào vùng trống sạch trên biểu đồ (không đè nến cuối, không đè chữ SL / Trượt giá)
    const stampW = isCompactFeed || isPortrait ? 430 : 300;
    const stampH = isCompactFeed || isPortrait ? 100 : 84;
    const stampText = cfg.stampText || (isWin
      ? `TP HIT +${Math.abs(Number(flashTrade.rMultiple || 0)).toFixed(2)}R`
      : `SL CUT ${Number(flashTrade.rMultiple || 0).toFixed(2)}R`);
    const stampSub = cfg.stampSub || `${Number(flashTrade.netProfit || 0) >= 0 ? '+' : '-'}$${Math.abs(Number(flashTrade.netProfit || 0)).toFixed(2)} · XEM CHUYỆN GÌ XẢY RA!`;
    layers.push({
      type: 'stamp_verdict',
      text: stampText,
      subtext: stampSub,
      color: accentKey,
      x: isCompactFeed || isPortrait ? (chartX + 46) : Math.round(colX + (colW - stampW) / 2),
      y: isCompactFeed || isPortrait
        ? (isWin ? (chartY + 86) : (chartY + chartH - stampH - 72))
        : Math.min(538, botY + botH + 12),
      w: stampW,
      h: stampH,
      from: hitLocalSec,
      stampDuration: 0.42
    });

    extraSfx.push({ timeOffset: hitLocalSec, kind: isWin ? 'confetti' : 'alarm', gain: 0.34 });
    extraSfx.push({ timeOffset: hitLocalSec, kind: 'stamp', gain: 0.28 });
    vfxEvents.push({ kind: 'shake', at: hitLocalSec, duration: 0.46, amplitude: 9.0 });

    // 3. Hàng mở vòng lặp tò mò (Open Loop) ở đáy cho 4:5 / 1:1 / 9:16
    if (isFeed45 || isPortrait) {
      const belowY = dashTopY + counterH + gapY + meterH + 24;
      if (allTrades.length >= 2) {
        layers.push({
          type: 'mystery_hook',
          trades: allTrades.slice(0, 3).map(t => ({
            tradeNo: t.tradeNo,
            symbol: t.symbol,
            side: t.side
          })),
          x: 52,
          y: belowY,
          w: 1176,
          h: isFeed45 ? 168 : 210,
          from: 0.16
        });
        extraSfx.push({ timeOffset: 0.22, kind: 'pop', gain: 0.14 });
      }
      const qText = cfg.question || zone.callout?.text || '';
      if (qText) {
        layers.push({
          type: 'callout',
          kind: 'alert',
          tailDir: 'none',
          fullWidth: true,
          align: 'center',
          accentColor,
          text: qText,
          x: 52,
          y: belowY + (allTrades.length >= 2 ? (isFeed45 ? 186 : 234) : 12),
          w: 1176,
          size: isFeed45 ? 30 : 34,
          from: Number(Math.min(shotDur - 0.85, hitLocalSec + 0.08).toFixed(2)),
          enter: 'pop',
          enterDuration: 0.38
        });
      }
    } else if (isSquare) {
      const qText = cfg.question || zone.callout?.text || '';
      if (qText) {
        layers.push({
          type: 'callout',
          kind: 'alert',
          tailDir: 'none',
          fullWidth: true,
          align: 'center',
          accentColor,
          text: qText,
          x: 52,
          y: dashTopY + counterH + gapY + meterH + 22,
          w: 1176,
          size: 27,
          from: Number(Math.min(shotDur - 0.85, hitLocalSec + 0.08).toFixed(2)),
          enter: 'pop',
          enterDuration: 0.38
        });
      }
    }
  }

  return layers;
}

function buildZoneLayers({ zone, index, totalZones, shotDur, plane, allTrades = [], badgeFromLocal, verdictCueLocal = null, dramaCueLocal = null, balanceCueLocal = null, followCueLocal = null, extraSfx = [], vfxEvents = [] }) {
  const accentColor = ACCENT_HEX[zone.accent || 'red'] || '#DC2626';
  const layout = resolveEffectiveLayout(zone);

  if (layout === 'cold-open') {
    return buildColdOpenLayout({ zone, shotDur, plane, allTrades, accentColor, extraSfx, vfxEvents });
  }
  if (layout === 'chart-focus' && zone.tradeData) {
    return buildChartFocusLayout({ zone, index, shotDur, plane, badgeFromLocal, verdictCueLocal, dramaCueLocal, accentColor, extraSfx, vfxEvents });
  }
  if (layout === 'equity-scoreboard' && zone.equityData) {
    return buildEquityScoreboardLayout({ zone, index, shotDur, plane, balanceCueLocal, followCueLocal, accentColor, extraSfx });
  }
  if (layout === 'hero-hook' && Array.isArray(zone.kpis) && zone.kpis.length >= 2) {
    return buildHeroHookLayout({ zone, index, shotDur, plane, accentColor, extraSfx });
  }
  if (layout === 'split-compare' && zone.compare) {
    return buildSplitCompareLayout({ zone, index, shotDur, plane, accentColor, extraSfx });
  }
  if (layout === 'timeline-steps' && Array.isArray(zone.steps) && zone.steps.length > 0) {
    return buildTimelineStepsLayout({ zone, index, shotDur, plane, accentColor, extraSfx });
  }

  const isPortrait = plane.isPortrait;
  const isSquare = Boolean(plane.isSquare);
  const isFeed45 = Boolean(plane.isFeed45);
  const isCompactFeed = isSquare || isFeed45;
  const isStacked = isPortrait || isCompactFeed;
  const isChartZone = /images\/(trade-wave-|equity-)/i.test(zone.image || '');
  const cx = 640;
  const layers = [];

  const imgW = isPortrait
    ? (isChartZone ? 1140 : 920)
    : (isFeed45
        ? (isChartZone ? 1080 : 820)
        : (isSquare
            ? (isChartZone ? 960 : 680)
            : (isChartZone ? 684 : (zone.arrowToBadge ? 520 : 540))));
  const imgH = isPortrait
    ? (isChartZone ? 1020 : 690)
    : (isFeed45
        ? (isChartZone ? 620 : 480)
        : (isSquare
            ? (isChartZone ? 480 : 380)
            : (isChartZone ? 512 : 432)));
  const marginX = 56;
  const side = isStacked
    ? 'center'
    : (isChartZone ? 'left' : (zone.imageSide || (index % 2 === 1 && index < totalZones - 1 && !zone.cta ? 'right' : 'left')));
  const colGap = isChartZone ? 28 : (zone.arrowToBadge ? 112 : 32);
  const imgX = isStacked ? cx - imgW / 2 : (side === 'left' ? marginX : 1280 - marginX - imgW);
  const colW = isStacked ? 1080 : (1280 - marginX * 2 - imgW - colGap);
  const colX = isStacked ? cx - colW / 2 : (side === 'left' ? imgX + imgW + colGap : marginX);
  const cardW = isStacked ? 1100 : colW;
  const cardX = isStacked ? cx - cardW / 2 : colX;

  // 1. Khối thông tin đi kèm biểu đồ / tranh (dùng chung 1 vòng lặp cho cả 16:9, 4:5, 1:1 và 9:16)
  const noteList = zone.notes || [];
  const notesFirst = Boolean(!isStacked && isChartZone && zone.badge && !zone.cta && noteList.length > 0);
  const blocks = [];

  const pushNotes = () => {
    for (const [nIdx, note] of noteList.entries()) {
      const fSize = isPortrait ? 34 : (isCompactFeed ? 28 : (isChartZone ? 25 : 27));
      const charsPerLine = Math.max(20, Math.floor(colW / (fSize * 0.50)));
      const estLines = isStacked ? 1 : Math.max(1, Math.min(2, Math.ceil(note.length / charsPerLine)));
      blocks.push({ kind: 'note', nIdx, text: note, fSize, h: isPortrait ? 64 : (isCompactFeed ? 52 : estLines * Math.round(fSize * 1.28) + 18) });
    }
  };

  if (notesFirst) pushNotes();
  if (zone.subhead) {
    const sh = typeof zone.subhead === 'string' ? { text: zone.subhead, color: 'muted' } : zone.subhead;
    blocks.push({ kind: 'subhead', sh, h: isPortrait ? 66 : (isCompactFeed ? 54 : 52) });
  }
  if (zone.card) {
    blocks.push({ kind: 'card', card: zone.card, h: isPortrait ? 220 : (isFeed45 ? 196 : (isSquare ? 172 : 172)), gap: isPortrait ? 28 : (isCompactFeed ? 20 : 22) });
  }
  if (zone.badge) {
    const bSize = isPortrait
      ? (zone.badge.text.length > 22 ? 44 : 50)
      : (isCompactFeed
          ? (zone.badge.text.length > 22 ? 38 : 44)
          : (zone.badge.text.length > 20 ? 35 : 40));
    const h = isPortrait ? (zone.badge.style === 'underline' ? 108 : 116) : (isCompactFeed ? 96 : 96);
    blocks.push({ kind: 'badge', badge: zone.badge, bSize, h, gap: isPortrait ? 0 : (isCompactFeed ? 16 : 16) });
  }
  if (zone.callout) {
    const co = typeof zone.callout === 'string' ? { text: zone.callout, kind: 'alert' } : zone.callout;
    const fSize = isPortrait ? 33 : (isCompactFeed ? 28 : (isChartZone ? 25 : 26));
    const charsPerLine = isStacked ? 44 : Math.max(24, Math.floor((colW - 52) / (fSize * 0.48)));
    const estLines = Math.max(1, Math.min(4, Math.ceil(co.text.length / charsPerLine)));
    const boxH = Math.round(estLines * (fSize * 1.34) + (isPortrait ? 50 : 38));
    blocks.push({ kind: 'callout', co, fSize, h: boxH, gap: isPortrait ? 26 : 20 });
  }
  if (!notesFirst) pushNotes();
  if (zone.cta) {
    blocks.push({ kind: 'cta', cta: zone.cta, h: isPortrait ? 215 : (isFeed45 ? 196 : (isSquare ? 184 : 194)), gap: 14 });
  }

  // 2. Tính vị trí Header & Ảnh căn tâm
  const totalBlockH = blocks.reduce((acc, b, idx) => acc + b.h + (idx < blocks.length - 1 ? (b.gap || 0) : 0), 0);
  const kickerH = zone.kicker ? (isPortrait ? 44 : (isFeed45 ? 38 : (isSquare ? 34 : 28))) : 0;
  const underOffset = isPortrait ? 72 : (isFeed45 ? 62 : (isSquare ? 58 : 50));
  const headerH = isPortrait ? (kickerH + 102) : (isCompactFeed ? (kickerH + underOffset + 24) : (kickerH + 72));
  const bodyH = isStacked ? imgH : Math.max(imgH, totalBlockH);
  const topY = isPortrait
    ? 148
    : (isFeed45
        ? 86
        : (isSquare ? 72 : Math.max(34, Math.min(92, Math.round((plane.height - (headerH + bodyH)) / 2)))));

  const seqHeadingFrom = index === 0 ? 0.08 : 0.42;
  const headWriteDur = index === 0
    ? Number(Math.min(0.66, Math.max(0.48, shotDur * 0.085)).toFixed(2))
    : Number(Math.min(0.95, Math.max(0.68, shotDur * 0.088)).toFixed(2));
  const seqUnderFrom = Number((seqHeadingFrom + headWriteDur + (index === 0 ? 0.08 : 0.16)).toFixed(2));
  const underDur = index === 0 ? 0.34 : 0.44;

  let headerCurY = topY;
  if (zone.kicker) {
    layers.push({
      type: 'text',
      text: zone.kicker,
      font: 'sansBold',
      size: isPortrait ? 27 : (isFeed45 ? 24 : (isSquare ? 22 : 20)),
      color: 'muted',
      x: cx,
      y: headerCurY,
      w: isStacked ? 1140 : 1120,
      align: 'center',
      from: seqHeadingFrom,
      keys: [{ t: seqHeadingFrom, alpha: 0 }, { t: seqHeadingFrom + 0.25, alpha: 1 }]
    });
    headerCurY += kickerH;
  }

  const titleSize = isPortrait
    ? (zone.heading.length > 28 ? 44 : 48)
    : (isCompactFeed
        ? (zone.heading.length > 30 ? 40 : 44)
        : (zone.heading.length > 34 ? 36 : 40));
  const underW = isPortrait
    ? Math.min(820, Math.max(460, Math.round(zone.heading.length * 22)))
    : (isCompactFeed
        ? Math.min(780, Math.max(440, Math.round(zone.heading.length * 20)))
        : Math.min(720, Math.max(400, Math.round(zone.heading.length * 19))));
  const imgY = isStacked ? (headerCurY + underOffset + (isPortrait ? 30 : 22)) : (topY + headerH + Math.round((bodyH - imgH) / 2));

  const chartFrom = index === 0
    ? Number(Math.min(0.62, seqHeadingFrom + headWriteDur * 0.72).toFixed(2))
    : Number((seqUnderFrom + underDur + 0.20).toFixed(2));
  const baseChartDur = isStacked
    ? Math.min(2.80, Math.max(1.75, shotDur * 0.28))
    : (isChartZone
        ? (zone.cta ? Math.min(3.35, Math.max(2.05, shotDur * 0.30)) : Math.min(3.75, Math.max(2.15, shotDur * 0.33)))
        : Math.min(2.55, Math.max(1.75, shotDur * 0.34)));
  const reserveAfterChart = zone.badge ? 2.15 : 1.25;
  const rawChartDur = Math.min(baseChartDur, Math.max(1.35, shotDur - chartFrom - reserveAfterChart));
  const chartDur = Number(rawChartDur.toFixed(2));
  const chartEnd = Number((chartFrom + chartDur).toFixed(2));

  const hlW = Math.min(320, Math.max(160, Math.round(underW * 0.42)));
  layers.push(
    {
      type: 'highlighter',
      x: Math.round(cx + underW * 0.04),
      y: headerCurY + 4,
      w: hlW,
      h: Math.round(titleSize * 1.06),
      from: Number((seqHeadingFrom + headWriteDur * 0.55).toFixed(2)),
      drawDuration: 0.44
    },
    { type: 'text', text: zone.heading, font: 'hand', size: titleSize, color: 'ink', x: cx, y: headerCurY, w: 1120, align: 'center', from: seqHeadingFrom, handWrite: true, writeDuration: headWriteDur },
    { type: 'underline', x: cx - underW / 2, y: headerCurY + underOffset, w: underW, color: accentColor, lineWidth: isPortrait ? 7 : 6, from: seqUnderFrom, keys: [{ t: seqUnderFrom, progress: 0 }, { t: Number((seqUnderFrom + underDur).toFixed(2)), progress: 1, easing: 'smooth' }] },
    { type: 'sketch_image', path: zone.image, x: imgX, y: imgY, w: imgW, h: imgH, from: chartFrom, drawDuration: chartDur, colorReveal: 'brush', idle: isChartZone ? 'none' : 'float', idleAmp: 2.8, idlePhase: index * 1.1 }
  );

  // 3. Xếp tuần tự 3 nhịp tay (Tiêu đề -> Biểu đồ -> Kết quả), các thẻ phụ pop/slide sống động
  let cursorY = isStacked ? (imgY + imgH + (isPortrait ? 28 : 22)) : (topY + headerH + Math.round((bodyH - totalBlockH) / 2));
  let lastHandEnd = chartEnd;
  const textAlign = isStacked ? 'center' : 'left';
  const textX = isStacked ? cx : colX;
  const stackedMaxNoteY = isPortrait ? 1960 : (isFeed45 ? 1390 : 1085);
  const stackedMaxCtaY = isPortrait ? 1850 : (isFeed45 ? 1245 : 950);

  for (const [bIdx, block] of blocks.entries()) {
    if (block.kind === 'note' && isStacked && cursorY > stackedMaxNoteY) break;
    if (block.kind === 'cta' && isStacked && cursorY > stackedMaxCtaY) break;

    if (block.kind === 'subhead') {
      const shFrom = Number(Math.min(shotDur - 1.2, lastHandEnd + 0.14).toFixed(2));
      layers.push({
        type: 'text',
        text: block.sh.text,
        font: 'hand',
        size: isPortrait ? 35 : (isCompactFeed ? 30 : 28),
        color: SUBHEAD_HEX[block.sh.color || 'muted'],
        x: textX,
        y: cursorY,
        w: colW,
        align: textAlign,
        from: shFrom,
        enter: 'slide-up',
        enterDuration: 0.36
      });
      lastHandEnd = Number(Math.max(lastHandEnd, shFrom + 0.28).toFixed(2));
    } else if (block.kind === 'card') {
      const cardFrom = Number(Math.min(shotDur - 1.4, Math.max(lastHandEnd + 0.12, isStacked ? 2.95 : 2.55)).toFixed(2));
      if (zone.mysteryTrades && zone.mysteryTrades.length > 0) {
        // Hook gây tò mò (?/?/?) bung ngay trong 1.5 giây đầu để tối ưu giữ chân FB/YouTube!
        const mysteryFrom = Number(Math.min(1.05, Math.max(0.75, chartFrom + 0.30)).toFixed(2));
        layers.push({
          type: 'mystery_hook',
          trades: zone.mysteryTrades,
          x: colX,
          y: cursorY,
          w: isStacked ? colW : Math.min(colW, 596),
          h: Math.max(176, block.h),
          from: mysteryFrom
        });
        extraSfx.push({ timeOffset: mysteryFrom, kind: 'pop', gain: 0.14 });
      } else {
        layers.push({
          type: 'stat_card',
          label: block.card.label,
          value: block.card.value,
          subtext: block.card.subtext,
          x: colX,
          y: cursorY,
          w: isStacked ? colW : Math.min(colW, 596),
          h: block.h,
          accentColor: ACCENT_HEX[block.card.accent || zone.accent || 'red'],
          from: cardFrom,
          enter: 'pop',
          enterDuration: 0.44
        });
        extraSfx.push({ timeOffset: cardFrom, kind: 'pop', gain: 0.12 });
      }
      lastHandEnd = Number(Math.max(lastHandEnd, cardFrom + 0.44).toFixed(2));
    } else if (block.kind === 'note') {
      const nFrom = notesFirst && block.nIdx === 0
        ? Number(Math.min(shotDur - 1.5, Math.max(chartFrom + 1.2, chartEnd - 0.35)).toFixed(2))
        : Number(Math.min(shotDur - 0.85, lastHandEnd + 0.16 + (isStacked ? block.nIdx * 0.65 : 0)).toFixed(2));
      layers.push({
        type: 'text',
        text: block.text,
        font: 'hand',
        size: block.fSize,
        color: (block.nIdx === 0 && !zone.card && !(isStacked && zone.badge)) ? 'ink' : 'muted',
        x: textX,
        y: cursorY,
        w: colW,
        align: textAlign,
        from: nFrom,
        enter: 'slide-up',
        enterDuration: 0.36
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

      if (!isStacked && zone.arrowToBadge && side === 'left') {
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
        const uw = isStacked ? Math.min(780, Math.max(380, block.badge.text.length * 24)) : Math.min(colW - 24, 380);
        layers.push({
          type: 'underline',
          x: colX + (colW - uw) / 2,
          y: cursorY + (isPortrait ? 66 : 56),
          w: uw,
          color: bColor,
          lineWidth: isPortrait ? 7 : 6,
          from: hlFrom,
          keys: [{ t: hlFrom, progress: 0 }, { t: Number((hlFrom + hlDur).toFixed(2)), progress: 1, easing: 'smooth' }]
        });
      } else {
        const cw = isStacked ? Math.min(860, Math.max(420, block.badge.text.length * 24 + 90)) : Math.min(colW - 8, Math.max(268, block.badge.text.length * 20 + 68));
        layers.push({
          type: 'circle_highlight',
          x: colX + (colW - cw) / 2,
          y: cursorY - (isPortrait ? 14 : 12),
          w: cw,
          h: isPortrait ? 92 : 80,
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
      const isHookPaced = !isStacked && !zone.badge && Boolean(zone.card);
      const coTarget = isHookPaced
        ? Math.max(lastHandEnd + 0.80, shotDur * 0.58)
        : Math.max(lastHandEnd + 0.16, isStacked ? badgeFromLocal + 0.45 : 0);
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
        enter: 'pop',
        enterDuration: 0.42
      });
      extraSfx.push({ timeOffset: coFrom, kind: 'pop', gain: 0.12 });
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
        enter: 'pop',
        enterDuration: 0.44,
        pulseButton: true
      });
      extraSfx.push({ timeOffset: ctaFrom, kind: 'pop', gain: 0.14 });
      lastHandEnd = Number(Math.max(lastHandEnd, ctaFrom + 0.42).toFixed(2));
    }

    cursorY += block.h + (bIdx < blocks.length - 1 ? (block.gap || 0) : 0);
  }

  return layers;
}

export function compileEpisodeToManifest(episodeInput, { wordsData = null, voiceDurationSec = 0, mt5Context = null } = {}) {
  const ep = parseEpisode(episodeInput);
  const enrichedZones = enrichZonesWithMt5Context(ep.zones, mt5Context);
  const RATIO_DIMS = {
    '16:9': [1920, 1080],
    '9:16': [1080, 1920],
    '1:1': [1080, 1080],
    '4:5': [1080, 1350]
  };
  const [width, height] = RATIO_DIMS[ep.ratio] || [1920, 1080];
  const plane = getDesignPlane(width, height);
  const isPortrait = plane.isPortrait;
  const lead = ep.voice?.lead ?? 0.15;
  const tail = ep.voice?.tail ?? (ep.zoomOutAtEnd ? 3.15 : 1.15);

  const { starts, ends } = computeZoneTimings(enrichedZones, lead, tail, wordsData, voiceDurationSec);
  const words = wordsData?.words || [];
  const captions = words.length
    ? buildCaptionsFromWords(words, { lead, isPortrait, ratioKind: plane.ratioKind })
    : [];

  const cols = isPortrait || plane.isCompactVertical ? 2 : (enrichedZones.length <= 4 ? 2 : 3);
  const stepX = isPortrait ? 1560 : 1580;
  const stepY = isPortrait ? 2520 : (plane.isFeed45 ? 1860 : (plane.isSquare ? 1540 : 980));
  const zonesXY = enrichedZones.map((_, i) => {
    const row = Math.floor(i / cols);
    const inRow = i % cols;
    const col = row % 2 === 0 ? inRow : cols - 1 - inRow;
    return { x: col * stepX, y: row * stepY, zoom: 1 };
  });

  const allTrades = enrichedZones.map(z => z.tradeData).filter(Boolean);
  const sfx = [];
  const shots = [];

  for (let i = 0; i < enrichedZones.length; i++) {
    const zone = enrichedZones[i];
    const start = starts[i];
    const end = ends[i];
    const dur = Number((end - start).toFixed(3));
    const isLast = i === enrichedZones.length - 1;
    const isColdOpenShot = resolveEffectiveLayout(zone) === 'cold-open';

    if (i === 0) {
      if (!isColdOpenShot) {
        sfx.push({ time: 0.20, kind: 'marker', gain: 0.11 });
      }
    } else {
      sfx.push({ time: Number(Math.max(0.05, start - 0.04).toFixed(2)), kind: 'swoosh', gain: 0.13 });
      sfx.push({ time: Number(Math.max(0.05, start + 0.02).toFixed(2)), kind: 'page_turn', gain: 0.15 });
      sfx.push({ time: Number((start + 0.48).toFixed(2)), kind: 'marker', gain: 0.11 });
    }

    let badgeFromLocal = Number(Math.min(3.5, Math.max(1.4, dur * 0.44)).toFixed(2));
    let verdictCueLocal = null;
    if (zone.sfx) {
      const matchedCueSec = findPhraseTimeInWindow(words, zone.sfx.matchPhrase, lead, start, end);
      const cueSec = matchedCueSec ?? Number((start + dur * 0.52).toFixed(2));
      sfx.push({
        time: Number(Math.max(start + 0.4, cueSec - 0.05).toFixed(2)),
        kind: zone.sfx.kind,
        gain: zone.sfx.gain ?? 0.58
      });
      badgeFromLocal = Number(Math.max(1.2, Math.min(dur - 1.2, cueSec - start - 0.25)).toFixed(2));
      if (matchedCueSec !== null) {
        verdictCueLocal = Number((matchedCueSec - start).toFixed(2));
      }
    }

    // Tìm chính xác giây giọng đọc nhắc điểm kịch tính ("quét ngược", "rũ ngược", "giật mạnh"...) để khóa cây nến MAE/MFE
    let dramaCueLocal = null;
    if (zone.tradeData && words.length > 0) {
      const dramaPhrases = ['quét ngược', 'rũ ngược', 'giật mạnh', 'giật hai đầu', 'rung lắc', 'xanh nhẹ', 'quét râu', 'quét sát', 'đảo chiều', 'đầu phiên', 'đầu sóng'];
      for (const phrase of dramaPhrases) {
        const hitSec = findPhraseTimeInWindow(words, phrase, lead, start, end);
        if (hitSec !== null) {
          dramaCueLocal = Number((hitSec - start).toFixed(2));
          break;
        }
      }
    }

    let balanceCueLocal = null;
    if (zone.equityData && words.length > 0) {
      for (const phrase of ['số dư', 'tài khoản', 'tổng hiệu suất']) {
        const hitSec = findPhraseTimeInWindow(words, phrase, lead, start, end);
        if (hitSec !== null) {
          balanceCueLocal = Number((hitSec - start).toFixed(2));
          break;
        }
      }
    }

    let followPhraseSec = null;
    if (zone.cta && words.length > 0) {
      for (const phrase of ['follow', 'theo dõi', 'đăng ký', 'subscribe']) {
        const hitSec = findPhraseTimeInWindow(words, phrase, lead, start, end);
        if (hitSec !== null) {
          followPhraseSec = hitSec;
          break;
        }
      }
    }
    const followCueLocal = followPhraseSec !== null ? Number((followPhraseSec - start).toFixed(2)) : null;

    const extraSfx = [];
    const vfxEvents = [];
    const layers = buildZoneLayers({
      zone,
      index: i,
      totalZones: enrichedZones.length,
      shotDur: dur,
      plane,
      allTrades,
      badgeFromLocal,
      verdictCueLocal,
      dramaCueLocal,
      balanceCueLocal,
      followCueLocal,
      extraSfx,
      vfxEvents
    });

    for (const es of extraSfx) {
      sfx.push({
        time: Number((start + es.timeOffset).toFixed(2)),
        kind: es.kind,
        gain: es.gain
      });
    }

    const liveChartLayer = layers.find(l => l.type === 'live_candlestick');
    const isLiveChartShot = Boolean(liveChartLayer) || layers.some(l => l.type === 'live_equity');

    let cameraKeys;
    if (isColdOpenShot) {
      // Cold Open Zoom Punch gọn sạch không chạm HUD trên (1.028 -> 1.00) rồi đẩy mạnh lúc nến chạm SL/TP!
      const cDur = liveChartLayer?.drawDuration ?? 2.2;
      const hitT = Number(Math.min(dur - 0.45, cDur * 0.96).toFixed(2));
      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1.026, easing: 'out' },
        { t: 0.34, x: 0, y: 0, zoom: 1.0, easing: 'smooth' },
        { t: Math.max(0.6, Number((hitT - 0.15).toFixed(2))), x: 0, y: 12, zoom: 1.044, easing: 'smooth' },
        { t: Math.min(dur - 0.15, Number((hitT + 0.55).toFixed(2))), x: 0, y: 0, zoom: 1.006, easing: 'out' },
        { t: Number(Math.max(hitT + 0.6, dur - 0.05).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
      ];
    } else if (ep.zoomOutAtEnd) {
      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: Number((dur * 0.52).toFixed(2)), x: i % 2 === 0 ? 18 : -20, y: i % 2 === 0 ? -6 : 6, zoom: 1.045, easing: 'smooth' },
        { t: Number((dur * 0.94).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
      ];
    } else if (liveChartLayer) {
      // Director Cut khóa khớp cao trào kịch tính: đẩy 1.075x đúng lúc quét sát SL / đỉnh xanh, kéo về 1.0 khi chạm TP/SL
      const cFrom = liveChartLayer.from ?? 0.8;
      const cDur = liveChartLayer.drawDuration ?? 4.5;
      const dRatio = liveChartLayer.dramaRatio ?? 0.34;
      const isDramaticMae = Number(liveChartLayer.trade?.netProfit || 0) >= 0 && Number(liveChartLayer.trade?.maePips || 0) > 0;
      const sweepT = Number(Math.max(cFrom + 0.35, cFrom + cDur * dRatio).toFixed(2));
      const holdSweepT = Number(Math.min(dur - 0.85, sweepT + 0.75).toFixed(2));
      const hitT = Number(Math.min(dur - 0.3, cFrom + cDur * 0.94).toFixed(2));
      const peakZoom = isDramaticMae ? 1.075 : 1.058;
      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: sweepT, x: 0, y: 12, zoom: peakZoom, easing: 'smooth' },
        { t: Math.max(sweepT + 0.15, holdSweepT), x: 0, y: 10, zoom: peakZoom - 0.008, easing: 'smooth' },
        { t: Math.max(holdSweepT + 0.2, hitT), x: 0, y: 0, zoom: 1.008, easing: 'out' },
        { t: Number(Math.max(hitT + 0.2, dur - 0.1).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
      ];
    } else if (isLiveChartShot) {
      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: Number((dur * 0.45).toFixed(2)), x: 0, y: 10, zoom: 1.04, easing: 'smooth' },
        { t: Number((dur * 0.94).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
      ];
    } else {
      cameraKeys = [
        { t: 0, x: 0, y: 0, zoom: 1, easing: 'smooth' },
        { t: Number((dur * 0.52).toFixed(2)), x: 0, y: 0, zoom: 1.028, easing: 'smooth' },
        { t: Number((dur * 0.94).toFixed(2)), x: 0, y: 0, zoom: 1, easing: 'smooth' }
      ];
    }

    if (isLast && ep.zoomOutAtEnd && enrichedZones.length > 1) {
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

    const chapterBadge = zone.tradeData
      ? `LỆNH #${String(zone.tradeData.tradeNo || i).padStart(3, '0')} · ${zone.tradeData.symbol || 'MT5'}`
      : (zone.equityData ? 'TỔNG KẾT · ĐƯỜNG CONG VỐN' : undefined);
    const chapterAccent = ACCENT_HEX[zone.accent || 'red'] || '#0284C7';

    const isMidnightCapital = (typeof ep.theme === 'string' ? ep.theme : ep.theme?.id || ep.theme?.preset) === 'midnight-capital';
    const calloutText = typeof zone.callout === 'string' ? zone.callout : (zone.callout?.text || '');
    const midnightMeta = {
      kicker: zone.midnight?.kicker || zone.kicker || '',
      heading: zone.heading || '',
      ...(Array.isArray(zone.midnight?.headlineParts) ? { headlineParts: zone.midnight.headlineParts } : {}),
      ...(zone.midnight?.subtitle ? { subtitle: zone.midnight.subtitle } : {}),
      ...(zone.midnight?.quote ? { quote: zone.midnight.quote } : {}),
      ...(zone.midnight?.ctaQuote ? { ctaQuote: zone.midnight.ctaQuote } : {}),
      ...(typeof zone.midnight?.episodeNet === 'number' && Number.isFinite(zone.midnight.episodeNet)
        ? { episodeNet: zone.midnight.episodeNet }
        : {}),
      ...(zone.midnight?.hook && typeof zone.midnight.hook === 'object' ? { hook: zone.midnight.hook } : {}),
      ...(zone.midnight?.newsFlash && typeof zone.midnight.newsFlash === 'object' ? { newsFlash: zone.midnight.newsFlash } : {}),
      ...(Array.isArray(zone.midnight?.taOverlays) && zone.midnight.taOverlays.length ? { taOverlays: zone.midnight.taOverlays } : {}),
      ...(typeof zone.midnight?.verdictBadge === 'string' && zone.midnight.verdictBadge.trim()
        ? { verdictBadge: zone.midnight.verdictBadge.trim() }
        : {}),
      ...(typeof zone.midnight?.verdictCorner === 'string' && zone.midnight.verdictCorner.trim()
        ? { verdictCorner: zone.midnight.verdictCorner.trim() }
        : {}),
      ...(typeof zone.midnight?.progressValue === 'string' && zone.midnight.progressValue.trim()
        ? { progressValue: zone.midnight.progressValue.trim() }
        : {}),
      ...(typeof zone.midnight?.entryLabel === 'string' && zone.midnight.entryLabel.trim()
        ? { entryLabel: zone.midnight.entryLabel.trim() }
        : {}),
      ...(zone.midnight?.finalePoll && typeof zone.midnight.finalePoll === 'object'
        ? { finalePoll: zone.midnight.finalePoll }
        : {}),
      ...(zone.midnight?.rapidRecap && typeof zone.midnight.rapidRecap === 'object'
        ? { rapidRecap: zone.midnight.rapidRecap }
        : {}),
      ...(Array.isArray(zone.midnight?.entryLadder) && zone.midnight.entryLadder.length
        ? { entryLadder: zone.midnight.entryLadder }
        : {}),
      ...(Array.isArray(zone.midnight?.summaryRows) && zone.midnight.summaryRows.length
        ? { summaryRows: zone.midnight.summaryRows }
        : {}),
      ...(zone.midnight?.story && typeof zone.midnight.story === 'object'
        ? { story: zone.midnight.story }
        : {}),
      ...(calloutText ? { calloutText } : {})
    };

    // Âm thanh kể chuyện nâng cao cho Midnight Capital v2 (Cinema Hook riser, News Flash pop, Rapid Recap pops, TA callout tick, Phase 2 Finale swoosh)
    if (isMidnightCapital) {
      if (isColdOpenShot && midnightMeta.hook) {
        sfx.push({ time: Number((start + 0.55).toFixed(2)), kind: 'riser', gain: 0.14 });
        sfx.push({ time: Number((start + Math.min(dur - 0.6, 1.35)).toFixed(2)), kind: 'pop', gain: 0.16 });
      }
      if (midnightMeta.rapidRecap && Array.isArray(midnightMeta.rapidRecap.items)) {
        const items = midnightMeta.rapidRecap.items;
        items.forEach((it, rIdx) => {
          const rAt = typeof it.atSec === 'number'
            ? it.atSec
            : Number(Math.min(dur - 1.0, 0.45 + rIdx * ((dur - 1.6) / Math.max(1, items.length))).toFixed(2));
          sfx.push({ time: Number((start + rAt).toFixed(2)), kind: 'pop', gain: 0.16 });
        });
      }
      if (midnightMeta.newsFlash) {
        const nfAt = typeof midnightMeta.newsFlash.atSec === 'number'
          ? midnightMeta.newsFlash.atSec
          : Number(Math.min(dur - 1.5, Math.max(0.45, dur * (midnightMeta.newsFlash.at ?? 0.14))).toFixed(2));
        sfx.push({ time: Number((start + nfAt).toFixed(2)), kind: 'pop', gain: 0.16 });
      }
      if (Array.isArray(midnightMeta.taOverlays) && liveChartLayer) {
        const cFrom = liveChartLayer.from ?? 0.6;
        const cDur = liveChartLayer.drawDuration ?? 4.0;
        for (const ov of midnightMeta.taOverlays) {
          if (ov && ov.type === 'callout') {
            const pAt = typeof ov.atProgress === 'number' ? ov.atProgress : 0.35;
            const tOff = Math.min(dur - 0.8, cFrom + cDur * pAt);
            sfx.push({ time: Number((start + tOff).toFixed(2)), kind: 'pop', gain: 0.15 });
          }
        }
      }
      if (isLast && zone.equityData && dur > 8.5) {
        const p2Local = typeof midnightMeta.story?.phase2AtSec === 'number'
          ? midnightMeta.story.phase2AtSec
          : Number(Math.min(dur - 3.8, Math.max(5.0, dur * 0.48)).toFixed(2));
        sfx.push({ time: Number((start + p2Local).toFixed(2)), kind: 'swoosh', gain: 0.18 });
        sfx.push({ time: Number((start + p2Local + 0.32).toFixed(2)), kind: 'pop', gain: 0.15 });
      }
      if (midnightMeta.story && Array.isArray(midnightMeta.story.beats)) {
        for (const b of midnightMeta.story.beats) {
          const bAt = Number(b?.atSec ?? 0);
          if (bAt >= 1.2 && bAt <= dur - 0.6) {
            sfx.push({ time: Number((start + bAt).toFixed(2)), kind: 'swoosh', gain: 0.14 });
          }
        }
      }
      if (midnightMeta.story && Array.isArray(midnightMeta.story.pills)) {
        for (const p of midnightMeta.story.pills) {
          const pAt = Number(p?.atSec ?? 0);
          if (pAt >= 0.4 && pAt <= dur - 0.5) {
            sfx.push({ time: Number((start + pAt).toFixed(2)), kind: 'pop', gain: 0.15 });
          }
        }
      }
    }

    shots.push({
      id: zone.id || `shot-${String(i + 1).padStart(2, '0')}`,
      name: zone.name || zone.heading,
      start,
      end,
      boardZone: zonesXY[i],
      connectorFromPrev: Boolean(ep.zoomOutAtEnd && i > 0),
      camera: { keys: cameraKeys },
      ...(isColdOpenShot
        ? {
            isColdOpen: true,
            ...(isMidnightCapital || zone.coldOpen?.darkMode === false ? {} : { theme: 'dark-fintech' })
          }
        : {}),
      ...(chapterBadge ? { chapterBadge, chapterAccent } : {}),
      ...(vfxEvents.length ? { vfxEvents } : {}),
      midnightMeta,
      layers
    });
  }

  // Xây dựng dòng thời gian Số Dư Tài Khoản MT5 liên tục xuyên suốt các cảnh cho HUD góc trên phải
  let accountTimeline;
  const eqZone = enrichedZones.find(z => z.equityData && typeof z.equityData.initialBalance === 'number');
  const firstTradeZone = enrichedZones.find(z => z.tradeData);
  if (eqZone || firstTradeZone) {
    const initBal = eqZone
      ? Number(eqZone.equityData.initialBalance)
      : Number(
          typeof firstTradeZone.tradeData.balanceAfter === 'number'
            ? (firstTradeZone.tradeData.balanceAfter - Number(firstTradeZone.tradeData.netProfit || 0)).toFixed(2)
            : 1000
        );
    let runningBal = initBal;
    const events = [];
    for (let sIdx = 0; sIdx < shots.length; sIdx++) {
      const sh = shots[sIdx];
      if (sh.isColdOpen) continue;
      const liveLayer = sh.layers.find(l => l.type === 'live_candlestick' && l.trade);
      if (!liveLayer) continue;
      const delta = Number(liveLayer.trade.netProfit || 0);
      const hitTime = Number((sh.start + (liveLayer.from ?? 0) + (liveLayer.drawDuration ?? 3.4) * 0.96).toFixed(2));
      const balanceBefore = Number(runningBal.toFixed(2));
      const balanceAfter = Number(
        typeof liveLayer.trade.balanceAfter === 'number'
          ? liveLayer.trade.balanceAfter.toFixed(2)
          : (runningBal + delta).toFixed(2)
      );
      events.push({
        tradeNo: liveLayer.trade.tradeNo,
        hitTime,
        balanceBefore,
        balanceAfter,
        delta: Number(delta.toFixed(2))
      });
      runningBal = balanceAfter;
    }
    if (events.length > 0) {
      accountTimeline = { initialBalance: initBal, events };
    }
  }

  // Thu thập các khoảng căng thẳng (quét sát SL) để mixer FFmpeg tự hạ nhẹ nhạc nền tạo điểm nhấn kịch tính
  const tensionWindows = [];
  for (const sh of shots) {
    const lc = sh.layers.find(l => l.type === 'live_candlestick' && l.trade);
    if (!lc) continue;
    const isMaeDrama = Number(lc.trade.netProfit || 0) >= 0 && Number(lc.trade.maePips || 0) > 0;
    if (!isMaeDrama) continue;
    const cFrom = lc.from ?? 0.6;
    const cDur = lc.drawDuration ?? 4.0;
    const dRatio = lc.dramaRatio ?? 0.36;
    const center = sh.start + cFrom + cDur * dRatio;
    tensionWindows.push({
      start: Number(Math.max(sh.start + 0.3, center - 0.35).toFixed(2)),
      end: Number(Math.min(sh.end - 0.5, center + 1.35).toFixed(2))
    });
  }

  let bgm;
  if (ep.bgm?.preset !== 'none') {
    const bgmPath = ep.bgm?.path || BGM_PRESET_MAP[ep.bgm?.preset || 'B1'];
    if (bgmPath) {
      bgm = { path: bgmPath, gain: ep.bgm?.gain ?? 0.38, ducking: ep.bgm?.ducking ?? true };
    }
  }

  const hudLabel = ep.seriesMeta?.progressLabel
    ? `HÀNH TRÌNH 100 LỆNH · ${ep.seriesMeta.progressLabel}`
    : ep.title;

  const isMidnightTheme = (typeof ep.theme === 'string' ? ep.theme : ep.theme?.id || ep.theme?.preset) === 'midnight-capital';
  const hasCinemaHook = Boolean(shots[0]?.isColdOpen && shots[0]?.midnightMeta?.hook);
  const coldOpenEnd = shots[0]?.end ?? 0;
  const finalSfx = isMidnightTheme
    ? sfx
        .filter(item => item.kind !== 'marker' && item.kind !== 'page_turn')
        .filter(item => !(hasCinemaHook && item.time < coldOpenEnd - 0.1 && (item.kind === 'stamp' || item.kind === 'confetti' || item.kind === 'alarm')))
        .map(item => {
          if (item.kind === 'alarm') return { ...item, kind: 'boom', gain: 0.24 };
          if (item.kind === 'swoosh') return { ...item, gain: Math.max(0.20, item.gain ?? 0.20) };
          return item;
        })
    : sfx;

  return {
    version: 1,
    title: ep.title,
    width,
    height,
    fps: ep.fps,
    theme: ep.theme || 'whiteboard-pro',
    visualStyle: ep.visualStyle,
    hudLabel,
    ...(ep.channelBrand ? { channelBrand: ep.channelBrand } : {}),
    ...(ep.disclaimer !== undefined ? { disclaimer: ep.disclaimer } : {}),
    ...(ep.thumbnail ? { thumbnail: ep.thumbnail } : {}),
    ...(accountTimeline ? { accountTimeline } : {}),
    ...(tensionWindows.length ? { audioCues: { tensionWindows } } : {}),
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
    ...(words.length ? { captionWords: words } : {}),
    sfx: finalSfx,
    shots
  };
}

export const followCta = (title, subtext) => ({
  title,
  subtext,
  buttonText: 'Theo dõi kênh',
  accent: 'red'
});

export function createEpisodeTemplate(slug, { template = 'daily', bgmPreset, ratio, voiceId = 'Hải Đăng', theme } = {}) {
  const resolvedTheme = theme || (SERIES_100_TEMPLATES.includes(template) ? 'midnight-capital' : 'whiteboard-pro');
  const isSeries100 = SERIES_100_TEMPLATES.includes(template);
  const resolvedRatio = ratio || (isSeries100 ? '4:5' : '16:9');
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
    zoomOutAtEnd: !isSeries100 && resolvedRatio === '16:9',
    theme: resolvedTheme,
    visualStyle: { hud: true, captionsOverlay: 'karaoke', vfx: true, wobble: true },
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
