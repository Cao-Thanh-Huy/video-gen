import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SERIES_100_TEMPLATES, loadAndValidateProject } from '../src/core/schema.mjs';
import { prepareSketchAsset } from '../src/engine/sketch-tracer.mjs';
import { buildCaptionsFromWords } from '../src/engine/captions.mjs';
import { compileEpisodeToManifest, createEpisodeTemplate } from '../src/pipeline/episode-compiler.mjs';
import { renderEquityCurvePng, renderTradeWavePng } from '../src/pipeline/chart-sketch.mjs';
import {
  markEpisodeTradesFeatured,
  prepareMt5Episode,
  recommendNextEpisode,
  syncMt5Ledger
} from '../src/pipeline/series-100.mjs';

function buildMockFixture() {
  const tBase = 1794500000;
  return {
    account: { login: 778899, server: 'Live-01', currency: 'USD', balance: 1020.42, equity: 1025.0 },
    symbolInfo: {
      XAUUSD: { digits: 2, point: 0.01, trade_tick_size: 0.01, trade_tick_value: 1.0 },
      BTCUSD: { digits: 2, point: 0.01, trade_tick_size: 0.01, trade_tick_value: 0.01 }
    },
    openPositionIds: [5004],
    deals: [
      { ticket: 1, order: 11, position_id: 5001, symbol: 'XAUUSD', type: 0, entry: 0, reason: 3, magic: 520, volume: 0.02, price: 2615.0, profit: 0, commission: -0.14, swap: 0, fee: 0, time: tBase, time_msc: tBase * 1000 },
      { ticket: 2, order: 12, position_id: 5001, symbol: 'XAUUSD', type: 1, entry: 1, reason: 4, magic: 520, volume: 0.02, price: 2610.0, profit: -10.0, commission: -0.14, swap: 0, fee: 0, time: tBase + 1800, time_msc: (tBase + 1800) * 1000 },
      { ticket: 3, order: 13, position_id: 5002, symbol: 'BTCUSD', type: 0, entry: 0, reason: 3, magic: 520, volume: 0.05, price: 81000.0, profit: 0, commission: -0.40, swap: 0, fee: 0, time: tBase + 3600, time_msc: (tBase + 3600) * 1000 },
      { ticket: 4, order: 14, position_id: 5002, symbol: 'BTCUSD', type: 1, entry: 1, reason: 5, magic: 520, volume: 0.05, price: 81600.0, profit: 30.0, commission: -0.40, swap: 0, fee: 0, time: tBase + 7200, time_msc: (tBase + 7200) * 1000 },
      { ticket: 5, order: 15, position_id: 5003, symbol: 'XAUUSD', type: 1, entry: 0, reason: 3, magic: 520, volume: 0.01, price: 2620.0, profit: 0, commission: -0.07, swap: 0, fee: 0, time: tBase + 8000, time_msc: (tBase + 8000) * 1000 },
      { ticket: 6, order: 16, position_id: 5003, symbol: 'XAUUSD', type: 0, entry: 1, reason: 5, magic: 520, volume: 0.01, price: 2618.3, profit: 1.70, commission: -0.07, swap: 0, fee: 0, time: tBase + 9800, time_msc: (tBase + 9800) * 1000 },
      // Lệnh đang chạy trên thị trường -> KHÔNG được phép nhập
      { ticket: 7, order: 17, position_id: 5004, symbol: 'XAUUSD', type: 0, entry: 0, reason: 3, magic: 520, volume: 0.02, price: 2624.0, profit: 0, commission: -0.14, swap: 0, fee: 0, time: tBase + 10500, time_msc: (tBase + 10500) * 1000 }
    ],
    orders: [
      { ticket: 11, position_id: 5001, symbol: 'XAUUSD', sl: 2610.0, tp: 2630.0, time_setup_msc: tBase * 1000 },
      { ticket: 13, position_id: 5002, symbol: 'BTCUSD', sl: 80800.0, tp: 81600.0, time_setup_msc: (tBase + 3600) * 1000 },
      { ticket: 15, position_id: 5003, symbol: 'XAUUSD', sl: 2621.0, tp: 2618.3, time_setup_msc: (tBase + 8000) * 1000 }
    ],
    ratesBySymbol: {
      XAUUSD: [
        { time: tBase, open: 2615.0, high: 2616.5, low: 2614.2, close: 2615.8 },
        { time: tBase + 600, open: 2615.8, high: 2616.0, low: 2612.4, close: 2612.8 },
        { time: tBase + 1800, open: 2612.8, high: 2613.0, low: 2609.8, close: 2610.0 },
        { time: tBase + 8000, open: 2620.0, high: 2620.6, low: 2619.1, close: 2619.2 },
        { time: tBase + 9800, open: 2619.2, high: 2619.4, low: 2618.2, close: 2618.3 }
      ],
      BTCUSD: [
        { time: tBase + 3600, open: 81000, high: 81060, low: 80910, close: 80940 },
        { time: tBase + 5400, open: 80940, high: 81420, low: 80920, close: 81380 },
        { time: tBase + 7200, open: 81380, high: 81630, low: 81350, close: 81600 }
      ]
    }
  };
}

