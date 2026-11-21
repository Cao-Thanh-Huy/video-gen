import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  STUDIO_ROOT,
  ASSETS_DIR,
  PROJECTS_DIR,
  FONT_CATALOG,
  resolveFontFile,
  getMediaBinaries,
  getPythonBinary,
  supportsIntelQsv,
  probeMedia
} from './core/config.mjs';
import { BGM_PRESET_MAP, TRADING_ILLUSTRATIONS, TRADING_SFX_MAP, loadAndValidateProject } from './core/schema.mjs';
import { ensureProjectDirs, saveJsonAtomic } from './core/cache.mjs';
import {
  applyProcessPriority,
  loadEnvResourceOverrides,
  loadGlobalResourceConfig,
  mergeResourceSettings,
  parseCliResourceFlags,
  resolveResourcePlan,
  RESOURCES_CONFIG_PATH,
  sampleSystemTelemetry,
  saveGlobalResourceConfig,
  withStudioLock
} from './core/resources.mjs';
import { renderProjectVideo } from './engine/ffmpeg-encoder.mjs';
import {
  compileEpisodeToManifest,
  computeTtsSignature,
  createEpisodeTemplate,
  extractEpisodeScript,
  extractEpisodeZonesPayload
} from './pipeline/episode-compiler.mjs';
import {
  markEpisodeTradesFeatured,
  prepareMt5Episode,
  syncMt5Ledger
} from './pipeline/series-100.mjs';

const [command, ...rawArgs] = process.argv.slice(2);
const { values: flags, positionals } = parseArgs({
  args: rawArgs,
  allowPositionals: true,
  strict: false,
  options: {
    template: { type: 'string' },
    theme: { type: 'string' },
    ratio: { type: 'string' },
    voice: { type: 'string' },
    bgm: { type: 'string' },
    seconds: { type: 'string' },
    'script-file': { type: 'string' },
    'ref-audio': { type: 'string' },
    'ref-text': { type: 'string' },
    force: { type: 'boolean', default: false },
    'force-tts': { type: 'boolean', default: false },
    preview: { type: 'boolean', default: false },
    all: { type: 'boolean', default: false },
    profile: { type: 'string' },
    'max-cpu': { type: 'string' },
    'max-ram': { type: 'string' },
    workers: { type: 'string' },
    'tts-threads': { type: 'string' },
    'ffmpeg-threads': { type: 'string' },
    'low-ram': { type: 'boolean', default: false },
    'no-low-ram': { type: 'boolean', default: false },
    priority: { type: 'string' },
    'no-lock': { type: 'boolean', default: false },
    set: { type: 'boolean', default: false },
    reset: { type: 'boolean', default: false },
    since: { type: 'string' },
    ledger: { type: 'string' },
    demo: { type: 'boolean', default: false },
    trades: { type: 'string' },
    count: { type: 'string' },
    'max-trades': { type: 'string' },
    symbol: { type: 'string' },
    magic: { type: 'string' },
    timeframe: { type: 'string' },
    'terminal-path': { type: 'string' },
    'no-mark': { type: 'boolean', default: false }
  }
});

function resolveEffectiveSettings(episodeOrProjectResources) {
  return mergeResourceSettings(
    loadGlobalResourceConfig(),
    episodeOrProjectResources,
    loadEnvResourceOverrides(),
    parseCliResourceFlags(flags)
  );
}

function runWithStudioLock(label, fn) {
  return withStudioLock(label, fn, {
    enabled: !flags['no-lock'],
    onWait: holder => {
      console.error(`⏳ Đang chờ tiến trình '${holder?.label || 'khác'}' (PID ${holder?.pid || '?'}) hoàn tất để bảo vệ RAM...`);
    }
  });
}

