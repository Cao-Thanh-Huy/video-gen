import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DATA_DIR, DEFAULT_LEDGER_PATH, PROJECTS_DIR, STUDIO_ROOT, getPythonBinary } from '../core/config.mjs';
import { ensureProjectDirs, saveJsonAtomic } from '../core/cache.mjs';
import { compileEpisodeToManifest, followCta } from './episode-compiler.mjs';
import { renderEquityCurvePng, renderTradeWavePng } from './chart-sketch.mjs';

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function formatViDec(val, decimals = 2) {
  const num = Number(val || 0);
  if (decimals <= 0) return String(Math.round(num));
  return num.toFixed(decimals).replace(/\.?0+$/, '').replace('.', ',');
}

function formatMoveShort(val, moveUnit = 'pip') {
  const abs = Math.abs(Number(val || 0));
  return moveUnit === 'giá' ? String(Math.round(abs)) : abs.toFixed(1);
}

function formatHoldVi(minutes = 0) {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} giờ ${rem}p` : `${h} giờ`;
}

/**
 * Tạo gợi ý lời thoại Tiếng Việt tự nhiên (hệ thống TTS tự chuẩn hóa số/ký hiệu khi đọc)
 */
export function toVietnameseSpeechHints(trade) {
  const sideText = trade.side === 'BUY' ? 'mua' : 'bán';
  const net = Number(trade.netProfit || 0);
  const isWin = net >= 0;
  const rText = `${isWin ? '+' : '-'}${formatViDec(Math.abs(trade.rMultiple || 0), 2)}R`;
  const usdText = `${formatViDec(Math.abs(net), 2)}$`;
  const reasonText =
    trade.exitReason === 'TP'
      ? '*chốt lời*'
      : trade.exitReason === 'SL'
        ? '*cắt lỗ*'
        : trade.exitReason === 'MANUAL'
          ? 'chủ động đóng'
          : 'chủ động thoát sớm';

  return {
    sideSpeech: sideText,
    netSpeech: `${isWin ? 'lãi' : 'âm'} ${usdText}`,
    rSpeech: rText,
    moveSpeech: `${formatMoveShort(trade.pipsMoved, trade.moveUnit)} ${trade.moveUnit}`,
    reasonSpeech: reasonText,
    suggestedLine: `Lệnh #${trade.tradeNo}, mình vào ${sideText} ${trade.symbol} và ${reasonText} ${rText}, tương đương ${isWin ? 'lãi' : 'lỗ'} ${usdText}.`
  };
}

/**
 * Gợi ý loại video tiếp theo dựa trên tiến độ đóng lệnh trong ledger-100.json & ngày trong tuần
 */
export function recommendNextEpisode(ledger, now = new Date()) {
  const trades = Array.isArray(ledger?.trades) ? ledger.trades : [];
  const unfeatured = trades.filter(t => !t.featuredIn);
  const day = now.getDay(); // 0 = CN, 6 = T7
  const isWeekend = day === 0 || day === 6;

  if (isWeekend && trades.length > 0) {
    return {
      recommendedTemplate: 'weekly-100',
      reason: 'Cuối tuần: tổng hợp tuần + đường cong vốn hành trình 100 lệnh.',
      candidateTradeNumbers: trades.slice(-7).map(t => t.tradeNo)
    };
  }

  if (unfeatured.length >= 2) {
    const batch = unfeatured.slice(0, 3);
    return {
      recommendedTemplate: 'trade-batch',
      reason: `Đã có ${unfeatured.length} lệnh đóng mới chưa lên sóng — gom ${batch.length} lệnh (#${batch.map(t => t.tradeNo).join(', #')}) dựng video phân tích.`,
      candidateTradeNumbers: batch.map(t => t.tradeNo)
    };
  }

  if (unfeatured.length === 1) {
    const ageHours = (now.getTime() - Date.parse(unfeatured[0].exitTimeIso || now.toISOString())) / 3600000;
    if (ageHours >= 30) {
      return {
        recommendedTemplate: 'trade-batch',
        reason: `Có 1 lệnh #${unfeatured[0].tradeNo} đã đóng quá 30 giờ — lên video phân tích chuyên sâu 1 lệnh.`,
        candidateTradeNumbers: [unfeatured[0].tradeNo]
      };
    }
    return {
      recommendedTemplate: 'hot-news',
      reason: `Mới có 1 lệnh #${unfeatured[0].tradeNo} chưa lên sóng — nên làm xen kẽ 1 video Tin nóng hoặc Chủ đề Trading trong lúc chờ đóng thêm lệnh.`,
      candidateTradeNumbers: [unfeatured[0].tradeNo]
    };
  }

  return {
    recommendedTemplate: now.getDate() % 2 === 0 ? 'hot-news' : 'topic',
    reason: 'Chưa có lệnh đóng mới chưa lên sóng — làm video Tin nóng Internet hoặc Kiến thức Kiểm chứng hệ thống.',
    candidateTradeNumbers: []
  };
}

