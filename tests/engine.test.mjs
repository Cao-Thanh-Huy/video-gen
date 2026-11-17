import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ASSETS_DIR, normalizeWinPath, isSubPath, resolveFontFile } from '../src/core/config.mjs';
import { buildCaptionsFromWords, exportSrt, exportVtt } from '../src/engine/captions.mjs';
import { synthesizeProceduralSfxWav } from '../src/engine/audio-sfx.mjs';
import { prepareSketchAsset } from '../src/engine/sketch-tracer.mjs';
import { createProjectPainter } from '../src/engine/canvas-renderer.mjs';
import { renderProjectVideo } from '../src/engine/ffmpeg-encoder.mjs';
import {
  mergeResourceSettings,
  parseCliResourceFlags,
  resolveResourcePlan,
  withStudioLock
} from '../src/core/resources.mjs';
import { generateContactSheet } from '../src/core/qa.mjs';
import {
  BGM_PRESET_MAP,
  TRADING_SFX_MAP,
  TRADING_ILLUSTRATIONS,
  getDesignPlane,
  loadAndValidateProject,
  parseProjectManifest,
  WHITEBOARD_THEME
} from '../src/core/schema.mjs';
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
  for (const role of ['sansBold', 'sans', 'hand']) {
    const f = resolveFontFile(role);
    assert.ok(fs.existsSync(f.path), `Thiếu font cho ${role}`);
  }

  assert.ok(fs.existsSync(path.join(ASSETS_DIR, 'hands', 'hand-illustrated.png')), 'Thiếu bàn tay H3');

  assert.equal(Object.keys(BGM_PRESET_MAP).length, 8);
  for (const ref of Object.values(BGM_PRESET_MAP)) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, ref.slice(8))), `Thiếu BGM ${ref}`);
  }

  assert.equal(Object.keys(TRADING_SFX_MAP).length, 8);
  for (const rel of Object.values(TRADING_SFX_MAP)) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, rel)), `Thiếu SFX ${rel}`);
  }

  assert.equal(TRADING_ILLUSTRATIONS.length, 6);
  for (const file of TRADING_ILLUSTRATIONS) {
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, 'illustrations', 'trading', file)), `Thiếu tranh ${file}`);
  }
});

test('Chia câu Phụ đề Tiếng Việt ngắt đúng dấu câu & xuất SRT/VTT sạch dấu *', () => {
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
  assert.equal(cues[1].text, 'lại thích trì hoãn?');

  const srt = exportSrt(cues);
  const vtt = exportVtt(cues);
  assert.ok(srt.includes('Tại sao não bộ,'));
  assert.ok(vtt.startsWith('WEBVTT') && vtt.includes('lại thích trì hoãn?'));
});