function resolveProjectDir(inputArg) {
  if (!inputArg) throw new Error('Vui lòng truyền tên tập (slug) hoặc đường dẫn thư mục dự án');
  const direct = path.resolve(inputArg);
  if (fs.existsSync(direct)) {
    return fs.statSync(direct).isDirectory() ? direct : path.dirname(direct);
  }
  const inProjects = path.join(PROJECTS_DIR, inputArg);
  if (fs.existsSync(inProjects)) return inProjects;
  throw new Error(`Không tìm thấy dự án: ${inputArg}`);
}

function readAudioContext(baseDir, voiceCfg = {}) {
  const wavPath = path.resolve(baseDir, voiceCfg.path || 'audio/narration.wav');
  const wordsPath = path.resolve(baseDir, voiceCfg.wordsPath || 'audio/words.json');
  const ttsMetaPath = path.join(baseDir, 'audio', 'tts-meta.json');
  let voiceDurationSec = 0;
  let wordsData = null;

  if (fs.existsSync(wavPath)) {
    try {
      voiceDurationSec = Number(probeMedia(wavPath).format?.duration || 0);
    } catch { voiceDurationSec = 0; }
  }
  if (fs.existsSync(wordsPath)) {
    try {
      wordsData = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));
    } catch { wordsData = null; }
  }
  return { wavPath, wordsPath, ttsMetaPath, voiceDurationSec, wordsData };
}

function compileProjectFromEpisodeIfPresent(baseDir) {
  const episodeFile = path.join(baseDir, 'episode.json');
  if (!fs.existsSync(episodeFile)) return null;
  const episode = JSON.parse(fs.readFileSync(episodeFile, 'utf8'));
  const { wordsData, voiceDurationSec } = readAudioContext(baseDir, episode.voice);
  let mt5Context = null;
  const mt5CtxPath = path.join(baseDir, 'mt5-context.json');
  if (fs.existsSync(mt5CtxPath)) {
    try {
      mt5Context = JSON.parse(fs.readFileSync(mt5CtxPath, 'utf8'));
    } catch { mt5Context = null; }
  }
  const manifest = compileEpisodeToManifest(episode, { wordsData, voiceDurationSec, mt5Context });
  const projectFile = path.join(baseDir, 'project.json');
  saveJsonAtomic(projectFile, manifest);
  return { episodeFile, episode, projectFile, manifest, voiceDurationSec, wordsData };
}