/**
 * Gọi Python mt5-sync.py để đồng bộ lệnh đóng mới từ MT5 Terminal (hoặc fixture/demo)
 */
export function syncMt5Ledger({
  ledgerPath,
  since,
  maxTrades = 100,
  symbol,
  magic,
  timeframe,
  terminalPath,
  mockFixture,
  demo = false,
  pythonBin = getPythonBinary()
} = {}) {
  const resolvedLedger = path.resolve(
    ledgerPath || (demo ? path.join(DATA_DIR, 'demo-ledger-100.json') : DEFAULT_LEDGER_PATH)
  );
  const pyScript = path.join(STUDIO_ROOT, 'src', 'pipeline', 'mt5-sync.py');
  const args = [pyScript, '--ledger', resolvedLedger, '--max-trades', String(maxTrades)];

  if (since) args.push('--since', String(since));
  if (symbol) args.push('--symbol', String(symbol));
  if (magic !== undefined && magic !== null) args.push('--magic', String(magic));
  if (timeframe) args.push('--timeframe', String(timeframe));
  if (terminalPath) args.push('--terminal-path', String(terminalPath));
  if (mockFixture) args.push('--mock-fixture', path.resolve(mockFixture));
  if (demo) args.push('--demo');

  const res = spawnSync(pythonBin, args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  });

  if (res.error || res.status !== 0) {
    throw new Error(res.stderr?.trim() || res.error?.message || 'Đồng bộ MT5 thất bại');
  }

  const syncReport = JSON.parse(res.stdout);
  const ledger = readJsonIfExists(resolvedLedger);
  const recommendation = recommendNextEpisode(ledger);
  return {
    ...syncReport,
    recommendation
  };
}

