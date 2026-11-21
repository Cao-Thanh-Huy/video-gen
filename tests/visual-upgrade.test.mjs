import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ASSETS_DIR, PROJECTS_DIR } from '../src/core/config.mjs';
import { THEME_PRESET_NAMES, loadAndValidateProject } from '../src/core/schema.mjs';
import { synthesizeProceduralSfxWav } from '../src/engine/audio-sfx.mjs';
import { createProjectPainter } from '../src/engine/canvas-renderer.mjs';
import { prepareSketchAsset } from '../src/engine/sketch-tracer.mjs';
import {
  buildAnimatedCandles,
  evaluateLiveTradeMetrics,
  getEventCandleProgress,
  inverseWarpTradeProgress,
  warpTradeProgress
} from '../src/engine/live-charts.mjs';
import { resolveBotMood } from '../src/engine/bot-mascot.mjs';
import { generateEpisodeThumbnail } from '../src/engine/thumbnail.mjs';
import { compileEpisodeToManifest } from '../src/pipeline/episode-compiler.mjs';

test('Contour Stroke Tracer v8 tạo đường nét liên thông (traceMode=contour, strokeBreaks)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contour-v8-'));
  try {
    const sampleImg = path.join(ASSETS_DIR, 'illustrations', 'trading', 'bot-mt5-desk.png');
    const asset = await prepareSketchAsset(sampleImg, 460, 345, tmpDir);
    assert.equal(asset.meta.version, 8);
    assert.equal(asset.meta.traceMode, 'contour');
    assert.ok(Array.isArray(asset.meta.strokeBreaks));
    assert.ok(asset.meta.waypoints.length >= 200);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Procedural UI SFX (marker, swoosh, pop, stamp, tick, confetti) xuất WAV hợp lệ & có tín hiệu', () => {
  const tmpFile = path.join(os.tmpdir(), `ui-sfx-${Date.now()}.wav`);
  try {
    synthesizeProceduralSfxWav(
      [
        { time: 0.05, kind: 'marker', gain: 0.2 },
        { time: 0.25, kind: 'swoosh', gain: 0.2 },
        { time: 0.45, kind: 'pop', gain: 0.25 },
        { time: 0.65, kind: 'stamp', gain: 0.3 },
        { time: 0.85, kind: 'tick', gain: 0.2 },
        { time: 1.05, kind: 'confetti', gain: 0.25 }
      ],
      1.8,
      tmpFile
    );
    const buf = fs.readFileSync(tmpFile);
    assert.equal(buf.subarray(0, 4).toString(), 'RIFF');
    // Kiểm tra có mẫu âm thanh khác 0 ở phần data
    let maxAbs = 0;
    for (let off = 44; off < buf.length - 1; off += 2) {
      const sample = Math.abs(buf.readInt16LE(off));
      if (sample > maxAbs) maxAbs = sample;
    }
    assert.ok(maxAbs > 1000, `Tín hiệu WAV quá nhỏ: ${maxAbs}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
});

test('5 Layout mới (hero-hook, chart-focus, split-compare, timeline-steps, equity-scoreboard) + 3 Theme + Deterministic Parity', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-layouts-'));
  try {
    const baseEpisode = {
      version: 1,
      title: 'Test 5 Layouts Pro',
      template: 'trade-batch',
      ratio: '16:9',
      fps: 30,
      theme: 'dark-fintech',
      visualStyle: { hud: true, captionsOverlay: 'karaoke', vfx: true, wobble: true },
      zones: [
        {
          id: 'z-hero',
          layout: 'hero-hook',
          kicker: 'SERIES 100 LỆNH · TẬP 01',
          heading: 'ĐO TRỌN 100 LỆNH THẬT',
          accent: 'green',
          narration: ['Muốn biết Bot MT5 có ổn định hay không, phải đo trọn 100 lệnh thật.'],
          kpis: [
            { label: 'TIẾN ĐỘ', value: '003 / 100', subtext: 'Lệnh đóng thật', accent: 'sky' },
            { label: 'HIỆU SUẤT', value: '+2.95R', subtext: '+$17.68 ròng', accent: 'green' },
            { label: 'MAX DD', value: '-0.63%', subtext: 'Kiểm soát chặt', accent: 'amber' }
          ],
          callout: { text: 'Không chỉnh thông số giữa đường.', kind: 'note', accent: 'green' }
        },
        {
          id: 'z-chart-tp',
          layout: 'chart-focus',
          kicker: 'LỆNH #002 · XAUUSD BUY',
          heading: 'VƯỢT QUÉT RÂU CHỐT LỜI',
          accent: 'green',
          narration: ['Bot mua vàng, chịu nhịp quét ngược rồi chạm *chốt lời* dương 2,48R.'],
          tradeData: {
            tradeNo: 2,
            symbol: 'XAUUSD',
            side: 'BUY',
            volume: 0.02,
            digits: 2,
            holdMinutes: 80,
            entryPrice: 2632,
            exitPrice: 2639.5,
            sl: 2629,
            tp: 2639.5,
            netProfit: 14.86,
            exitReason: 'TP',
            pipsMoved: 75,
            moveUnit: 'pip',
            slippagePips: 0,
            rMultiple: 2.48,
            maePrice: 2629.05,
            maePips: 29.5
          },
          callout: { text: 'Giữ kỷ luật không cắt non.', kind: 'note', accent: 'green' },
          notes: ['Biên độ +75.0 pip · Giữ 1 giờ 20p'],
          sfx: { kind: 'tp-fanfare', matchPhrase: 'chốt lời', gain: 0.58 }
        },
        {
          id: 'z-compare',
          layout: 'split-compare',
          kicker: 'SO SÁNH TƯ DUY',
          heading: 'FOMO CẢM XÚC VS KỶ LUẬT BOT',
          accent: 'red',
          narration: ['Sự khác biệt nằm ở cách giữ nguyên điểm dừng lỗ.'],
          compare: {
            leftTitle: 'ĐÁM ĐÔNG FOMO',
            leftItems: ['Dời SL khi giá ngược', 'Nhồi lệnh gồng lỗ'],
            rightTitle: 'BOT MT5 KỶ LUẬT',
            rightItems: ['Khóa cứng -1R', 'Giữ trọn sóng TP']
          }
        },
        {
          id: 'z-steps',
          layout: 'timeline-steps',
          kicker: 'QUY TRÌNH 3 BƯỚC',
          heading: 'CÁCH BOT VẬN HÀNH',
          accent: 'green',
          narration: ['Lọc cấu trúc, vào lệnh đúng size và đóng tự động theo kế hoạch.'],
          steps: [
            { number: '01', title: 'Lọc cấu trúc', body: 'Chỉ vào lệnh khi xu hướng rõ ràng.' },
            { number: '02', title: 'Khóa rủi ro 1%', body: 'Đặt sẵn SL/TP cứng ngay khi khớp.' },
            { number: '03', title: 'Tổng kết 100 lệnh', body: 'Đánh giá trên đủ mẫu thống kê.' }
          ]
        },
        {
          id: 'z-equity',
          layout: 'equity-scoreboard',
          kicker: 'TỔNG HỢP 3/100 LỆNH',
          heading: 'CẬP NHẬT VỐN MỐC #003',
          accent: 'green',
          narration: ['Số dư đạt 1017,68$, bấm follow để xem tới lệnh 100!'],
          equityData: {
            initialBalance: 1000,
            targetTrades: 100,
            series: [1000, 993.7, 1008.56, 1017.68],
            results: ['L', 'W', 'W'],
            winRatePct: 66.7,
            totalR: 2.95,
            maxDdPct: 0.6
          },
          cta: { title: 'Theo dõi tới #100', subtext: 'Dữ liệu thật MT5', buttonText: 'Follow kênh', accent: 'red' }
        }
      ]
    };

    const wordsData = {
      sentences: [
        { zoneIndex: 0, start: 0.0, end: 3.5 },
        { zoneIndex: 1, start: 3.8, end: 9.2 },
        { zoneIndex: 2, start: 9.5, end: 13.0 },
        { zoneIndex: 3, start: 13.3, end: 17.0 },
        { zoneIndex: 4, start: 17.3, end: 21.5 }
      ],
      words: [
        { word: 'Muốn', start: 0.1, end: 0.4 },
        { word: 'biết', start: 0.4, end: 0.7 },
        { word: 'Bot', start: 0.7, end: 1.0 },
        { word: '*chốt', start: 7.4, end: 7.8 },
        { word: 'lời*', start: 7.8, end: 8.2 },
        { word: 'follow', start: 19.8, end: 20.3 }
      ]
    };

    for (const themeName of ['whiteboard-pro', 'editorial-warm', 'dark-fintech']) {
      assert.ok(THEME_PRESET_NAMES.includes(themeName));
      const manifest = compileEpisodeToManifest({ ...baseEpisode, theme: themeName }, { wordsData, voiceDurationSec: 21.5 });
      manifest.width = 960;
      manifest.height = 540;
      const pFile = path.join(tmpDir, `project-${themeName}.json`);
      fs.writeFileSync(pFile, JSON.stringify(manifest, null, 2), 'utf8');
      const loaded = loadAndValidateProject(pFile, { requireAudio: false });

      assert.equal(loaded.shots.length, 5);
      assert.ok(loaded.shots[1].layers.some(l => l.type === 'live_candlestick'));
      assert.ok(loaded.shots[1].layers.some(l => l.type === 'rolling_counter'));
      assert.ok(loaded.shots[1].layers.some(l => l.type === 'stamp_verdict'));
      assert.ok(loaded.shots[2].layers.some(l => l.type === 'compare_panel'));
      assert.ok(loaded.shots[3].layers.some(l => l.type === 'step_card'));
      assert.ok(loaded.shots[4].layers.some(l => l.type === 'live_equity'));
      assert.ok(loaded.shots[4].layers.some(l => l.type === 'trade_grid_100'));

      // Kiểm tra tính tất định (Deterministic Parity giữa 2 worker độc lập)
      const painterA = await createProjectPainter(loaded);
      const painterB = await createProjectPainter(loaded);
      for (const t of [1.6, 8.2, 11.4, 15.2, 20.1]) {
        const bufA = Buffer.from(painterA(t).data());
        const bufB = Buffer.from(painterB(t).data());
        assert.equal(Buffer.compare(bufA, bufB), 0, `Frame t=${t} không tất định với theme ${themeName}`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Auto-upgrade tập mẫu tap-01-lenh-001-003 từ mt5-context.json sang Live Charts + 100-Trade Grid', () => {
  const tapDir = path.join(PROJECTS_DIR, 'tap-01-lenh-001-003');
  const episode = JSON.parse(fs.readFileSync(path.join(tapDir, 'episode.json'), 'utf8'));
  const mt5Context = JSON.parse(fs.readFileSync(path.join(tapDir, 'mt5-context.json'), 'utf8'));

  const manifest = compileEpisodeToManifest(episode, { mt5Context });
  assert.equal(manifest.shots.length, 5);
  assert.ok(manifest.shots[1].layers.some(l => l.type === 'live_candlestick'), 'Lệnh #001 phải tự động lên live_candlestick');
  assert.ok(manifest.shots[1].vfxEvents?.some(e => e.kind === 'shake'), 'Lệnh #001 SL phải có screen-shake');
  assert.ok(manifest.shots[2].layers.some(l => l.type === 'live_candlestick'), 'Lệnh #002 phải tự động lên live_candlestick');
  assert.ok(manifest.shots[4].layers.some(l => l.type === 'live_equity'), 'Zone cuối phải tự động lên live_equity');
  assert.ok(manifest.shots[4].layers.some(l => l.type === 'trade_grid_100'), 'Zone cuối phải có trade_grid_100');
});

test('Quy tắc giao dịch biểu đồ động: lệnh thắng tuyệt đối không xuyên SL & Live P&L phản ánh đúng nhịp quét ngược', () => {
  const winBuy = {
    tradeNo: 2,
    symbol: 'XAUUSD',
    side: 'BUY',
    digits: 2,
    entryPrice: 2632,
    exitPrice: 2639.5,
    sl: 2629,
    tp: 2639.5,
    netProfit: 14.86,
    rMultiple: 2.48,
    maePrice: 2629.05,
    maePips: 29.5
  };
  const winCandles = buildAnimatedCandles(winBuy);
  for (let i = 0; i < winCandles.length; i++) {
    assert.ok(winCandles[i].l > winBuy.sl, `Nến #${i} (low=${winCandles[i].l}) chạm/xuyên SL=${winBuy.sl} ở lệnh THẮNG!`);
  }
  // Giữa nhịp quét ngược (progress ~ 0.23), Live P&L phải âm đỏ rồi cuối cùng mới dương +14.86
  const midDip = evaluateLiveTradeMetrics(winBuy, 0.23);
  const endTp = evaluateLiveTradeMetrics(winBuy, 1.0);
  assert.ok(midDip.liveNet < 0 && midDip.liveR < 0, `Live P&L lúc quét ngược phải âm, nhận được ${midDip.liveNet}`);
  assert.equal(endTp.liveNet, 14.86);

  const lossBuy = {
    tradeNo: 1,
    symbol: 'BTCUSD',
    side: 'BUY',
    digits: 2,
    entryPrice: 82450,
    exitPrice: 82250,
    sl: 82250,
    tp: 82950,
    netProfit: -6.3,
    rMultiple: -1.05,
    mfePrice: 82619.88,
    mfePips: 170
  };
  const lossCandles = buildAnimatedCandles(lossBuy);
  for (let i = 0; i < lossCandles.length - 1; i++) {
    assert.ok(lossCandles[i].h < lossBuy.tp, `Nến #${i} chạm TP ở lệnh THUA!`);
    assert.ok(lossCandles[i].l > lossBuy.sl, `Nến #${i} chạm SL sớm trước nến thoát lệnh!`);
  }
  const midPeak = evaluateLiveTradeMetrics(lossBuy, 0.34);
  assert.ok(midPeak.liveNet > 0, `Live P&L lúc đỉnh xanh đầu phiên phải dương, nhận được ${midPeak.liveNet}`);
});