async function synthesizeTtsForBaseDir(baseDir, { force = false } = {}) {
  const episodeFile = path.join(baseDir, 'episode.json');
  if (!fs.existsSync(episodeFile)) {
    throw new Error(`Không tìm thấy episode.json tại: ${baseDir}`);
  }
  const rawEpisode = JSON.parse(fs.readFileSync(episodeFile, 'utf8'));
  const voiceCfg = rawEpisode.voice || {};
  const script = flags['script-file']
    ? fs.readFileSync(path.resolve(flags['script-file']), 'utf8').trim()
    : extractEpisodeScript(rawEpisode);

  if (!script) {
    throw new Error('Không tìm thấy lời thoại Tiếng Việt trong episode.json');
  }

  const voiceId = flags.voice || voiceCfg.voiceId || 'Hải Đăng';
  ensureProjectDirs(baseDir);
  const outAudioPath = path.resolve(baseDir, 'audio/narration.wav');
  const outWordsPath = path.resolve(baseDir, 'audio/words.json');
  const ttsMetaPath = path.join(baseDir, 'audio', 'tts-meta.json');
  const zonesPayload = flags['script-file']
    ? [{ index: 0, lines: [script] }]
    : extractEpisodeZonesPayload(rawEpisode);
  const sig = computeTtsSignature({ ...voiceCfg, voiceId }, script, zonesPayload);

  // Tận dụng cache âm thanh nếu lời thoại + cấu hình giọng giữ nguyên
  if (!force && fs.existsSync(outAudioPath) && fs.existsSync(outWordsPath) && fs.existsSync(ttsMetaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(ttsMetaPath, 'utf8'));
      if (meta.signature === sig) {
        const info = probeMedia(outAudioPath);
        const dur = Number(info.format?.duration || 0);
        const wordsData = JSON.parse(fs.readFileSync(outWordsPath, 'utf8'));
        return {
          reusedCache: true,
          provider: 'vieneu',
          voiceId,
          audio: outAudioPath,
          voiceDurationSec: Number(dur.toFixed(3)),
          wordsCount: wordsData.words?.length || 0
        };
      }
    } catch { /* fallback to resynth */ }
  }

  const telemetry = await sampleSystemTelemetry();
  const ttsPlan = resolveResourcePlan(resolveEffectiveSettings(rawEpisode.resources), telemetry);
  console.error(
    `  [Tài nguyên TTS · ${ttsPlan.profile}] CPU bận ${telemetry.cpuBusyPercent}% · RAM trống ${telemetry.freeRamMB}MB -> ${ttsPlan.ttsThreads} luồng ONNX · Low-RAM=${ttsPlan.lowRam ? 'Bật' : 'Tắt'} · Ưu tiên=${ttsPlan.priority}`
  );
  applyProcessPriority(ttsPlan.priority);

  const pyScript = path.join(STUDIO_ROOT, 'src', 'pipeline', 'vieneu-tts.py');
  const tmpZonesFile = path.join(os.tmpdir(), `vieneu-zones-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(tmpZonesFile, JSON.stringify(zonesPayload), 'utf8');
  const pyArgs = [
    pyScript,
    '--zones-file', tmpZonesFile,
    '--output', outAudioPath,
    '--words-output', outWordsPath,
    '--voice', voiceId,
    '--threads', String(ttsPlan.ttsThreads),
    '--priority', ttsPlan.priority
  ];
  if (ttsPlan.lowRam) {
    pyArgs.push('--low-ram');
  }
  const refAudio = flags['ref-audio'] || voiceCfg.refAudio;
  const refText = flags['ref-text'] || voiceCfg.refText;
  if (refAudio) {
    pyArgs.push('--ref-audio', path.resolve(baseDir, refAudio));
    if (refText) pyArgs.push('--ref-text', refText);
  }

  let r;
  try {
    r = spawnSync(getPythonBinary(), pyArgs, {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024
    });
  } finally {
    try { fs.unlinkSync(tmpZonesFile); } catch { /* ignore */ }
  }
  if (r.error || r.status !== 0) {
    throw new Error(r.stderr || r.error?.message || 'VieNeu-TTS thất bại');
  }

  const words = JSON.parse(fs.readFileSync(outWordsPath, 'utf8')).words || [];
  const mediaInfo = probeMedia(outAudioPath);
  const voiceDuration = Number(mediaInfo.format?.duration || 0);
  saveJsonAtomic(ttsMetaPath, {
    signature: sig,
    provider: 'vieneu',
    voiceId,
    durationSec: Number(voiceDuration.toFixed(3)),
    generatedAt: new Date().toISOString()
  });

  return {
    reusedCache: false,
    provider: 'vieneu',
    voiceId,
    audio: outAudioPath,
    voiceDurationSec: Number(voiceDuration.toFixed(3)),
    wordsCount: words.length
  };
}

async function cmdDoctor() {
  const bins = getMediaBinaries();
  const telemetry = await sampleSystemTelemetry({ sampleMs: 120 });
  const savedCfg = loadGlobalResourceConfig();
  const checks = {
    nodeVersion: process.version,
    platform: `${process.platform} (${process.arch})`,
    hardwareResources: {
      logicalCores: telemetry.logicalCores,
      physicalCores: telemetry.physicalCores,
      totalRamMB: telemetry.totalRamMB,
      freeRamMB: telemetry.freeRamMB,
      cpuBusyPercent: telemetry.cpuBusyPercent,
      configuredProfile: savedCfg.profile
    },
    ffmpeg: false,
    ffmpegPath: bins.ffmpeg,
    ffprobe: false,
    intelQuickSync_h264_qsv: false,
    canvasSkia: false,
    vieneuTts: false,
    vietnameseFonts: {},
    channelAssets: {
      handH3: fs.existsSync(path.join(ASSETS_DIR, 'hands', 'hand-illustrated.png')),
      bgmTracksCount: Object.values(BGM_PRESET_MAP).filter(ref =>
        fs.existsSync(path.join(ASSETS_DIR, ref.slice(8)))
      ).length,
      tradingSfxCount: Object.values(TRADING_SFX_MAP).filter(rel =>
        fs.existsSync(path.join(ASSETS_DIR, rel))
      ).length,
      tradingIllustrationsCount: TRADING_ILLUSTRATIONS.filter(file =>
        fs.existsSync(path.join(ASSETS_DIR, 'illustrations', 'trading', file))
      ).length
    }
  };

  try {
    checks.ffmpeg = spawnSync(bins.ffmpeg, ['-version'], { encoding: 'utf8', windowsHide: true }).status === 0;
  } catch { checks.ffmpeg = false; }

  try {
    checks.ffprobe = spawnSync(bins.ffprobe, ['-version'], { encoding: 'utf8', windowsHide: true }).status === 0;
  } catch { checks.ffprobe = false; }

  if (checks.ffmpeg) {
    checks.intelQuickSync_h264_qsv = supportsIntelQsv();
  }

  try { await import('@napi-rs/canvas'); checks.canvasSkia = true; } catch { checks.canvasSkia = false; }
  const pyBin = getPythonBinary();
  try {
    checks.vieneuTts = spawnSync(pyBin, ['-c', 'import vieneu, onnxruntime, soundfile, soxr'], { encoding: 'utf8', windowsHide: true }).status === 0;
  } catch { checks.vieneuTts = false; }

  for (const role of Object.keys(FONT_CATALOG)) {
    try {
      checks.vietnameseFonts[role] = path.basename(resolveFontFile(role).path);
    } catch {
      checks.vietnameseFonts[role] = 'MISSING';
    }
  }

  console.log(JSON.stringify({ status: 'ok', checks }, null, 2));
  if (!checks.ffmpeg || !checks.ffprobe || !checks.canvasSkia || !checks.vieneuTts) {
    process.exitCode = 1;
  }
}

async function cmdInit() {
  const rawName = positionals[0];
  if (!rawName) {
    throw new Error('Cách dùng: npm run init -- <ten-tap> [--template trade-batch|hot-news|topic|weekly-100|daily|weekly] [--bgm B1..B8] [--ratio 9:16|16:9] [--voice "Hải Đăng"]');
  }
  const template = flags.template || 'trade-batch';
  const ratio = flags.ratio;
  const voiceId = flags.voice || 'Hải Đăng';
  const bgmPreset = flags.bgm;
  const theme = flags.theme || 'whiteboard-pro';

  const targetDir = path.isAbsolute(rawName) ? rawName : path.join(PROJECTS_DIR, rawName);
  const episodeFile = path.join(targetDir, 'episode.json');
  if (fs.existsSync(episodeFile)) {
    throw new Error(`Tập video đã tồn tại tại: ${episodeFile}`);
  }

  ensureProjectDirs(targetDir);
  const episode = createEpisodeTemplate(path.basename(targetDir), { template, bgmPreset, ratio, voiceId, theme });
  saveJsonAtomic(episodeFile, episode);

  const manifest = compileEpisodeToManifest(episode);
  const projectFile = path.join(targetDir, 'project.json');
  saveJsonAtomic(projectFile, manifest);

  console.log(JSON.stringify({
    created: episodeFile,
    compiled: projectFile,
    template,
    ratio: episode.ratio,
    voiceId,
    bgmPreset: episode.bgm.preset,
    zones: episode.zones.length
  }, null, 2));
}

async function cmdCompile() {
  const baseDir = resolveProjectDir(positionals[0]);
  const compiled = compileProjectFromEpisodeIfPresent(baseDir);
  if (!compiled) {
    throw new Error(`Không tìm thấy episode.json trong: ${baseDir}`);
  }
  const validated = loadAndValidateProject(compiled.projectFile, { requireAudio: false });
  console.log(JSON.stringify({
    status: 'ok',
    episodeFile: compiled.episodeFile,
    projectFile: compiled.projectFile,
    shots: validated.shots.length,
    totalDurationSec: Number(validated.totalDuration.toFixed(3))
  }, null, 2));
}

async function cmdTts() {
  const baseDir = resolveProjectDir(positionals[0]);
  const force = Boolean(flags.force || flags['force-tts']);
  await runWithStudioLock('tts', async () => {
    const ttsRes = await synthesizeTtsForBaseDir(baseDir, { force });
    const compiled = compileProjectFromEpisodeIfPresent(baseDir);
    console.log(JSON.stringify({
      status: 'ok',
      ...ttsRes,
      compiledProject: compiled?.projectFile || path.join(baseDir, 'project.json')
    }, null, 2));
  });
}

async function renderProjectUnlocked(baseDir, isPreview = false) {
  compileProjectFromEpisodeIfPresent(baseDir);

  const projectFile = path.join(baseDir, 'project.json');
  const maxSeconds = isPreview ? Number(flags.seconds || 15) : undefined;
  const project = loadAndValidateProject(projectFile, { maxSeconds, requireAudio: true });

  const telemetry = await sampleSystemTelemetry();
  const renderPlan = resolveResourcePlan(resolveEffectiveSettings(project.resources), telemetry);
  console.error(
    `  [Tài nguyên Render · ${renderPlan.profile}] CPU bận ${telemetry.cpuBusyPercent}% · RAM trống ${telemetry.freeRamMB}MB -> tối đa ${renderPlan.workers} worker · FFmpeg=${renderPlan.ffmpegThreads || 'auto'} luồng · Ưu tiên=${renderPlan.priority}`
  );

  const report = await renderProjectVideo(project, {
    isPreview,
    maxSeconds,
    resourcePlan: renderPlan,
    onProgress: info => {
      if (info.stage === 'qa-warnings') {
        console.error('--- Lưu ý QA ---');
        info.warnings.forEach(w => console.error(`  [!] ${w}`));
      } else if (info.stage === 'shot-render') {
        const wTag = info.workerId ? ` [Worker #${info.workerId}]` : '';
        console.error(`  -> Đang vẽ Shot ${info.shotIndex}/${info.totalShots} (${info.frames} frames)${wTag}...`);
      } else if (info.stage === 'shot-cache-hit') {
        console.error(`  -> Dùng lại Cache Shot ${info.shotIndex}/${info.totalShots} (0ms)`);
      } else if (info.stage === 'audio-mix') {
        console.error('  -> Đang trộn Giọng đọc + Nhạc nền + Trading SFX...');
      }
    }
  });

  console.log(JSON.stringify(report, null, 2));
}

