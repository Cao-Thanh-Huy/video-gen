import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ASSETS_DIR, normalizeWinPath, isSubPath, resolveFontFile } from '../src/core/config.mjs';
import { buildCaptionsFromWords, exportSrt } from '../src/engine/captions.mjs';
import {
  synthesizeProceduralSfxWav,
  synthesizeWarmBgmWav,
  synthesizeAcousticGentleBgmWav,
  synthesizeLofiBeatBgmWav
} from '../src/engine/audio-sfx.mjs';
import { prepareSketchAsset } from '../src/engine/sketch-tracer.mjs';
import { TRADING_SVG_TEMPLATES, renderTradingIllustrations } from '../src/engine/trading-illustrations.mjs';
import { createProjectPainter } from '../src/engine/canvas-renderer.mjs';
import {
  BGM_PRESET_MAP,
  getDesignPlane,
  loadAndValidateProject,
  ProjectManifestSchema
} from '../src/core/schema.mjs';
import { TRADING_SFX_MAP } from '../src/engine/ffmpeg-encoder.mjs';
import {
  compileEpisodeToManifest,
  createEpisodeTemplate,
  extractEpisodeScript
} from '../src/pipeline/episode-compiler.mjs';

test('Chuẩn hóa đường dẫn Windows không phân biệt hoa thường ổ đĩa', () => {
  if (process.platform === 'win32') {
    const a = normalizeWinPath('c:\\Users\\cthuy\\Documents');
    const b = normalizeWinPath('C:\\Users\\cthuy\\Documents');
    assert.equal(a, b);
    assert.equal(isSubPath('c:\\Users\\cthuy', 'C:\\Users\\cthuy\\Documents\\stickman-custom'), true);
    assert.equal(isSubPath('C:\\Users\\cthuy\\Documents', 'C:\\Windows\\System32'), false);
  }
});

test('Đầy đủ bộ Font Tiếng Việt & kho tài nguyên chuẩn kênh MT5 (H3, 8 BGM, 8 SFX, 6 Tranh I1)', () => {
  for (const role of ['sansBold', 'sans', 'hand', 'display', 'rounded']) {
    const f = resolveFontFile(role);
    assert.ok(fs.existsSync(f.path), `Thiếu font cho ${role}`);
  }

  assert.ok(fs.existsSync(path.join(ASSETS_DIR, 'hands', 'hand-illustrated.png')), 'Thiếu bàn tay H3');
  const handManifest = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'hands', 'hands-manifest.json'), 'utf8'));
  assert.equal(handManifest.hands.length, 1);
  assert.equal(handManifest.hands[0].style, 'illustrated');

  assert.equal(Object.keys(BGM_PRESET_MAP).length, 8);
  for (const ref of Object.values(BGM_PRESET_MAP)) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, ref.slice(8))), `Thiếu BGM ${ref}`);
  }

  assert.equal(Object.keys(TRADING_SFX_MAP).length, 8);
  for (const rel of Object.values(TRADING_SFX_MAP)) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, rel)), `Thiếu SFX ${rel}`);
  }

  const illCatalog = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'illustrations', 'trading', 'catalog.json'), 'utf8'));
  assert.equal(illCatalog.items.length, 6);
  for (const item of illCatalog.items) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, 'illustrations', 'trading', item.file)), `Thiếu tranh ${item.file}`);
  }
});

test('Chia câu Phụ đề Tiếng Việt ngắt đúng dấu câu & nhận diện *từ khóa*', () => {
  const words = [
    { word: 'Tại', start: 0.0, end: 0.2 },
    { word: 'sao', start: 0.2, end: 0.4 },
    { word: '*não*', start: 0.4, end: 0.7 },
    { word: 'bộ,', start: 0.7, end: 1.0 },
    { word: 'lại', start: 1.1, end: 1.3 },
    { word: 'thích', start: 1.3, end: 1.6 },
    { word: 'trì', start: 1.6, end: 1.8 },
    { word: 'hoãn?', start: 1.8, end: 2.2 }
  ];
  const cues = buildCaptionsFromWords(words, { lead: 0.1, isPortrait: false });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'Tại sao não bộ,');
  assert.equal(cues[0].words[2].emphasis, true);
  assert.equal(cues[1].text, 'lại thích trì hoãn?');

  const srt = exportSrt(cues);
  assert.ok(srt.includes('Tại sao não bộ,'));
});