test('MT5 Sync: chỉ lấy lệnh đã đóng, tính MAE/MFE/R và lưu con trỏ chống trùng lặp', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt5-sync-test-'));
  try {
    const fixturePath = path.join(tmpDir, 'fixture.json');
    const ledgerPath = path.join(tmpDir, 'ledger-100.json');
    const fixture = buildMockFixture();
    fs.writeFileSync(fixturePath, JSON.stringify(fixture, null, 2), 'utf8');

    const res1 = syncMt5Ledger({
      ledgerPath,
      since: '2026-11-01',
      mockFixture: fixturePath
    });
    assert.equal(res1.newlyImportedCount, 3);
    assert.deepEqual(res1.newlyImportedTrades, [1, 2, 3]);
    assert.equal(res1.stats.closedCount, 3);
    assert.equal(res1.stats.remainingTo100, 97);

    const ledger1 = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    assert.equal(ledger1.trades.some(t => t.positionId === 5004), false, 'Không được nhập lệnh đang chạy');
    assert.equal(ledger1.trades[0].exitReason, 'SL');
    assert.equal(ledger1.trades[0].netProfit, -10.28);
    assert.equal(ledger1.trades[1].exitReason, 'TP');
    assert.ok(ledger1.trades[1].mfePips >= 600);
    assert.ok(ledger1.trades[0].wave.length >= 2);

    // Chạy lại với cùng fixture -> 0 lệnh trùng
    const res2 = syncMt5Ledger({ ledgerPath, mockFixture: fixturePath });
    assert.equal(res2.newlyImportedCount, 0);

    // Đóng lệnh #5004 -> chỉ nhập thêm đúng lệnh số 4
    fixture.openPositionIds = [];
    const tClose4 = 1794511200;
    fixture.deals.push({
      ticket: 8, order: 18, position_id: 5004, symbol: 'XAUUSD', type: 1, entry: 1, reason: 5,
      magic: 520, volume: 0.02, price: 2629.0, profit: 10.0, commission: -0.14, swap: 0, fee: 0,
      time: tClose4, time_msc: tClose4 * 1000
    });
    fixture.orders.push({ ticket: 18, position_id: 5004, symbol: 'XAUUSD', sl: 2620.0, tp: 2629.0, time_setup_msc: tClose4 * 1000 });
    fs.writeFileSync(fixturePath, JSON.stringify(fixture, null, 2), 'utf8');

    const res3 = syncMt5Ledger({ ledgerPath, mockFixture: fixturePath });
    assert.equal(res3.newlyImportedCount, 1);
    assert.deepEqual(res3.newlyImportedTrades, [4]);
    assert.equal(res3.stats.closedCount, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Chart Sketch: render nến Nhật MT5 & đường cong vốn (1026x768) tương thích sketch-tracer (>=200 waypoints)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chart-sketch-test-'));
  try {
    const ledgerPath = path.join(tmpDir, 'ledger-100.json');
    syncMt5Ledger({ ledgerPath, demo: true });
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));

    const wavePng = path.join(tmpDir, 'trade-wave-001.png');
    const equityPng = path.join(tmpDir, 'equity-100.png');
    renderTradeWavePng(ledger.trades[0], wavePng);
    renderEquityCurvePng(ledger, equityPng);

    assert.ok(fs.existsSync(wavePng) && fs.statSync(wavePng).size > 5000);
    assert.ok(fs.existsSync(equityPng) && fs.statSync(equityPng).size > 5000);

    const waveSketch = await prepareSketchAsset(wavePng, 684, 512, path.join(tmpDir, 'cache'));
    const eqSketch = await prepareSketchAsset(equityPng, 684, 512, path.join(tmpDir, 'cache'));
    assert.ok(waveSketch.meta.waypoints.length >= 200, `Wave waypoints ít: ${waveSketch.meta.waypoints.length}`);
    assert.ok(eqSketch.meta.waypoints.length >= 200, `Equity waypoints ít: ${eqSketch.meta.waypoints.length}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4 Template chuỗi 100 lệnh mặc định Feed 4:5 (1080x1350), đối xứng 4 cạnh, không Zoom-Out và có thẻ Follow CTA', () => {
  const screenScale = 1080 / 1280;
  for (const tpl of SERIES_100_TEMPLATES) {
    const ep = createEpisodeTemplate(`test-${tpl}`, { template: tpl });
    assert.equal(ep.ratio, '4:5');
    assert.equal(ep.theme, 'midnight-capital');
    assert.equal(ep.zoomOutAtEnd, false);
    const manifest = compileEpisodeToManifest(ep);
    assert.equal(manifest.theme, 'midnight-capital');
    assert.equal(manifest.width, 1080);
    assert.equal(manifest.height, 1350);

    for (const shot of manifest.shots) {
      assert.equal(shot.connectorFromPrev, false, `${tpl} không bật connectorFromPrev khi tắt zoomOutAtEnd`);
      for (const camKey of shot.camera?.keys || []) {
        assert.equal(camKey.x, 0, `${tpl} camera x phải đối xứng 0`);
      }
      for (const layer of shot.layers) {
        if (layer.type === 'text' && layer.align === 'center') {
          const leftPx = (layer.x - (layer.w || 0) / 2) * screenScale;
          const rightPx = (layer.x + (layer.w || 0) / 2) * screenScale;
          assert.ok(leftPx >= 32 && rightPx <= 1048, `${tpl} centered text [${leftPx.toFixed(1)}..${rightPx.toFixed(1)}] ngoài safe zone 1080`);
        } else {
          if (typeof layer.x === 'number') {
            assert.ok(layer.x * screenScale >= 36, `${tpl} layer ${layer.type} xPx=${(layer.x * screenScale).toFixed(1)} chạm mép trái`);
          }
          if (typeof layer.x === 'number' && typeof layer.w === 'number') {
            assert.ok((layer.x + layer.w) * screenScale <= 1044, `${tpl} layer ${layer.type} vượt phải: ${((layer.x + layer.w) * screenScale).toFixed(1)}`);
          }
        }
        if (typeof layer.y === 'number') {
          const topPx = layer.y * screenScale;
          const bottomPx = (layer.y + (layer.h || 0)) * screenScale;
          assert.ok(topPx >= 56 && bottomPx <= 1255, `${tpl} layer ${layer.type} yPx=[${topPx.toFixed(1)}..${bottomPx.toFixed(1)}] ngoài safe zone 1350`);
        }
      }
    }

    const lastShot = manifest.shots.at(-1);
    const lastCam = lastShot.camera.keys;
    assert.equal(lastCam.some(k => k.zoom < 0.7), false, `${tpl} không được Zoom-Out`);
    assert.ok(lastShot.layers.some(l => l.type === 'cta_card'), `${tpl} thiếu cta_card cuối video`);
  }
});

test('Captions 9:16 không để rơi từ mồ côi mang dấu câu ở cuối câu', () => {
  const words = [
    { word: 'Mỗi', start: 0.0, end: 0.2 },
    { word: 'ngày', start: 0.21, end: 0.4 },
    { word: 'hệ', start: 0.41, end: 0.58 },
    { word: 'thống', start: 0.59, end: 0.78 },
    { word: 'vào', start: 0.79, end: 0.96 },
    { word: 'lệnh', start: 0.97, end: 1.15 },
    { word: 'xen.', start: 1.16, end: 1.38 }
  ];
  const cues = buildCaptionsFromWords(words, { lead: 0.15, isPortrait: true });
  assert.ok(cues.every(c => c.text.trim().split(/\s+/).length >= 2), `Phát hiện cue mồ côi: ${JSON.stringify(cues)}`);
});

test('prepareMt5Episode + markEpisodeTradesFeatured + recommendNextEpisode hoạt động đồng bộ', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prep-100-test-'));
  try {
    const ledgerPath = path.join(tmpDir, 'ledger-100.json');
    const projectsDir = path.join(tmpDir, 'projects');
    syncMt5Ledger({ ledgerPath, demo: true });

    const prep = prepareMt5Episode({
      slug: 'tap-01-lenh-1-2',
      ledgerPath,
      template: 'trade-batch',
      count: 2,
      projectsDir
    });
    assert.deepEqual(prep.tradeNumbers, [1, 2]);
    assert.ok(fs.existsSync(prep.episodeFile));
    assert.ok(fs.existsSync(prep.projectFile));
    assert.ok(fs.existsSync(prep.contextFile));
    assert.ok(fs.existsSync(path.join(prep.baseDir, 'images', 'trade-wave-001.png')));
    assert.ok(fs.existsSync(path.join(prep.baseDir, 'images', 'trade-wave-002.png')));
    assert.ok(fs.existsSync(prep.equityFile));

    const ctxObj = JSON.parse(fs.readFileSync(prep.contextFile, 'utf8'));
    assert.ok(Array.isArray(ctxObj.trades[0].wave) && ctxObj.trades[0].wave.length >= 2, 'mt5-context.json phải giữ lại mảng wave OHLC thật từ MT5');
    assert.ok(ctxObj.trades[0].inTradeCandleCount > 0, 'mt5-context.json phải có inTradeCandleCount');
    assert.equal(ctxObj.trades[0].waveTimeframe, 'M5', 'Lệnh giữ 40 phút phải chọn khung M5 (<= 20 nến)');

    const loaded = loadAndValidateProject(prep.projectFile, { requireAudio: false });
    assert.equal(loaded.width, 1080);
    assert.equal(loaded.height, 1350);

    const marked = markEpisodeTradesFeatured(prep.baseDir, { ledgerPath });
    assert.equal(marked.markedCount, 2);

    const ledgerAfter = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    assert.equal(ledgerAfter.trades[0].featuredIn, 'tap-01-lenh-1-2');
    assert.equal(ledgerAfter.trades[1].featuredIn, 'tap-01-lenh-1-2');
    assert.equal(ledgerAfter.trades[2].featuredIn, null);

    // Còn 1 lệnh chưa lên sóng vào ngày thường -> gợi ý xen kẽ hot-news hoặc trade-batch nếu quá 30h
    const weekday = new Date('2026-11-11T10:00:00Z');
    const rec = recommendNextEpisode(ledgerAfter, weekday);
    assert.ok(['hot-news', 'trade-batch'].includes(rec.recommendedTemplate));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