async function cmdRender(isPreview = false) {
  const baseDir = resolveProjectDir(positionals[0]);
  await runWithStudioLock(isPreview ? 'preview' : 'render', () => renderProjectUnlocked(baseDir, isPreview));
}

async function cmdBuild() {
  const baseDir = resolveProjectDir(positionals[0]);
  const forceTts = Boolean(flags['force-tts'] || flags.force);
  const isPreview = Boolean(flags.preview);

  await runWithStudioLock('build', async () => {
    console.error('1/3 Giọng đọc Tiếng Việt & Mốc thời gian...');
    const ttsRes = await synthesizeTtsForBaseDir(baseDir, { force: forceTts });
    console.error(
      ttsRes.reusedCache
        ? `  ✓ Tận dụng audio cache (${ttsRes.voiceDurationSec}s, ${ttsRes.wordsCount} từ)`
        : `  ✓ Đã tổng hợp ${ttsRes.provider} (${ttsRes.voiceDurationSec}s, ${ttsRes.wordsCount} từ)`
    );

    console.error('2/3 Biên dịch episode.json -> project.json (6 vùng chữ S & Camera)...');
    compileProjectFromEpisodeIfPresent(baseDir);

    console.error(`3/3 Xuất video ${isPreview ? 'nháp (preview)' : 'Full HD'} + phụ đề + player.html...`);
    await renderProjectUnlocked(baseDir, isPreview);

    if (!isPreview && !flags['no-mark']) {
      try {
        const marked = markEpisodeTradesFeatured(baseDir, { ledgerPath: flags.ledger });
        if (marked) {
          console.error(`  ✓ Đã đánh dấu lên sóng ${marked.markedCount} lệnh (#${marked.tradeNumbers.join(', #')}) trong sổ cái.`);
        }
      } catch (err) {
        console.error(`  [!] Không thể cập nhật trạng thái ledger: ${err.message}`);
      }
    }
  });
}