test('Tổng hợp âm thanh Foley Procedural (marker & swoosh) tạo file WAV hợp lệ', () => {
  const tmpFile = path.join(os.tmpdir(), `test-sfx-${Date.now()}.wav`);
  try {
    synthesizeProceduralSfxWav(
      [
        { time: 0.08, kind: 'marker', gain: 0.14 },
        { time: 0.45, kind: 'swoosh', gain: 0.18 }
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

test('Bộ vẽ bảng trắng Web5Ngay: tách nét mực tranh I1, bàn tay H3 & Contact Sheet JPEG thuần Canvas', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-test-'));
  try {
    const sampleImg = path.join(ASSETS_DIR, 'illustrations', 'trading', 'sl-scissors-cut.png');
    const asset = await prepareSketchAsset(sampleImg, 460, 345, path.join(tmpDir, 'cache'));
    assert.ok(fs.existsSync(asset.inkPath));
    assert.ok(fs.existsSync(asset.colorPath));
    assert.ok(asset.meta.waypoints.length >= 200, `Quá ít waypoints: ${asset.meta.waypoints.length}`);

    const projectObj = {
      width: 1280,
      height: 720,
      fps: 30,
      baseDir: tmpDir,
      plane: getDesignPlane(1280, 720),
      handConfig: { style: 'illustrated', scale: 0.92, parkOffscreen: true },
      theme: { ...WHITEBOARD_THEME, paperTexture: false },
      captions: [],
      shots: [
        {
          id: 'z1',
          start: 0,
          end: 4,
          boardZone: { x: 0, y: 0, zoom: 1 },
          layers: [
            { type: 'text', text: 'BOT MT5 CẮT LỖ', x: 80, y: 60, size: 52, handWrite: true, writeDuration: 0.8 },
            { type: 'sketch_image', path: '@assets/illustrations/trading/sl-scissors-cut.png', x: 100, y: 150, w: 460, h: 345, from: 0.5, drawDuration: 2.0, colorReveal: 'brush' }
          ]
        },
        {
          id: 'z2',
          start: 4,
          end: 8,
          boardZone: { x: 1580, y: 0, zoom: 1 },
          connectorFromPrev: true,
          layers: [
            { type: 'sketch_image', path: '@assets/illustrations/trading/tp-breakout-chest.png', x: 640, y: 150, w: 460, h: 345, drawDuration: 2.0, colorReveal: 'brush' }
          ]
        }
      ],
      rangeEnd: 8
    };

    const painter = await createProjectPainter(projectObj);

    const frameMid = painter(1.4).toBuffer('image/png');
    const frameBrush = painter(2.3).toBuffer('image/png');
    const framePan = painter(4.3).toBuffer('image/png');
    assert.ok(frameMid.length > 5000);
    assert.ok(frameBrush.length > 5000);
    assert.ok(framePan.length > 5000);

    const sheetPath = path.join(tmpDir, 'contact-sheet.jpg');
    generateContactSheet(projectObj, painter, sheetPath);
    const jpg = fs.readFileSync(sheetPath);
    assert.equal(jpg[0], 0xff);
    assert.equal(jpg[1], 0xd8);
    assert.ok(jpg.length > 5000);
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

  assert.deepEqual(manifest.shots.map(s => [s.boardZone.x, s.boardZone.y]), [
    [0, 0],
    [1580, 0],
    [1580, 980],
    [0, 980]
  ]);

  const lastCam = manifest.shots.at(-1).camera.keys;
  assert.ok(lastCam.some(k => k.zoom < 0.6), 'Thiếu keyframe Zoom-Out cuối video');
  assert.ok(manifest.sfx.some(s => s.kind === 'sl-shield' && Math.abs(s.time - 6.3) < 0.3));
  assert.ok(manifest.sfx.some(s => s.kind === 'tp-chime' && Math.abs(s.time - 12.2) < 0.3));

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

test('Schema thuần JS mặc định khóa chuẩn kênh MT5 & TRADING_SFX_MAP đủ 8 preset', () => {
  const keys = Object.keys(TRADING_SFX_MAP);
  assert.equal(keys.length, 8);
  const parsed = parseProjectManifest({
    sfx: keys.map((kind, i) => ({ time: i * 0.5, kind, gain: 0.5 }))
  });
  assert.equal(parsed.voice.provider, 'vieneu');
  assert.equal(parsed.voice.voiceId, 'Hải Đăng');
  assert.equal(parsed.handConfig.style, 'illustrated');
  assert.equal(parsed.handConfig.scale, 0.92);
  assert.equal(parsed.sfx.length, 8);
});

test('Bộ điều tiết tài nguyên CPU/RAM (resources.mjs) không còn sharpConcurrency & compile giữ resources', () => {
  const plan = resolveResourcePlan(
    { profile: 'eco', maxCpuPercent: 50 },
    { logicalCores: 12, physicalCores: 6, totalRamMB: 16384, freeRamMB: 8192, cpuBusyPercent: 20 }
  );
  assert.equal(plan.profile, 'eco');
  assert.equal(plan.workers, 1);
  assert.equal(plan.priority, 'idle');
  assert.equal(Object.hasOwn(plan, 'sharpConcurrency'), false);

  const dailyEp = createEpisodeTemplate('res-check', { template: 'daily' });
  dailyEp.resources = { profile: 'eco', maxCpuPercent: 50 };
  const manifest = compileEpisodeToManifest(dailyEp);
  assert.deepEqual(manifest.resources, { profile: 'eco', maxCpuPercent: 50 });
});

test('Resource Governor: eco/balanced/turbo, Dynamic auto theo tải máy & giới hạn CPU/RAM', async () => {
  const highHeadroomTel = {
    logicalCores: 12,
    physicalCores: 6,
    totalRamMB: 16384,
    freeRamMB: 6800,
    cpuBusyPercent: 10.0
  };
  const tightLoadTel = {
    logicalCores: 12,
    physicalCores: 6,
    totalRamMB: 16384,
    freeRamMB: 1650,
    cpuBusyPercent: 78.0
  };

  const eco = resolveResourcePlan({ profile: 'eco' }, highHeadroomTel);
  assert.equal(eco.ttsThreads, 2);
  assert.equal(eco.lowRam, true);
  assert.equal(eco.workers, 1);
  assert.equal(eco.priority, 'idle');

  const turbo = resolveResourcePlan({ profile: 'turbo' }, highHeadroomTel);
  assert.equal(turbo.ttsThreads, 6);
  assert.equal(turbo.lowRam, false);
  assert.equal(turbo.workers, 4);
  assert.equal(turbo.priority, 'normal');

  const autoIdle = resolveResourcePlan({ profile: 'auto' }, highHeadroomTel);
  const autoTight = resolveResourcePlan({ profile: 'auto' }, tightLoadTel);
  assert.ok(autoIdle.workers > autoTight.workers, 'Auto phải tăng worker khi máy rảnh và thu hẹp khi máy bận');
  assert.equal(autoTight.workers, 1);
  assert.equal(autoTight.lowRam, true);
  assert.equal(autoTight.priority, 'idle');
  assert.equal(autoTight.ttsThreads, 2);

  const capped = resolveResourcePlan({ profile: 'turbo', maxCpuPercent: 25, maxRamMB: 1400 }, highHeadroomTel);
  assert.equal(capped.lowRam, true);
  assert.ok(capped.ttsThreads <= 3);
  assert.equal(capped.workers, 1);

  const cliFlags = parseCliResourceFlags({ profile: 'balanced', 'max-cpu': '35%', 'max-ram': '1500mb', workers: '2' });
  const merged = mergeResourceSettings(
    { profile: 'auto', workers: 4 },
    { profile: 'eco', maxCpuPercent: 50 },
    { workers: null },
    cliFlags
  );
  assert.equal(merged.profile, 'balanced');
  assert.equal(merged.maxCpuPercent, 35);
  assert.equal(merged.maxRamMB, 1500);
  assert.equal(merged.workers, 2);

  const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-test-'));
  try {
    const lockFile = path.join(lockDir, 'studio.lock');
    fs.writeFileSync(lockFile, JSON.stringify({ pid: 9999999, label: 'dead' }), 'utf8');
    const events = [];
    await Promise.all([
      withStudioLock('job-1', async () => {
        events.push('start-1');
        await new Promise(r => setTimeout(r, 120));
        events.push('end-1');
      }, { lockPath: lockFile, pollMs: 25 }),
      withStudioLock('job-2', async () => {
        events.push('start-2');
        events.push('end-2');
      }, { lockPath: lockFile, pollMs: 25 })
    ]);
    assert.deepEqual(events, ['start-1', 'end-1', 'start-2', 'end-2']);
  } finally {
    fs.rmSync(lockDir, { recursive: true, force: true });
  }
});

test('Parallel Shot Workers: renderProjectVideo chạy 2 worker song song xuất MP4 hợp lệ', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'par-render-'));
  try {
    const ep = createEpisodeTemplate('parallel-test', { template: 'daily' });
    ep.zones = ep.zones.slice(0, 2);
    const manifest = compileEpisodeToManifest(ep);
    manifest.width = 640;
    manifest.height = 360;
    manifest.fps = 15;
    manifest.voice.lead = 0;
    manifest.voice.tail = 0;
    manifest.shots[0].end = 1.0;
    manifest.shots[1].start = 1.0;
    manifest.shots[1].end = 2.0;
    delete manifest.bgm;

    fs.mkdirSync(path.join(tmpDir, 'audio'), { recursive: true });
    synthesizeProceduralSfxWav([{ time: 0.2, kind: 'marker', gain: 0.2 }], 2.0, path.join(tmpDir, 'audio', 'narration.wav'));
    const projectFile = path.join(tmpDir, 'project.json');
    fs.writeFileSync(projectFile, JSON.stringify(manifest, null, 2), 'utf8');

    const project = loadAndValidateProject(projectFile, { requireAudio: true });
    const report = await renderProjectVideo(project, {
      resourcePlan: {
        profile: 'turbo',
        ttsThreads: 2,
        lowRam: false,
        workers: 2,
        ffmpegThreads: 2,
        priority: 'below-normal',
        maxCpuPercent: null,
        maxRamMB: null
      }
    });

    assert.equal(report.shotsTotal, 2);
    assert.equal(report.renderedShotsCount, 2);
    assert.equal(report.resources.workersUsed, 2);
    assert.ok(fs.existsSync(report.outputMp4) && fs.statSync(report.outputMp4).size > 2000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
