import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ASSETS_DIR, PROJECTS_DIR } from '../src/core/config.mjs';
import { THEME_PRESET_NAMES, getDesignPlane, loadAndValidateProject } from '../src/core/schema.mjs';
import { synthesizeProceduralSfxWav } from '../src/engine/audio-sfx.mjs';
import { createProjectPainter } from '../src/engine/canvas-renderer.mjs';
import { prepareSketchAsset } from '../src/engine/sketch-tracer.mjs';
import {
  buildAnimatedCandles,
  computeTradeRMeterBounds,
  evaluateLiveTradeMetrics,
  findTradeEventIndex,
  getEventCandleProgress,
  inverseWarpTradeProgress,
  warpTradeProgress
} from '../src/engine/live-charts.mjs';
import { buildKaraokeChunks } from '../src/engine/overlays.mjs';
import { resolveBotMood } from '../src/engine/bot-mascot.mjs';
import { generateEpisodeThumbnail } from '../src/engine/thumbnail.mjs';
import { compileEpisodeToManifest } from '../src/pipeline/episode-compiler.mjs';
import { spawnSync } from 'node:child_process';
import { getPythonBinary, STUDIO_ROOT } from '../src/core/config.mjs';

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

test('Nâng cấp v4: đồng bộ 2 mốc giọng đọc (dramaRatio), tiêu đề không spoiler, Bot thoại theo lệnh & Thumbnail dọc 9:16 (1080x1920)', async () => {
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

  // 3. Thumbnail Poster dọc 9:16 (1080x1920) PNG tự động
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumb-v4-'));
  try {
    const thumbPath = await generateEpisodeThumbnail(manifest, path.join(tmpDir, 'thumbnail.png'));
    assert.ok(fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 20000);
    const hdr = fs.readFileSync(thumbPath).subarray(0, 24);
    assert.equal(hdr.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Thumbnail phải là file PNG hợp lệ');
    const pngW = hdr.readUInt32BE(16);
    const pngH = hdr.readUInt32BE(20);
    assert.equal(pngW, 1080, `Thumbnail rộng phải là 1080px, nhận ${pngW}`);
    assert.equal(pngH, 1920, `Thumbnail cao phải là 1920px (9:16), nhận ${pngH}`);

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

test('Nâng cấp v5 Broadcast & Real-MT5: phát âm "rờ", R-Meter thật, nến MT5 <=20 cây, phụ đề không cắt từ ghép & Bot không spoil sớm', () => {
  // 1. Phát âm Tiếng Việt "R" -> "rờ" tự nhiên kiểu dân trade Việt + hỗ trợ khung TF M5/M15/H1
  const py = getPythonBinary();
  const pyRes = spawnSync(
    py,
    [
      '-c',
      `import sys; sys.path.insert(0, ${JSON.stringify(path.join(STUDIO_ROOT, 'src', 'pipeline'))}); ` +
      'import importlib.util; ' +
      `spec = importlib.util.spec_from_file_location("vt", ${JSON.stringify(path.join(STUDIO_ROOT, 'src', 'pipeline', 'vieneu-tts.py'))}); ` +
      'vt = importlib.util.module_from_spec(spec); spec.loader.exec_module(vt); ' +
      'print(vt.normalize_vi_spoken("Cắt lỗ -1,05R và chốt lời +2,48R trên khung M15 tỷ lệ R:R 1:2, lỗ R giảm mạnh"))'
    ],
    { encoding: 'utf8' }
  );
  assert.equal(pyRes.status, 0, pyRes.stderr);
  const spoken = pyRes.stdout.trim();
  assert.ok(spoken.includes('rờ') && !spoken.includes('e rờ'), `Phải phiên âm R thành "rờ" (không dùng "e rờ"): ${spoken}`);
  assert.ok(spoken.includes('mờ mười lăm'), `Phải phiên âm M15 thành "mờ mười lăm": ${spoken}`);
  assert.ok(spoken.includes('rờ trên rờ'), `Phải phiên âm R:R thành "rờ trên rờ": ${spoken}`);
  assert.ok(spoken.includes('lỗ rờ'), `Phải phiên âm "lỗ R" thành "lỗ rờ": ${spoken}`);

  // 2. R-Meter tính chuẩn từ khoảng cách SL/TP thật
  const b1 = computeTradeRMeterBounds({ entryPrice: 82450, sl: 82250, tp: 82950, netProfit: -6.3, rMultiple: -1.05, exitReason: 'SL' });
  assert.equal(b1.minR, -1.05);
  assert.equal(b1.maxR, 2.5);
  const b2 = computeTradeRMeterBounds({ entryPrice: 2632, sl: 2629, tp: 2639.5, netProfit: 14.86, rMultiple: 2.48, exitReason: 'TP' });
  assert.equal(b2.maxR, 2.48);
  const b3 = computeTradeRMeterBounds({ entryPrice: 154.28, sl: 154.465, tp: 153.99, netProfit: 9.12, rMultiple: 1.52, exitReason: 'TP' });
  assert.equal(b3.maxR, 1.52);

  // 3. Nến MT5 thật (9 cây nến trên M5, quét sâu nhất ở cây #2) phải giữ nguyên không bị giả lập 16 cây
  const realWave = [
    { t: 1, o: 2632.0, h: 2632.4, l: 2631.4, c: 2631.6 },
    { t: 2, o: 2631.6, h: 2631.8, l: 2630.2, c: 2630.5 },
    { t: 3, o: 2630.5, h: 2631.2, l: 2629.1, c: 2631.0 },
    { t: 4, o: 2631.0, h: 2633.1, l: 2630.8, c: 2632.8 },
    { t: 5, o: 2632.8, h: 2634.5, l: 2632.4, c: 2634.0 },
    { t: 6, o: 2634.0, h: 2634.3, l: 2633.0, c: 2633.3 },
    { t: 7, o: 2633.3, h: 2636.2, l: 2633.2, c: 2635.9 },
    { t: 8, o: 2635.9, h: 2638.1, l: 2635.5, c: 2637.8 },
    { t: 9, o: 2637.8, h: 2639.6, l: 2637.6, c: 2639.5 }
  ];
  const realTrade = {
    tradeNo: 2, symbol: 'XAUUSD', side: 'BUY', digits: 2, waveTimeframe: 'M5',
    entryPrice: 2632, exitPrice: 2639.5, sl: 2629, tp: 2639.5,
    netProfit: 14.86, rMultiple: 2.48, maePips: 29.0, moveUnit: 'pip', wave: realWave
  };
  const outCandles = buildAnimatedCandles(realTrade);
  assert.equal(outCandles.length, 9, 'Phải giữ nguyên 9 cây nến thật từ MT5');
  assert.equal(findTradeEventIndex(outCandles, realTrade), 2, 'Phải tự tìm đúng nến quét MAE ở index 2');

  // 4. Bot Mascot không spoil con số -29.0 pip khi nến mới ở đầu nhịp giảm (progress sớm)
  const earlyBot = resolveBotMood(realTrade, 0.16, { dramaRatio: 0.48 });
  assert.ok(!earlyBot.line.includes('29.0'), `Không được spoil -29.0 pip sớm: "${earlyBot.line}"`);
  const atDramaBot = resolveBotMood(realTrade, 0.48, { dramaRatio: 0.48 });
  assert.equal(atDramaBot.mood, 'sweat');
  assert.ok(atDramaBot.line.includes('29.0'), `Tại đúng mốc quét phải báo 29.0 pip: "${atDramaBot.line}"`);

  // 5. Phụ đề karaoke không cắt đôi từ ghép "ổn định,"
  const sampleWords = [
    { word: 'Muốn', start: 0.0, end: 0.25 },
    { word: 'biết', start: 0.25, end: 0.5 },
    { word: 'Bot', start: 0.5, end: 0.75 },
    { word: 'MT5', start: 0.75, end: 1.05 },
    { word: 'có', start: 1.05, end: 1.25 },
    { word: 'thật', start: 1.25, end: 1.5 },
    { word: 'sự', start: 1.5, end: 1.75 },
    { word: 'ổn', start: 1.75, end: 2.0 },
    { word: 'định,', start: 2.0, end: 2.3 },
    { word: 'phải', start: 2.35, end: 2.6 },
    { word: 'đo', start: 2.6, end: 2.85 },
    { word: 'trọn', start: 2.85, end: 3.1 },
    { word: '100', start: 3.1, end: 3.4 },
    { word: 'lệnh', start: 3.4, end: 3.65 },
    { word: 'đóng', start: 3.65, end: 3.9 },
    { word: 'thật...', start: 3.9, end: 4.2 }
  ];
  const chunks = buildKaraokeChunks(sampleWords, 0.15, { start: 0, end: 6 }, 8);
  const line1 = chunks[0].map(w => w.text).join(' ');
  const line2 = chunks[1].map(w => w.text).join(' ');
  assert.ok(line1.includes('ổn định,'), `Không được cắt đôi từ ghép "ổn định," ở dòng 1: "${line1}"`);
  assert.ok(!line2.startsWith('định'), `Dòng 2 không được mở đầu bằng âm tiết rơi "định": "${line2}"`);
});

test('Nâng cấp v7 Voice Fluency: chuẩn hóa song ngữ tự nhiên, số thập phân Việt & Fluency Guard bắt ngắt giữa MT5', () => {
  const py = getPythonBinary();
  const pyCode = `
import importlib.util, json, numpy as np
spec = importlib.util.spec_from_file_location("vt", ${JSON.stringify(path.join(STUDIO_ROOT, 'src', 'pipeline', 'vieneu-tts.py'))})
vt = importlib.util.module_from_spec(spec); spec.loader.exec_module(vt)

samples = {
  "s0": vt.normalize_vi_spoken("CEO Nvidia Jensen Huang tăng 30%, kéo Bitcoin và ETH giật sóng."),
  "s1": vt.normalize_vi_spoken("Tài khoản $1,000 chạy Bot MT5 vừa đóng 3 lệnh!"),
  "s2": vt.normalize_vi_spoken("USDJPY ở 159,85 rồi âm 4,55$ và còn 905,44$ từ 1.810,68."),
  "s3": vt.normalize_vi_spoken("Bot mua BTCUSD tại 63.873 trên khung S5.")
}

sr = 48000
spoken_mt5 = vt.normalize_vi_spoken("Tài khoản 1.000$ chạy Bot MT5 vừa đóng ngay 3 lệnh mở màn trong hành trình 100 lệnh!")
# Tạo sóng mượt liên tục 4.2s vs sóng cố tình chèn khoảng lặng 0.30s ngay giữa 'mờ tê' và 'năm' (~34% độ dài)
t = np.arange(int(4.2 * sr), dtype=np.float32) / sr
smooth_wav = (0.18 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
broken_wav = smooth_wav.copy()
broken_wav[int(1.30 * sr):int(1.62 * sr)] = 0.0

ev_smooth = vt.score_tts_fluency(vt.trim_and_fade_speech(smooth_wav, sr), sr, spoken_mt5)
ev_broken = vt.score_tts_fluency(vt.trim_and_fade_speech(broken_wav, sr), sr, spoken_mt5)
print(json.dumps({"samples": samples, "smooth": ev_smooth, "broken": ev_broken}, ensure_ascii=False))
`;
  const res = spawnSync(py, ['-c', pyCode], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout.trim());

  assert.ok(out.samples.s0.includes('CEO Nvidia Jensen Huang'), `Giữ song ngữ gốc cho sea-g2p: ${out.samples.s0}`);
  assert.ok(out.samples.s0.includes('Bitcoin') && out.samples.s0.includes('e tê hát'), out.samples.s0);
  assert.ok(out.samples.s1.includes('một nghìn đô') && out.samples.s1.includes('bot mờ tê năm'), out.samples.s1);
  assert.ok(out.samples.s2.includes('phẩy tám lăm'), out.samples.s2);
  assert.ok(out.samples.s2.includes('bốn phẩy năm lăm đô'), out.samples.s2);
  assert.ok(out.samples.s2.includes('chín trăm lẻ năm phẩy bốn tư đô'), out.samples.s2);
  assert.ok(out.samples.s2.includes('một nghìn tám trăm mười phẩy sáu tám'), out.samples.s2);
  assert.ok(out.samples.s3.includes('bot mua Bitcoin') && out.samples.s3.includes('ét năm'), out.samples.s3);

  assert.equal(out.smooth.protectedBreaks, 0);
  assert.equal(out.smooth.unexpectedLongPauses, 0);
  assert.ok(out.smooth.penalty <= 12.0, `Sóng mượt phải đạt chuẩn: ${JSON.stringify(out.smooth)}`);
  assert.ok(out.broken.protectedBreaks >= 1, `Phải bắt được lỗi ngắt giữa 'mờ tê - năm': ${JSON.stringify(out.broken)}`);
  assert.ok(out.broken.penalty >= 100.0, `Phạt nặng lỗi ngắt cụm MT5: ${JSON.stringify(out.broken)}`);
});

test('Hỗ trợ tỷ lệ gốc 1:1 (1080x1080) và 4:5 (1080x1350): bố cục cân đối, không đè phụ đề & 0 cảnh báo QA', () => {
  const sampleEp = JSON.parse(
    fs.readFileSync(path.join(STUDIO_ROOT, 'projects', 'tap-01-bao-tin-nvidia-16x9', 'episode.json'), 'utf8')
  );
  for (const [ratio, expW, expH, expPlaneH, maxSafeY] of [
    ['1:1', 1080, 1080, 1280, 1140],
    ['4:5', 1080, 1350, 1600, 1455]
  ]) {
    const ep = { ...sampleEp, ratio };
    const manifest = compileEpisodeToManifest(ep, { voiceDurationSec: 70.75 });
    assert.equal(manifest.width, expW);
    assert.equal(manifest.height, expH);
    const plane = getDesignPlane(manifest.width, manifest.height);
    assert.equal(plane.ratioKind, ratio);
    assert.equal(plane.height, expPlaneH);
    assert.equal(plane.isCompactVertical, true);
    assert.equal(plane.isPortrait, false);

    // Xác minh mọi layer thẻ chính trong chart-focus và equity-scoreboard nằm gọn phía trên safe-zone phụ đề
    for (const sh of manifest.shots) {
      for (const l of sh.layers) {
        if (typeof l.y === 'number' && typeof l.h === 'number') {
          assert.ok(l.y + l.h <= maxSafeY, `${ratio} ${sh.id} layer ${l.type} tràn đáy: ${l.y + l.h} > ${maxSafeY}`);
        }
      }
    }
  }
});

test('Nâng cấp v8 Retention Hook + Midnight Capital đồng nhất: không nhảy màu giữa các cảnh, Sonic Hook boom & accountTimeline bỏ qua teaser', () => {
  const ep = JSON.parse(
    fs.readFileSync(path.join(STUDIO_ROOT, 'projects', 'tap-01-bao-tin-nvidia-4x5', 'episode.json'), 'utf8')
  );
  const manifest = compileEpisodeToManifest(ep, { voiceDurationSec: 60.6 });
  const shot0 = manifest.shots[0];
  assert.equal(manifest.theme, 'midnight-capital');
  assert.equal(shot0.isColdOpen, true);
  assert.equal(shot0.theme, undefined, 'Theme midnight-capital phải đồng nhất toàn bộ 5 cảnh, không override sang dark-fintech');
  assert.ok(shot0.midnightMeta?.headlineParts?.length === 2, 'Phải truyền đủ metadata tiêu đề Split-Serif cho Midnight Capital');
  assert.ok(shot0.layers.some(l => l.type === 'live_candlestick' && l.from === 0), 'Cold Open phải chạy nến ngay từ Frame 0');
  assert.ok(manifest.sfx.some(s => s.kind === 'boom' && s.time <= 0.05), 'Phải có Sonic Hook boom ngay giây 0.02s');
  assert.ok(!manifest.sfx.some(s => s.kind === 'marker' || s.kind === 'page_turn'), 'Theme Midnight Capital không dùng tiếng sột soạt bút bảng trắng');
  // accountTimeline chỉ tính 3 lệnh thật (bỏ qua cảnh teaser Cold Open)
  assert.equal(manifest.accountTimeline.events.length, 3, 'accountTimeline không được tính trùng lệnh teaser Cold Open');

  // Tương thích ngược: nếu tập dùng whiteboard-pro có coldOpen vẫn giữ override dark-fintech + alarm
  const wbEp = { ...ep, theme: 'whiteboard-pro' };
  const wbManifest = compileEpisodeToManifest(wbEp, { voiceDurationSec: 60.6 });
  assert.equal(wbManifest.shots[0].theme, 'dark-fintech');
  assert.ok(wbManifest.sfx.some(s => s.kind === 'alarm'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx-v8-'));
  try {
    const wavPath = path.join(tmpDir, 'boom-alarm.wav');
    synthesizeProceduralSfxWav([{ time: 0.02, kind: 'boom', gain: 0.42 }, { time: 0.7, kind: 'alarm', gain: 0.34 }], 1.3, wavPath);
    assert.ok(fs.existsSync(wavPath) && fs.statSync(wavPath).size > 44);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Nâng cấp v9 Multi-Trade Midnight Capital: Rapid Recap, Entry Ladder 13 chân, Equity >=15 mốc, GOLDmicro -> Vàng & STOP_OUT mapping', async () => {
  const py = getPythonBinary();
  const pyRes = spawnSync(
    py,
    [
      '-c',
      `import importlib.util; ` +
      `spec = importlib.util.spec_from_file_location("vt", ${JSON.stringify(path.join(STUDIO_ROOT, 'src', 'pipeline', 'vieneu-tts.py'))}); ` +
      'vt = importlib.util.module_from_spec(spec); spec.loader.exec_module(vt); ' +
      'print(vt.normalize_vi_spoken("GOLDmicro và SGold bật ngược khi DXY giảm chờ tin NFP, âm 1,00R"))'
    ],
    { encoding: 'utf8' }
  );
  assert.equal(pyRes.status, 0, pyRes.stderr);
  const spoken = pyRes.stdout.trim();
  assert.ok(spoken.includes('Vàng') && !spoken.includes('GOLDmicro'), `Phải phiên âm GOLDmicro thành Vàng: ${spoken}`);
  assert.ok(spoken.includes('đê ích y') && spoken.includes('en ép pê'), `Phải phiên âm DXY & NFP: ${spoken}`);
  assert.ok(spoken.includes('một rờ') && !spoken.includes('e rờ'), `Phải phát âm rờ: ${spoken}`);

  const { buildPublishDescription, resolvePublishHashtags } = await import('../src/pipeline/telegram-sender.mjs');
  const tags = resolvePublishHashtags({ mt5Context: { trades: [{ symbol: 'GOLDmicro' }] } });
  assert.ok(tags.includes('#XAUUSD') && tags.includes('#trending') && tags.length <= 5, `Hashtags GOLDmicro sai: ${tags}`);
  const desc = buildPublishDescription({
    mt5Context: {
      trades: [{ tradeNo: 15, symbol: 'GOLDmicro', side: 'SELL', waveTimeframe: 'H2', netProfit: -49.28, rMultiple: -1.0, exitReason: 'STOP_OUT' }],
      ledgerStats: { closedCount: 15, targetTrades: 100, netProfit: -157.03, totalR: -5.37, currentBalance: 842.99, maxDrawdownPct: 15.7 }
    }
  });
  assert.ok(!desc.includes('STOP_OUT') && desc.includes('Chạm trần cắt lỗ tiểu tài khoản'), `Không được lọt mã STOP_OUT: ${desc}`);
});