async function cmdMt5Sync() {
  const res = syncMt5Ledger({
    ledgerPath: flags.ledger,
    since: flags.since,
    maxTrades: flags['max-trades'] ? Number(flags['max-trades']) : 100,
    symbol: flags.symbol,
    magic: flags.magic !== undefined ? Number(flags.magic) : undefined,
    timeframe: flags.timeframe,
    terminalPath: flags['terminal-path'],
    demo: Boolean(flags.demo)
  });
  console.log(JSON.stringify(res, null, 2));
}

async function cmdMt5Prepare() {
  const slug = positionals[0];
  if (!slug) {
    throw new Error('Cách dùng: npm run mt5:prepare -- <ten-tap> [--template trade-batch|weekly-100] [--trades 1,2] [--count 2] [--ledger ...]');
  }
  const tradeNumbers = flags.trades
    ? flags.trades.split(',').map(s => Number(s.trim())).filter(n => Number.isInteger(n) && n > 0)
    : undefined;
  const res = prepareMt5Episode({
    slug,
    ledgerPath: flags.ledger,
    template: flags.template || 'trade-batch',
    tradeNumbers,
    count: flags.count ? Number(flags.count) : 2,
    ratio: flags.ratio || '16:9',
    theme: flags.theme || 'whiteboard-pro'
  });
  console.log(JSON.stringify({ status: 'ok', ...res }, null, 2));
}