test('Tổng hợp âm thanh Foley Procedural tạo file WAV hợp lệ', () => {
  const tmpFile = path.join(os.tmpdir(), `test-sfx-${Date.now()}.wav`);
  try {
    synthesizeProceduralSfxWav(
      [
        { time: 0.1, kind: 'pop', gain: 0.2 },
        { time: 0.3, kind: 'whoosh', gain: 0.2 },
        { time: 0.6, kind: 'scribble', gain: 0.15 }
      ],
      1.2,
      tmpFile
    );
    const buf = fs.readFileSync(tmpFile);
    assert.equal(buf.subarray(0, 4).toString(), 'RIFF');
    assert.ok(buf.length > 48000);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
});

test('Bộ vẽ bảng trắng Web5Ngay: sinh tranh I1, tách nét mực & render với bàn tay H3', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-test-'));
  try {
    assert.equal(TRADING_SVG_TEMPLATES.length, 4);
    const rendered = await renderTradingIllustrations(tmpDir);
    assert.equal(rendered.length, 4);
    assert.ok(fs.existsSync(rendered[0]));

    const asset = await prepareSketchAsset(rendered[0], 460, 345, path.join(tmpDir, 'cache'));
    assert.ok(fs.existsSync(asset.inkPath));
    assert.ok(fs.existsSync(asset.colorPath));
    assert.ok(asset.meta.waypoints.length >= 200, `Quá ít waypoints: ${asset.meta.waypoints.length}`);

    const painter = await createProjectPainter({
      mode: 'whiteboard',
      width: 1280,
      height: 720,
      fps: 30,
      baseDir: tmpDir,
      plane: getDesignPlane(1280, 720),
      handConfig: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
      theme: {
        background: '#FAF8F3',
        ink: '#1E1C1A',
        accent: '#D9381E',
        grid: false,
        paperTexture: false,
        retroTv: 0
      },
      captionConfig: { mode: 'none', font: 'sansBold', size: 42 },
      captions: [],
      shots: [
        {
          id: 'z1',
          start: 0,
          end: 4,
          boardZone: { x: 0, y: 0, zoom: 1 },
          layers: [
            { type: 'text', text: 'BOT MT5 CẮT LỖ', x: 80, y: 60, size: 52, handWrite: true, writeDuration: 0.8 },
            { type: 'sketch_image', path: path.basename(rendered[0]), x: 100, y: 150, w: 460, h: 345, from: 0.5, drawDuration: 2.0, colorReveal: 'brush' }
          ]
        },
        {
          id: 'z2',
          start: 4,
          end: 8,
          boardZone: { x: 1580, y: 0, zoom: 1 },
          connectorFromPrev: true,
          layers: [
            { type: 'sketch_image', path: path.basename(rendered[1]), x: 640, y: 150, w: 460, h: 345, drawDuration: 2.0, colorReveal: 'brush' }
          ]
        }
      ]
    });

    const frameMid = painter(1.4).toBuffer('image/png');
    const frameBrush = painter(2.3).toBuffer('image/png');
    const framePan = painter(4.3).toBuffer('image/png');
    assert.ok(frameMid.length > 5000);
    assert.ok(frameBrush.length > 5000);
    assert.ok(framePan.length > 5000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Episode Compiler: biên dịch mẫu daily (4 vùng) & weekly (6 vùng), khớp SFX & Zoom-Out', () => {
  const dailyEp = createEpisodeTemplate('2026-11-13-ngay', { template: 'daily' });
  const weeklyEp = createEpisodeTemplate('2026-11-14-tuan', { template: 'weekly' });
  assert.equal(dailyEp.zones.length, 4);
  assert.equal(weeklyEp.zones.length, 6);

  const script = extractEpisodeScript(dailyEp);
  assert.ok(script.includes('*cắt lỗ*') && script.includes('*chốt lời*'));

  const wordsData = {
    sentences: [
      { start: 0.0, end: 4.5 },
      { start: 4.8, end: 10.2 },
      { start: 10.6, end: 16.0 },
      { start: 16.4, end: 21.5 }
    ],
    words: [
      { word: 'Hôm', start: 0.1, end: 0.3 },
      { word: 'nay', start: 0.3, end: 0.6 },
      { word: '*cắt', start: 6.2, end: 6.5 },
      { word: 'lỗ*', start: 6.5, end: 6.9 },
      { word: '*chốt', start: 12.1, end: 12.4 },
      { word: 'lời*', start: 12.4, end: 12.9 },
      { word: 'tốt.', start: 21.0, end: 21.4 }
    ]
  };

  const manifest = compileEpisodeToManifest(dailyEp, { wordsData, voiceDurationSec: 21.5 });
  assert.equal(manifest.shots.length, 4);
  assert.equal(manifest.bgm.path, BGM_PRESET_MAP.B1);
  assert.equal(manifest.handConfig.style, 'illustrated');
  assert.equal(manifest.captionConfig.mode, 'none');

  // Lưới chữ S 2x2: [0,0] -> [1580,0] -> [1580,980] -> [0,980]
  assert.deepEqual(manifest.shots.map(s => [s.boardZone.x, s.boardZone.y]), [
    [0, 0],
    [1580, 0],
    [1580, 980],
    [0, 980]
  ]);

  // Có camera zoom-out < 1 ở shot cuối & khớp SFX Trading theo matchPhrase
  const lastCam = manifest.shots.at(-1).camera.keys;
  assert.ok(lastCam.some(k => k.zoom < 0.6), 'Thiếu keyframe Zoom-Out cuối video');
  assert.ok(manifest.sfx.some(s => s.kind === 'sl-shield' && Math.abs(s.time - 6.3) < 0.3));
  assert.ok(manifest.sfx.some(s => s.kind === 'tp-chime' && Math.abs(s.time - 12.2) < 0.3));

  // Kiểm chứng loadAndValidateProject không cần file WAV khi requireAudio: false
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-test-'));
  try {
    const pJson = path.join(tmpDir, 'project.json');
    fs.writeFileSync(pJson, JSON.stringify(manifest, null, 2), 'utf8');
    const loaded = loadAndValidateProject(pJson, { requireAudio: false });
    assert.equal(loaded.shots.length, 4);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function readWavPeak(wavPath) {
  const buf = fs.readFileSync(wavPath);
  assert.equal(buf.subarray(0, 4).toString(), 'RIFF');
  let peak = 0;
  for (let i = 44; i + 1 < buf.length; i += 2) {
    const v = Math.abs(buf.readInt16LE(i) / 32768);
    if (v > peak) peak = v;
  }
  return peak;
}

test('Tổng hợp 3 màu nhạc nền BGM (Warm Piano, Acoustic Gentle, Lo-fi Beat) đạt chuẩn âm lượng', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgm-test-'));
  try {
    const warmPath = path.join(tmpDir, 'warm.wav');
    const acousticPath = path.join(tmpDir, 'acoustic.wav');
    const lofiPath = path.join(tmpDir, 'lofi.wav');

    synthesizeWarmBgmWav(2.6, warmPath);
    synthesizeAcousticGentleBgmWav(2.6, acousticPath);
    synthesizeLofiBeatBgmWav(2.6, lofiPath);

    for (const p of [warmPath, acousticPath, lofiPath]) {
      const st = fs.statSync(p);
      assert.ok(st.size > 48000 * 2);
      const peak = readWavPeak(p);
      assert.ok(peak >= 0.75, `Âm lượng đỉnh quá nhỏ (${peak}) tại ${path.basename(p)}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Schema mặc định khóa chuẩn kênh MT5 & TRADING_SFX_MAP đủ 8 preset', () => {
  const keys = Object.keys(TRADING_SFX_MAP);
  assert.equal(keys.length, 8);
  const parsed = ProjectManifestSchema.parse({
    sfx: keys.map((kind, i) => ({ time: i * 0.5, kind, gain: 0.5 }))
  });
  assert.equal(parsed.mode, 'whiteboard');
  assert.equal(parsed.style, 'whiteboard');
  assert.equal(parsed.voice.provider, 'vieneu');
  assert.equal(parsed.voice.voiceId, 'Hải Đăng');
  assert.equal(parsed.handConfig.style, 'illustrated');
  assert.equal(parsed.handConfig.scale, 0.92);
  assert.equal(parsed.sfx.length, 8);
});