function formatUsdSigned(val) {
  const n = Number(val || 0);
  const sign = n >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

function downsampleWavePreservingExtrema(bars, side = 'BUY', maxPoints = 24) {
  if (!Array.isArray(bars) || bars.length <= maxPoints) return bars || [];
  const isBuy = String(side || 'BUY').toUpperCase() === 'BUY';
  let maeIdx = 0;
  let mfeIdx = 0;
  for (let i = 1; i < bars.length - 1; i++) {
    const h = Number(bars[i].h ?? bars[i].high ?? bars[i].c ?? bars[i].close);
    const l = Number(bars[i].l ?? bars[i].low ?? bars[i].c ?? bars[i].close);
    const curMae = isBuy ? Number(bars[maeIdx].l ?? bars[maeIdx].low ?? bars[maeIdx].c) : Number(bars[maeIdx].h ?? bars[maeIdx].high ?? bars[maeIdx].c);
    const curMfe = isBuy ? Number(bars[mfeIdx].h ?? bars[mfeIdx].high ?? bars[mfeIdx].c) : Number(bars[mfeIdx].l ?? bars[mfeIdx].low ?? bars[mfeIdx].c);
    if ((isBuy && l < curMae) || (!isBuy && h > curMae)) maeIdx = i;
    if ((isBuy && h > curMfe) || (!isBuy && l < curMfe)) mfeIdx = i;
  }
  const keep = new Set([0, bars.length - 1, maeIdx, mfeIdx]);
  const others = [];
  for (let i = 0; i < bars.length; i++) {
    if (!keep.has(i)) others.push(i);
  }
  const room = Math.max(0, maxPoints - keep.size);
  for (let k = 0; k < room && others.length > 0; k++) {
    const pick = others[Math.min(others.length - 1, Math.floor((k * others.length) / room))];
    keep.add(pick);
  }
  return [...keep].sort((a, b) => a - b).map(i => bars[i]);
}

function extractInTradeWave(trade) {
  if (Array.isArray(trade.inTradeWave) && trade.inTradeWave.length >= 2) {
    return downsampleWavePreservingExtrema(trade.inTradeWave, trade.side, 24);
  }
  const rawWave = Array.isArray(trade.wave) ? trade.wave : (Array.isArray(trade.candles) ? trade.candles : []);
  if (!rawWave.length) return [];

  const entrySec = trade.entryTimeMsc ? Math.floor(Number(trade.entryTimeMsc) / 1000) : null;
  const exitSec = trade.exitTimeMsc ? Math.ceil(Number(trade.exitTimeMsc) / 1000) : null;
  let filtered = rawWave;
  if (entrySec && exitSec && rawWave.every(b => typeof (b.t ?? b.time) === 'number' && Number(b.t ?? b.time) > 1e8)) {
    const inside = rawWave.filter(b => {
      const ts = Number(b.t ?? b.time);
      return ts >= entrySec - 60 && ts <= exitSec + 60;
    });
    if (inside.length >= 2) filtered = inside;
  }
  return downsampleWavePreservingExtrema(filtered, trade.side, 24);
}

function compactTradeData(trade) {
  const wave = extractInTradeWave(trade);
  const candleCount = Number(trade.inTradeCandleCount || trade.candleCount || wave.length || 0);
  return {
    tradeNo: trade.tradeNo,
    symbol: trade.symbol,
    side: trade.side,
    volume: trade.volume,
    digits: trade.digits,
    entryTimeMsc: trade.entryTimeMsc,
    exitTimeMsc: trade.exitTimeMsc,
    holdMinutes: trade.holdMinutes,
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice,
    sl: trade.sl,
    tp: trade.tp,
    initialSl: trade.initialSl,
    netProfit: trade.netProfit,
    balanceAfter: trade.balanceAfter,
    exitReason: trade.exitReason,
    pipsMoved: trade.pipsMoved,
    moveUnit: trade.moveUnit,
    slippagePips: trade.slippagePips,
    rMultiple: trade.rMultiple,
    waveTimeframe: trade.waveTimeframe || trade.timeframe || trade.tf || 'M5',
    ...(candleCount > 0 ? { inTradeCandleCount: candleCount } : {}),
    mfePrice: trade.mfePrice,
    maePrice: trade.maePrice,
    mfePips: trade.mfePips,
    maePips: trade.maePips,
    ...(wave.length ? { wave } : {})
  };
}

function buildTradeZone(trade, waveRelPath, idx) {
  const isWin = Number(trade.netProfit || 0) >= 0;
  const noPad = String(trade.tradeNo).padStart(3, '0');
  const sign = isWin ? '+' : '';
  const rSign = Number(trade.rMultiple || 0) >= 0 ? '+' : '';
  const rFixed = Number(trade.rMultiple || 0).toFixed(2);
  const hints = toVietnameseSpeechHints(trade);
  const sfxKind = isWin
    ? (Number(trade.rMultiple) >= 2 ? 'tp-fanfare' : 'tp-chime')
    : 'sl-shield';
  const matchPhrase = trade.exitReason === 'TP' ? 'chốt lời' : trade.exitReason === 'SL' ? 'cắt lỗ' : undefined;

  const holdLabel = formatHoldVi(trade.holdMinutes);
  const maeVal = Math.abs(Number(trade.maePips || 0));
  const maeStr = formatMoveShort(maeVal, trade.moveUnit);
  const mfeStr = formatMoveShort(trade.mfePips, trade.moveUnit);
  const moveValStr = formatMoveShort(trade.pipsMoved, trade.moveUnit);
  const pipsSign = Number(trade.pipsMoved || 0) >= 0 ? '+' : '-';
  const isDeepSweep = maeVal >= Math.max(5, Math.abs(Number(trade.pipsMoved || 0)) * 0.35);

  let heading = `LỆNH #${noPad} · CẮT LỖ KỶ LUẬT`;
  let calloutObj = {
    text: `Kỷ luật cắt gọn ${rFixed}R khi gãy cấu trúc — không dời SL gồng lỗ.`,
    kind: 'alert',
    accent: 'red'
  };

  if (isWin) {
    if (maeVal <= 0) {
      heading = `LỆNH #${noPad} · CHỐT LỜI ĐÚNG KẾ HOẠCH`;
      calloutObj = {
        text: 'Giữ trọn vị thế theo tỷ lệ R:R gốc — không chốt non giữa đường.',
        kind: 'note',
        accent: 'green'
      };
    } else if (isDeepSweep && idx % 2 === 0) {
      heading = `LỆNH #${noPad} · VƯỢT QUÉT RÂU CHỐT LỜI`;
      calloutObj = {
        text: `Chịu nhịp quét ngược ${maeStr} ${trade.moveUnit} không can thiệp — bắt trọn sóng ${rSign}${rFixed}R.`,
        kind: 'note',
        accent: 'green'
      };
    } else {
      heading = `LỆNH #${noPad} · BÁM XU HƯỚNG CHỐT LỜI`;
      calloutObj = {
        text: `Bám đúng cấu trúc ${moveValStr} ${trade.moveUnit} — chốt lời theo kế hoạch tại TP (${rSign}${rFixed}R).`,
        kind: 'note',
        accent: 'green'
      };
    }
  }

  const secondLine = isWin
    ? (maeVal > 0
        ? `Quét ngược ${maeStr} ${trade.moveUnit} nhưng mình giữ nguyên kỷ luật, không cắt non.`
        : `Giữ trọn vị thế ${holdLabel}, trượt giá ${formatMoveShort(trade.slippagePips, trade.moveUnit)} ${trade.moveUnit}.`)
    : (Number(trade.mfePips || 0) > 0
        ? `Đầu phiên xanh ${mfeStr} ${trade.moveUnit} rồi đảo chiều, mình giữ SL cứng, không dời tay gồng lỗ.`
        : `Đóng dứt khoát sau ${holdLabel} tại mức bảo vệ vốn.`);

  return {
    id: `zone-trade-${noPad}`,
    layout: 'chart-focus',
    kicker: `PHÂN TÍCH LỆNH #${noPad} · ${trade.symbol} ${trade.side}`,
    heading,
    accent: isWin ? 'green' : 'red',
    image: waveRelPath,
    tradeData: compactTradeData(trade),
    narration: [
      hints.suggestedLine,
      secondLine
    ],
    badge: {
      text: `${formatUsdSigned(trade.netProfit)} (${rSign}${rFixed}R)`,
      color: isWin ? 'green' : 'red',
      style: 'circle'
    },
    callout: calloutObj,
    notes: [`Biên độ ${pipsSign}${moveValStr} ${trade.moveUnit} · Giữ ${holdLabel}`],
    ...(idx < 3 ? {
      sfx: {
        kind: sfxKind,
        ...(matchPhrase ? { matchPhrase } : {}),
        gain: 0.58
      }
    } : {})
  };
}

/**
 * Chuẩn bị thư mục tập video mới từ dữ liệu MT5 trong sổ cái ledger-100.json:
 * - Vẽ ảnh sóng PNG từng lệnh & đường cong vốn equity-100.png
 * - Xuất mt5-context.json, episode.json & biên dịch project.json
 */
export function prepareMt5Episode({
  slug,
  ledgerPath = DEFAULT_LEDGER_PATH,
  template = 'trade-batch',
  tradeNumbers,
  count = 2,
  ratio = '4:5',
  theme = 'midnight-capital',
  projectsDir = PROJECTS_DIR
} = {}) {
  if (!slug) throw new Error('Vui lòng truyền tên tập (slug)');
  const resolvedLedger = path.resolve(ledgerPath);
  const ledger = readJsonIfExists(resolvedLedger);
  if (!ledger || !Array.isArray(ledger.trades) || ledger.trades.length === 0) {
    throw new Error(`Chưa có lệnh đã đóng nào trong sổ cái: ${resolvedLedger}. Hãy chạy mt5:sync trước.`);
  }

  let selectedTrades = [];
  if (Array.isArray(tradeNumbers) && tradeNumbers.length > 0) {
    const wanted = new Set(tradeNumbers.map(Number));
    selectedTrades = ledger.trades.filter(t => wanted.has(t.tradeNo));
  } else if (template === 'weekly-100') {
    selectedTrades = ledger.trades.slice(-7);
  } else {
    const unfeatured = ledger.trades.filter(t => !t.featuredIn);
    const takeN = Math.max(1, Math.min(3, Number(count) || 2));
    selectedTrades = (unfeatured.length > 0 ? unfeatured : ledger.trades).slice(0, takeN);
  }

  if (selectedTrades.length === 0) {
    throw new Error('Không tìm thấy lệnh phù hợp trong ledger-100.json');
  }

  const baseDir = path.isAbsolute(slug) ? slug : path.join(projectsDir, slug);
  const episodeFile = path.join(baseDir, 'episode.json');
  if (fs.existsSync(episodeFile)) {
    throw new Error(`Tập video đã tồn tại tại: ${episodeFile}`);
  }

  ensureProjectDirs(baseDir);
  const imagesDir = path.join(baseDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  const maxTradeNo = Math.max(...selectedTrades.map(t => t.tradeNo));
  const equityFile = path.join(imagesDir, 'equity-100.png');
  renderEquityCurvePng(ledger, equityFile, { upToTradeNo: maxTradeNo });

  const waveRelByTradeNo = new Map();
  for (const t of selectedTrades) {
    const fname = `trade-wave-${String(t.tradeNo).padStart(3, '0')}.png`;
    renderTradeWavePng(t, path.join(imagesDir, fname));
    waveRelByTradeNo.set(t.tradeNo, `images/${fname}`);
  }

  const batchNet = Number(selectedTrades.reduce((s, t) => s + Number(t.netProfit || 0), 0).toFixed(2));
  const batchR = Number(selectedTrades.reduce((s, t) => s + Number(t.rMultiple || 0), 0).toFixed(2));
  const targetTrades = Number(ledger.targetTrades || 100);
  const firstNo = String(selectedTrades[0].tradeNo).padStart(3, '0');
  const lastNo = String(selectedTrades.at(-1).tradeNo).padStart(3, '0');
  const rangeLabel = selectedTrades.length === 1 ? `#${firstNo}` : `#${firstNo}–#${lastNo}`;
  const isBatchUp = batchNet >= 0;

  // Snapshot chỉ số tích lũy đúng tại mốc maxTradeNo
  const snapTrades = ledger.trades.filter(t => t.tradeNo <= maxTradeNo);
  const initBal = Number(ledger.initialBalance || 1000);
  let snapBal = initBal;
  let peakBal = initBal;
  let snapMaxDdPctRaw = 0;
  let snapWins = 0;
  for (const t of snapTrades) {
    snapBal = Number(t.balanceAfter ?? (snapBal + Number(t.netProfit || 0)));
    if (snapBal > peakBal) peakBal = snapBal;
    if (peakBal > 0) snapMaxDdPctRaw = Math.max(snapMaxDdPctRaw, ((peakBal - snapBal) / peakBal) * 100);
    if (Number(t.netProfit || 0) > 0.01) snapWins += 1;
  }
  const snapBalance = Number(snapBal.toFixed(2));
  const snapTotalR = Number((snapTrades.at(-1)?.cumR ?? snapTrades.reduce((s, t) => s + Number(t.rMultiple || 0), 0)).toFixed(2));
  const snapWinRatePct = snapTrades.length > 0 ? Number(((snapWins / snapTrades.length) * 100).toFixed(1)) : 0;
  const snapMaxDdPct = Number(snapMaxDdPctRaw.toFixed(1));

  const equitySeries = [initBal];
  const tradeResults = [];
  let runEq = initBal;
  for (const t of snapTrades) {
    runEq = Number(t.balanceAfter ?? (runEq + Number(t.netProfit || 0)));
    equitySeries.push(Number(runEq.toFixed(2)));
    const net = Number(t.netProfit || 0);
    tradeResults.push(net > 0.01 ? 'W' : net < -0.01 ? 'L' : 'B');
  }
  const equityData = {
    initialBalance: initBal,
    targetTrades,
    series: equitySeries,
    results: tradeResults,
    winRatePct: snapWinRatePct,
    totalR: snapTotalR,
    maxDdPct: snapMaxDdPct
  };

  let zones;
  if (template === 'weekly-100') {
    const best = [...selectedTrades].sort((a, b) => b.netProfit - a.netProfit)[0];
    const worst = [...selectedTrades].sort((a, b) => a.netProfit - b.netProfit)[0];
    zones = [
      {
        id: 'zone-1-overview',
        layout: 'hero-hook',
        kicker: `TỔNG KẾT TUẦN · ${String(maxTradeNo).padStart(3, '0')}/${targetTrades} LỆNH`,
        heading: 'NHẬT KÝ TUẦN & ĐỘ ỔN ĐỊNH',
        accent: isBatchUp ? 'green' : 'red',
        image: '@assets/illustrations/trading/bot-mt5-desk.png',
        narration: [
          `Tổng kết tuần hành trình 100 lệnh, hệ thống vừa đi qua thêm ${selectedTrades.length} lệnh đóng thực tế trên MT5.`,
          `Hiện tại chúng ta đã cán mốc #${maxTradeNo}/${targetTrades} lệnh với tỷ lệ thắng ${formatViDec(snapWinRatePct, 1)}%.`
        ],
        kpis: [
          { label: 'TIẾN ĐỘ CHUỖI', value: `${String(maxTradeNo).padStart(3, '0')} / ${targetTrades}`, subtext: 'Lệnh đóng thật trên MT5', accent: 'sky' },
          { label: 'KẾT QUẢ TUẦN', value: `${batchR >= 0 ? '+' : ''}${batchR}R`, subtext: `${formatUsdSigned(batchNet)} ròng`, accent: isBatchUp ? 'green' : 'red' },
          { label: 'TỶ LỆ THẮNG', value: `${snapWinRatePct}%`, subtext: `MaxDD -${snapMaxDdPct}%`, accent: 'amber' }
        ],
        card: {
          label: 'KẾT QUẢ CỤM TUẦN',
          value: `${formatUsdSigned(batchNet)} (${batchR >= 0 ? '+' : ''}${batchR}R)`,
          subtext: `Số dư tại lệnh #${String(maxTradeNo).padStart(3, '0')}: $${snapBalance.toFixed(2)}`
        },
        callout: {
          text: `Đã xong ${maxTradeNo}/${targetTrades} lệnh · Còn ${Math.max(0, targetTrades - maxTradeNo)} lệnh kiểm chứng phía trước.`,
          kind: 'note',
          accent: isBatchUp ? 'green' : 'red'
        }
      },
      buildTradeZone(best, waveRelByTradeNo.get(best.tradeNo), 0),
      ...(worst && worst.tradeNo !== best.tradeNo ? [buildTradeZone(worst, waveRelByTradeNo.get(worst.tradeNo), 1)] : []),
      {
        id: 'zone-equity-curve',
        layout: 'equity-scoreboard',
        kicker: 'ĐƯỜNG CONG VỐN TÍCH LŨY',
        heading: 'ĐƯỜNG CONG VỐN & ĐỘ ỔN ĐỊNH',
        accent: snapTotalR >= 0 ? 'green' : 'red',
        image: 'images/equity-100.png',
        equityData,
        narration: [
          `Nhìn vào đường cong vốn tích lũy đến lệnh #${maxTradeNo}, mức sụt giảm tối đa hiện là ${formatViDec(snapMaxDdPct, 1)}%.`,
          'Cuối tuần đóng máy nghỉ ngơi! [ngắt 0.5s] Nhấn follow kênh để đón xem chuỗi lệnh tuần giao dịch kế tiếp.'
        ],
        badge: {
          text: `TỔNG ${snapTotalR >= 0 ? '+' : ''}${snapTotalR}R · MAXDD -${snapMaxDdPct}%`,
          color: snapTotalR >= 0 ? 'green' : 'red',
          style: 'underline'
        },
        cta: followCta('Theo dõi hành trình tới lệnh #100', 'Cập nhật mỗi cuối tuần · Lịch sử thật MT5')
      }
    ];
  } else {
    zones = [
      {
        id: 'zone-1-hook',
        layout: 'hero-hook',
        kicker: `HÀNH TRÌNH 100 LỆNH MT5 · ${rangeLabel}`,
        heading: 'KIỂM CHỨNG ĐỘ ỔN ĐỊNH HỆ THỐNG',
        accent: isBatchUp ? 'green' : 'red',
        image: '@assets/illustrations/trading/bot-mt5-desk.png',
        narration: [
          `Hành trình 100 lệnh thực chiến kiểm chứng kỷ luật phân tích kỹ thuật trên MT5... [ngắt 0.55s] Hôm nay cùng mổ xẻ cụm lệnh ${selectedTrades.map(t => `#${t.tradeNo}`).join(', ')}.`
        ],
        kpis: [
          { label: 'TIẾN ĐỘ CHUỖI', value: `${String(maxTradeNo).padStart(3, '0')} / ${targetTrades}`, subtext: 'Lệnh đóng thật MT5', accent: 'sky' },
          { label: 'HIỆU SUẤT CỤM', value: `${batchR >= 0 ? '+' : ''}${batchR}R`, subtext: `${formatUsdSigned(batchNet)} · Số dư $${snapBalance.toFixed(2)}`, accent: isBatchUp ? 'green' : 'red' },
          { label: 'SỤT GIẢM TỐI ĐA', value: `-${snapMaxDdPct}%`, subtext: `Winrate ${snapWinRatePct}%`, accent: 'amber' }
        ],
        card: {
          label: `TIẾN ĐỘ ${String(maxTradeNo).padStart(3, '0')} / ${targetTrades}`,
          value: `${formatUsdSigned(batchNet)} (${batchR >= 0 ? '+' : ''}${batchR}R)`,
          subtext: `Số dư MT5: $${snapBalance.toFixed(2)}`
        },
        callout: {
          text: 'Chỉ phân tích lệnh đã đóng thật trên MT5 — giữ nguyên thông số gốc suốt 100 lệnh.',
          kind: 'note',
          accent: isBatchUp ? 'green' : 'red'
        }
      },
      ...selectedTrades.map((t, idx) => buildTradeZone(t, waveRelByTradeNo.get(t.tradeNo), idx)),
      {
        id: 'zone-last-equity',
        layout: 'equity-scoreboard',
        kicker: `TỔNG HỢP SAU ${maxTradeNo}/${targetTrades} LỆNH`,
        heading: `CẬP NHẬT VỐN MỐC #${String(maxTradeNo).padStart(3, '0')}`,
        accent: snapTotalR >= 0 ? 'green' : 'red',
        image: 'images/equity-100.png',
        equityData,
        narration: [
          `Cộng dồn tới lệnh #${maxTradeNo}, tổng hiệu suất đang là ${snapTotalR >= 0 ? '+' : '-'}${formatViDec(Math.abs(snapTotalR), 2)}R... [ngắt 0.55s] Bấm follow kênh để xem tiếp hành trình tới lệnh #100 nhé!`
        ],
        badge: {
          text: `SỐ DƯ $${snapBalance.toFixed(2)}`,
          color: snapTotalR >= 0 ? 'green' : 'red',
          style: 'underline'
        },
        notes: [`Winrate ${snapWinRatePct}% · MaxDD -${snapMaxDdPct}%`],
        cta: followCta('Theo dõi hành trình tới lệnh #100', 'Cập nhật mỗi ngày · Minh bạch dữ liệu thật MT5')
      }
    ];
  }

  const episode = {
    version: 1,
    title: `100 Lệnh MT5 (${rangeLabel}/${targetTrades})`,
    template,
    ratio,
    fps: 30,
    zoomOutAtEnd: false,
    theme,
    visualStyle: { hud: true, captionsOverlay: 'karaoke', vfx: true, wobble: true },
    hand: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
    voice: { provider: 'vieneu', voiceId: 'Hải Đăng', lead: 0.15, tail: 1.15 },
    bgm: { preset: template === 'weekly-100' ? 'B7' : 'B1', gain: 0.38, ducking: true },
    seriesMeta: {
      tradeNumbers: selectedTrades.map(t => t.tradeNo),
      ledgerPath: resolvedLedger,
      progressLabel: `${String(maxTradeNo).padStart(3, '0')}/${targetTrades}`
    },
    zones
  };

  const contextFile = path.join(baseDir, 'mt5-context.json');
  saveJsonAtomic(contextFile, {
    generatedAt: new Date().toISOString(),
    ledgerPath: resolvedLedger,
    ledgerStats: ledger.stats,
    trades: selectedTrades.map(t => {
      const compactWave = extractInTradeWave(t);
      const candleCount = Number(t.inTradeCandleCount || t.candleCount || compactWave.length || 0);
      return {
        ...t,
        waveCount: (t.wave || []).length,
        inTradeCandleCount: candleCount,
        wave: compactWave,
        inTradeWave: compactWave,
        speechHints: toVietnameseSpeechHints(t),
        chartImage: waveRelByTradeNo.get(t.tradeNo)
      };
    }),
    equityImage: 'images/equity-100.png'
  });

  saveJsonAtomic(episodeFile, episode);
  const manifest = compileEpisodeToManifest(episode);
  const projectFile = path.join(baseDir, 'project.json');
  saveJsonAtomic(projectFile, manifest);

  return {
    baseDir,
    episodeFile,
    projectFile,
    contextFile,
    equityFile,
    tradeNumbers: selectedTrades.map(t => t.tradeNo),
    zones: episode.zones.length
  };
}

/**
 * Đánh dấu các lệnh đã lên video trong ledger-100.json để không bị trùng ở tập sau
 */
export function markEpisodeTradesFeatured(baseDir, { ledgerPath } = {}) {
  const episodeFile = path.join(baseDir, 'episode.json');
  if (!fs.existsSync(episodeFile)) return null;
  const episode = JSON.parse(fs.readFileSync(episodeFile, 'utf8'));
  const tradeNumbers = episode?.seriesMeta?.tradeNumbers;
  if (!Array.isArray(tradeNumbers) || tradeNumbers.length === 0) return null;

  const targetLedger = path.resolve(ledgerPath || episode.seriesMeta.ledgerPath || DEFAULT_LEDGER_PATH);
  const ledger = readJsonIfExists(targetLedger);
  if (!ledger || !Array.isArray(ledger.trades)) return null;

  const slug = path.basename(baseDir);
  const nowIso = new Date().toISOString();
  const wanted = new Set(tradeNumbers.map(Number));
  let markedCount = 0;

  for (const t of ledger.trades) {
    if (wanted.has(t.tradeNo)) {
      t.featuredIn = slug;
      t.featuredAt = nowIso;
      markedCount++;
    }
  }
  if (ledger.stats) {
    ledger.stats.unfeaturedCount = ledger.trades.filter(t => !t.featuredIn).length;
  }
  ledger.updatedAt = nowIso;
  saveJsonAtomic(targetLedger, ledger);

  return { ledgerPath: targetLedger, slug, markedCount, tradeNumbers };
}