test('Nâng cấp v4: đồng bộ 2 mốc giọng đọc (dramaRatio), tiêu đề không spoiler, Bot thoại theo lệnh & Thumbnail 1280x720', () => {
  // 1. Kiểm tra warpTradeProgress & inverseWarpTradeProgress khép kín
  const eventP = getEventCandleProgress(16);
  const dramaRatio = 0.48;
  assert.ok(Math.abs(warpTradeProgress(dramaRatio, dramaRatio, eventP) - eventP) < 1e-6);
  assert.ok(Math.abs(inverseWarpTradeProgress(eventP, dramaRatio, eventP) - dramaRatio) < 1e-6);

  // 2. Kiểm tra trên tập mẫu thật với audio/words.json có sẵn
  const tapDir = path.join(PROJECTS_DIR, 'tap-01-lenh-001-003');
  const episode = JSON.parse(fs.readFileSync(path.join(tapDir, 'episode.json'), 'utf8'));
  const mt5Context = JSON.parse(fs.readFileSync(path.join(tapDir, 'mt5-context.json'), 'utf8'));
  const wordsPath = path.join(tapDir, 'audio', 'words.json');
  const wordsData = fs.existsSync(wordsPath) ? JSON.parse(fs.readFileSync(wordsPath, 'utf8')) : null;

  const voiceDurationSec = wordsData?.sentences?.at(-1)?.end || 0;
  const manifest = compileEpisodeToManifest(episode, { mt5Context, wordsData, voiceDurationSec });
  assert.ok(manifest.accountTimeline?.events?.length === 3, 'Phải có accountTimeline đủ 3 lệnh');
  assert.ok(manifest.audioCues?.tensionWindows?.length >= 1, 'Phải có tensionWindows cho lệnh quét sát SL');

  // Tiêu đề lệnh #002 ban đầu trung tính không lộ kết quả, chỉ reveal đúng hitLocalSec
  const shot2 = manifest.shots[2];
  const heading2 = shot2.layers.find(l => l.type === 'text' && l.handWrite);
  assert.ok(heading2, 'Shot #002 phải có tiêu đề viết tay');
  assert.ok(!/CHỐT LỜI|CẮT LỖ/i.test(heading2.text), `Tiêu đề ban đầu không được spoil kết quả: "${heading2.text}"`);
  assert.ok(typeof heading2.revealAt === 'number' && /CHỐT LỜI/i.test(heading2.revealText), 'Phải có revealText chốt kết quả đúng lúc TP');

  // Lệnh #002 với words.json thật phải có dramaRatio và tại đúng dramaRatio Live P&L đang đỏ + Bot toát mồ hôi + nói đúng 29.5 pip
  const lc2 = shot2.layers.find(l => l.type === 'live_candlestick');
  if (wordsData) {
    assert.ok(typeof lc2.dramaRatio === 'number', 'Lệnh #002 phải bắt được dramaRatio từ cụm "quét ngược"');
    const atDrama = evaluateLiveTradeMetrics(lc2.trade, lc2.dramaRatio, { dramaRatio: lc2.dramaRatio });
    assert.ok(atDrama.liveNet < 0, `Tại đúng tiếng "quét ngược", Live P&L phải âm đỏ, nhận được ${atDrama.liveNet}`);
    const botAtDrama = resolveBotMood(lc2.trade, lc2.dramaRatio, { dramaRatio: lc2.dramaRatio });
    assert.equal(botAtDrama.mood, 'sweat');
    assert.ok(botAtDrama.line.includes('29.5'), `Lời thoại Bot phải nhắc đúng 29.5 pip: "${botAtDrama.line}"`);
  }

  // 3. Thumbnail 1280x720 PNG tự động
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumb-v4-'));
  try {
    const thumbPath = generateEpisodeThumbnail(manifest, path.join(tmpDir, 'thumbnail.png'));
    assert.ok(fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 20000);
    const sig = fs.readFileSync(thumbPath).subarray(0, 8);
    assert.equal(sig.toString('hex'), '89504e470d0a1a0a', 'Thumbnail phải là file PNG hợp lệ');

    // Kiểm tra thêm các SFX mới click + bell + heartbeat + riser + page_turn
    const wavPath = path.join(tmpDir, 'sfx-v4.wav');
    synthesizeProceduralSfxWav(
      [
        { time: 0.05, kind: 'click', gain: 0.3 },
        { time: 0.2, kind: 'bell', gain: 0.25 },
        { time: 0.5, kind: 'heartbeat', gain: 0.3 },
        { time: 0.8, kind: 'riser', gain: 0.25 },
        { time: 1.1, kind: 'page_turn', gain: 0.25 }
      ],
      1.6,
      wavPath
    );
    assert.ok(fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