async function cmdMt5Mark() {
  const baseDir = resolveProjectDir(positionals[0]);
  const res = markEpisodeTradesFeatured(baseDir, { ledgerPath: flags.ledger });
  console.log(JSON.stringify({ status: 'ok', ...(res || { markedCount: 0 }) }, null, 2));
}

async function cmdResources() {
  const cliOverrides = parseCliResourceFlags(flags);
  if (flags.reset || flags.set) {
    saveGlobalResourceConfig(cliOverrides, { reset: Boolean(flags.reset) });
  }

  const savedSettings = loadGlobalResourceConfig();
  const effectiveSettings = mergeResourceSettings(savedSettings, loadEnvResourceOverrides(), cliOverrides);
  const telemetry = await sampleSystemTelemetry({ sampleMs: 180 });
  const activePlan = resolveResourcePlan(effectiveSettings, telemetry);

  const pickPlan = p => ({
    ttsThreads: p.ttsThreads,
    lowRam: p.lowRam,
    workers: p.workers,
    ffmpegThreads: p.ffmpegThreads,
    priority: p.priority
  });

  console.log(JSON.stringify({
    status: 'ok',
    configFile: RESOURCES_CONFIG_PATH,
    savedSettings,
    telemetry,
    activePlan: {
      profile: activePlan.profile,
      maxCpuPercent: activePlan.maxCpuPercent,
      maxRamMB: activePlan.maxRamMB,
      ...pickPlan(activePlan)
    },
    presetsPreviewAtCurrentLoad: {
      eco: pickPlan(resolveResourcePlan({ profile: 'eco' }, telemetry)),
      balanced: pickPlan(resolveResourcePlan({ profile: 'balanced' }, telemetry)),
      turbo: pickPlan(resolveResourcePlan({ profile: 'turbo' }, telemetry))
    }
  }, null, 2));
}

async function cmdClean() {
  const targetArg = positionals[0];
  const targets = [];

  if (!targetArg || flags.all) {
    if (fs.existsSync(PROJECTS_DIR)) {
      for (const d of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
        if (d.isDirectory()) targets.push(path.join(PROJECTS_DIR, d.name));
      }
    }
  } else {
    targets.push(resolveProjectDir(targetArg));
  }

  const cleaned = [];
  for (const dir of targets) {
    const cacheDir = path.join(dir, '.cache');
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      cleaned.push(cacheDir);
    }
  }
  console.log(JSON.stringify({ status: 'ok', cleaned }, null, 2));
}

async function main() {
  switch (command) {
    case 'doctor':
      await cmdDoctor();
      break;
    case 'init':
      await cmdInit();
      break;
    case 'compile':
      await cmdCompile();
      break;
    case 'tts':
      await cmdTts();
      break;
    case 'build':
      await cmdBuild();
      break;
    case 'preview':
      await cmdRender(true);
      break;
    case 'render':
      await cmdRender(false);
      break;
    case 'resources':
      await cmdResources();
      break;
    case 'clean':
      await cmdClean();
      break;
    case 'mt5-sync':
      await cmdMt5Sync();
      break;
    case 'mt5-prepare':
      await cmdMt5Prepare();
      break;
    case 'mt5-mark':
      await cmdMt5Mark();
      break;
    default:
      console.log(`
MT5 Whiteboard Video Studio (Web5Ngay · Thuần Tiếng Việt)
Các lệnh chính:
  npm run doctor                                  Kiểm tra môi trường Windows, FFmpeg/QSV, VieNeu-TTS & tài nguyên
  npm run resources [-- --set --profile auto|eco|balanced|turbo] [--max-cpu 40] [--max-ram 1500] [--reset]
                                                  Xem tải CPU/RAM hiện tại và cài đặt mức tài nguyên mặc định
  npm run mt5:sync -- [--since YYYY-MM-DD] [--demo] [--symbol ...] [--magic N]
                                                  Đồng bộ lệnh đã đóng mới từ MT5 vào data/ledger-100.json & gợi ý lịch
  npm run mt5:prepare -- <slug> [--template trade-batch|weekly-100] [--trades 1,2] [--count 2] [--ratio 16:9|9:16]
                                                  Vẽ ảnh sóng MT5 PNG + dựng sẵn episode.json 16:9 từ sổ cái
  npm run mt5:mark -- <slug>                      Đánh dấu lệnh trong tập đã lên sóng
  npm run init -- <slug> [--template trade-batch|hot-news|topic|weekly-100|daily|weekly] [--bgm B1..B8] [--ratio 9:16|16:9]
                                                  Tạo mới tập video (episode.json + project.json)
  npm run build -- <slug> [--profile auto|eco|balanced|turbo] [--max-cpu N] [--max-ram MB] [--workers N] [--preview] [--force-tts]
                                                  Pipeline End-to-End 1 lệnh: TTS -> Biên dịch -> Render MP4 + player.html
  npm run compile -- <slug>                       Biên dịch nhanh episode.json -> project.json (không tạo lại giọng)
  npm run tts -- <slug> [--force] [--profile ...] Chỉ tổng hợp giọng đọc & word timestamps
  npm run render -- <slug> [--profile ...]        Xuất bản chính thức (dùng lại cache shot)
  npm run preview -- <slug> [--seconds 15]        Xuất nhanh bản nháp kiểm tra
  npm run clean -- [slug|--all]                   Dọn sạch bộ nhớ đệm .cache/ của dự án
      `.trim());
  }
}

main().catch(err => {
  console.error(`Lỗi: ${err.message}`);
  process.exitCode = 1;
});
