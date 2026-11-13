#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  STUDIO_ROOT,
  ASSETS_DIR,
  PROJECTS_DIR,
  FONT_CATALOG,
  VI_VOICE_PRESETS,
  resolveFontFile,
  getMediaBinaries,
  supportsIntelQsv,
  probeMedia
} from './core/config.mjs';
import { BGM_PRESET_MAP, loadAndValidateProject } from './core/schema.mjs';
import { ensureProjectDirs, saveJsonAtomic } from './core/cache.mjs';
import { inspectProjectQuality } from './core/qa.mjs';
import { buildCaptionsFromWords } from './engine/captions.mjs';
import { renderProjectVideo, TRADING_SFX_MAP } from './engine/ffmpeg-encoder.mjs';
import {
  compileEpisodeToManifest,
  computeTtsSignature,
  createEpisodeTemplate,
  extractEpisodeScript
} from './pipeline/episode-compiler.mjs';
import { synthesizeEdgeVietnamese } from './providers/tts/edge-tts.mjs';
import { synthesizeGeminiSpeech } from './providers/tts/gemini-tts.mjs';
import { alignWithGroqWhisper } from './providers/align/groq-whisper.mjs';
import {
  generateImagePollinations,
  generateImageGemini,
  generateImageCloudflare
} from './providers/image/image-gen.mjs';

const [command, ...args] = process.argv.slice(2);

function getFlag(name, fallback = undefined) {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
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
  const manifest = compileEpisodeToManifest(episode, { wordsData, voiceDurationSec });
  const projectFile = path.join(baseDir, 'project.json');
  saveJsonAtomic(projectFile, manifest);
  return { episodeFile, episode, projectFile, manifest, voiceDurationSec, wordsData };
}

async function synthesizeTtsForBaseDir(baseDir, { force = false } = {}) {
  const episodeFile = path.join(baseDir, 'episode.json');
  const projectFile = path.join(baseDir, 'project.json');
  const hasEpisode = fs.existsSync(episodeFile);
  const rawEpisode = hasEpisode ? JSON.parse(fs.readFileSync(episodeFile, 'utf8')) : null;
  const rawProject = !hasEpisode && fs.existsSync(projectFile) ? JSON.parse(fs.readFileSync(projectFile, 'utf8')) : null;

  if (!rawEpisode && !rawProject) {
    throw new Error(`Không tìm thấy episode.json hay project.json tại: ${baseDir}`);
  }

  const voiceCfg = rawEpisode ? (rawEpisode.voice || {}) : (rawProject.voice || {});
  const scriptFile = getFlag('--script-file');
  const script = scriptFile
    ? fs.readFileSync(path.resolve(scriptFile), 'utf8').trim()
    : (rawEpisode ? extractEpisodeScript(rawEpisode) : (rawProject.voice?.script || '').trim());

  if (!script) {
    throw new Error('Không tìm thấy lời thoại Tiếng Việt trong episode.json / project.json');
  }

  const provider = getFlag('--provider', voiceCfg.provider || 'vieneu');
  const voiceId = getFlag('--voice', voiceCfg.voiceId || (provider === 'vieneu' ? 'Hải Đăng' : 'nam-tram'));
  const presetInfo = VI_VOICE_PRESETS[voiceId];
  const rate = getFlag('--rate', voiceCfg.rate ?? presetInfo?.rate);
  const pitch = getFlag('--pitch', voiceCfg.pitch ?? presetInfo?.pitch);

  ensureProjectDirs(baseDir);
  const outAudioPath = path.resolve(baseDir, voiceCfg.path || 'audio/narration.wav');
  const outWordsPath = path.resolve(baseDir, voiceCfg.wordsPath || 'audio/words.json');
  const ttsMetaPath = path.join(baseDir, 'audio', 'tts-meta.json');
  const sig = computeTtsSignature({ ...voiceCfg, provider, voiceId, rate, pitch }, script);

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
          provider,
          voiceId,
          audio: outAudioPath,
          voiceDurationSec: Number(dur.toFixed(3)),
          wordsCount: wordsData.words?.length || 0
        };
      }
    } catch { /* fallback to resynth */ }
  }

  let words = [];
  let finalAudioPath = outAudioPath;

  if (provider === 'edge') {
    const res = await synthesizeEdgeVietnamese({
      script,
      voiceId,
      rate,
      pitch,
      outAudioPath,
      outWordsPath
    });
    words = res.words;
    finalAudioPath = res.audioPath;
  } else if (provider === 'vieneu') {
    const wavOut = outAudioPath.replace(/\.\w+$/, '.wav');
    const pyScript = path.join(STUDIO_ROOT, 'src', 'providers', 'tts', 'vieneu-tts.py');
    const tmpScript = path.join(os.tmpdir(), `vieneu-script-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(tmpScript, script, 'utf8');
    const pyArgs = [
      pyScript,
      '--script-file', tmpScript,
      '--output', wavOut,
      '--words-output', outWordsPath,
      '--voice', voiceId
    ];
    const refAudio = getFlag('--ref-audio', voiceCfg.refAudio);
    const refText = getFlag('--ref-text', voiceCfg.refText);
    if (refAudio) {
      pyArgs.push('--ref-audio', path.resolve(baseDir, refAudio));
      if (refText) pyArgs.push('--ref-text', refText);
    }

    let r;
    try {
      r = spawnSync('python', pyArgs, {
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024
      });
    } finally {
      try { fs.unlinkSync(tmpScript); } catch { /* ignore */ }
    }
    if (r.error || r.status !== 0) {
      throw new Error(r.stderr || r.error?.message || 'VieNeu-TTS thất bại');
    }
    finalAudioPath = wavOut;
    words = JSON.parse(fs.readFileSync(outWordsPath, 'utf8')).words || [];
  } else if (provider === 'gemini') {
    const res = await synthesizeGeminiSpeech({
      script,
      voiceName: voiceId,
      outAudioPath
    });
    finalAudioPath = res.audioPath;
    if (process.env.GROQ_API_KEY) {
      const aligned = await alignWithGroqWhisper({ audioPath: finalAudioPath, outWordsPath, language: 'vi' });
      words = aligned.words;
    }
  } else {
    throw new Error(`Provider TTS không hợp lệ: ${provider}`);
  }

  const mediaInfo = probeMedia(finalAudioPath);
  const voiceDuration = Number(mediaInfo.format?.duration || 0);
  saveJsonAtomic(ttsMetaPath, {
    signature: sig,
    provider,
    voiceId,
    durationSec: Number(voiceDuration.toFixed(3)),
    generatedAt: new Date().toISOString()
  });

  if (!hasEpisode && rawProject) {
    rawProject.voice = {
      ...rawProject.voice,
      script,
      provider,
      voiceId,
      path: path.relative(baseDir, finalAudioPath).replace(/\\/g, '/')
    };
    const isPortrait = (rawProject.height || 1080) > (rawProject.width || 1920);
    const totalDuration = Number((voiceDuration + (rawProject.voice.lead || 0.15) + (rawProject.voice.tail || 0.35)).toFixed(3));
    if (words.length > 0) {
      rawProject.captions = buildCaptionsFromWords(words, { lead: rawProject.voice.lead || 0.15, isPortrait });
    }
    if (Array.isArray(rawProject.shots) && rawProject.shots.length > 0 && !args.includes('--keep-shot-times')) {
      const oldEnd = rawProject.shots.at(-1).end || totalDuration;
      if (Math.abs(oldEnd - totalDuration) > 0.08 && oldEnd > 0) {
        const ratio = totalDuration / oldEnd;
        let cursor = 0;
        rawProject.shots = rawProject.shots.map((s, idx) => {
          const nextEnd = idx === rawProject.shots.length - 1 ? totalDuration : Number((s.end * ratio).toFixed(3));
          const updated = { ...s, start: cursor, end: nextEnd };
          cursor = nextEnd;
          return updated;
        });
      }
    }
    saveJsonAtomic(projectFile, rawProject);
  }

  return {
    reusedCache: false,
    provider,
    voiceId,
    audio: finalAudioPath,
    voiceDurationSec: Number(voiceDuration.toFixed(3)),
    wordsCount: words.length
  };
}

async function cmdDoctor() {
  const bins = getMediaBinaries();
  const checks = {
    nodeVersion: process.version,
    platform: `${process.platform} (${process.arch})`,
    ffmpeg: false,
    ffmpegPath: bins.ffmpeg,
    ffprobe: false,
    intelQuickSync_h264_qsv: false,
    canvasSkia: false,
    sharp: false,
    edgeTts: false,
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
      tradingIllustrationsCount: 0
    }
  };

  const illCatalog = path.join(ASSETS_DIR, 'illustrations', 'trading', 'catalog.json');
  if (fs.existsSync(illCatalog)) {
    const items = JSON.parse(fs.readFileSync(illCatalog, 'utf8')).items || [];
    checks.channelAssets.tradingIllustrationsCount = items.filter(it =>
      fs.existsSync(path.join(ASSETS_DIR, 'illustrations', 'trading', it.file))
    ).length;
  }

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
  try { await import('sharp'); checks.sharp = true; } catch { checks.sharp = false; }
  try { await import('msedge-tts'); checks.edgeTts = true; } catch { checks.edgeTts = false; }
  try {
    checks.vieneuTts = spawnSync('python', ['-c', 'import vieneu, onnxruntime, soundfile, soxr'], { encoding: 'utf8', windowsHide: true }).status === 0;
  } catch { checks.vieneuTts = false; }

  for (const role of Object.keys(FONT_CATALOG)) {
    try {
      checks.vietnameseFonts[role] = path.basename(resolveFontFile(role).path);
    } catch {
      checks.vietnameseFonts[role] = 'MISSING';
    }
  }

  console.log(JSON.stringify({ status: 'ok', checks }, null, 2));
  if (!checks.ffmpeg || !checks.ffprobe || !checks.canvasSkia || !checks.sharp) {
    process.exitCode = 1;
  }
}

async function cmdInit() {
  const rawName = args.find(a => !a.startsWith('--'));
  if (!rawName) {
    throw new Error('Cách dùng: npm run init -- <ten-tap> [--template daily|weekly] [--bgm B1..B8] [--ratio 16:9|9:16] [--voice "Hải Đăng"]');
  }
  const template = getFlag('--template', 'daily');
  const ratio = getFlag('--ratio', '16:9');
  const voiceId = getFlag('--voice', 'Hải Đăng');
  const bgmPreset = getFlag('--bgm');

  const targetDir = path.isAbsolute(rawName) ? rawName : path.join(PROJECTS_DIR, rawName);
  const episodeFile = path.join(targetDir, 'episode.json');
  if (fs.existsSync(episodeFile)) {
    throw new Error(`Tập video đã tồn tại tại: ${episodeFile}`);
  }

  ensureProjectDirs(targetDir);
  const episode = createEpisodeTemplate(path.basename(targetDir), { template, bgmPreset, ratio, voiceId });
  saveJsonAtomic(episodeFile, episode);

  const manifest = compileEpisodeToManifest(episode);
  const projectFile = path.join(targetDir, 'project.json');
  saveJsonAtomic(projectFile, manifest);

  console.log(JSON.stringify({
    created: episodeFile,
    compiled: projectFile,
    template,
    ratio,
    voiceId,
    bgmPreset: episode.bgm.preset,
    zones: episode.zones.length
  }, null, 2));
}

async function cmdCompile() {
  const targetArg = args.find(a => !a.startsWith('--'));
  const baseDir = resolveProjectDir(targetArg);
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
  const targetArg = args.find(a => !a.startsWith('--'));
  const baseDir = resolveProjectDir(targetArg);
  const force = args.includes('--force') || args.includes('--force-tts');
  const ttsRes = await synthesizeTtsForBaseDir(baseDir, { force });
  const compiled = compileProjectFromEpisodeIfPresent(baseDir);
  console.log(JSON.stringify({
    status: 'ok',
    ...ttsRes,
    compiledProject: compiled?.projectFile || path.join(baseDir, 'project.json')
  }, null, 2));
}

async function cmdRender(isPreview = false) {
  const targetArg = args.find(a => !a.startsWith('--'));
  const baseDir = resolveProjectDir(targetArg);
  compileProjectFromEpisodeIfPresent(baseDir);

  const projectFile = path.join(baseDir, 'project.json');
  const maxSeconds = isPreview ? Number(getFlag('--seconds', 15)) : undefined;
  const project = loadAndValidateProject(projectFile, { maxSeconds, requireAudio: true });
  const qa = inspectProjectQuality(project);
  if (qa.warnings.length) {
    console.error('--- Lưu ý QA ---');
    qa.warnings.forEach(w => console.error(`  [!] ${w}`));
  }

  const report = await renderProjectVideo(project, {
    isPreview,
    onProgress: info => {
      if (info.stage === 'shot-render') {
        console.error(`  -> Đang vẽ Shot ${info.shotIndex}/${info.totalShots} (${info.frames} frames)...`);
      } else if (info.stage === 'shot-cache-hit') {
        console.error(`  -> Dùng lại Cache Shot ${info.shotIndex}/${info.totalShots} (0ms)`);
      } else if (info.stage === 'audio-mix') {
        console.error(`  -> Đang trộn Giọng đọc + Nhạc nền + Trading SFX...`);
      }
    }
  });

  console.log(JSON.stringify(report, null, 2));
}

async function cmdBuild() {
  const targetArg = args.find(a => !a.startsWith('--'));
  const baseDir = resolveProjectDir(targetArg);
  const forceTts = args.includes('--force-tts') || args.includes('--force');
  const isPreview = args.includes('--preview');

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
  await cmdRender(isPreview);
}

async function cmdClean() {
  const allFlag = args.includes('--all');
  const targetArg = args.find(a => !a.startsWith('--'));
  const targets = [];

  if (!targetArg || allFlag) {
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

async function cmdAlign() {
  const targetArg = args.find(a => !a.startsWith('--'));
  const baseDir = resolveProjectDir(targetArg);
  const projectFile = path.join(baseDir, 'project.json');
  const raw = JSON.parse(fs.readFileSync(projectFile, 'utf8'));

  const audioPath = path.resolve(baseDir, raw.voice?.path || 'audio/narration.wav');
  const outWordsPath = path.resolve(baseDir, raw.voice?.wordsPath || 'audio/words.json');
  const provider = getFlag('--provider', process.env.GROQ_API_KEY ? 'groq' : 'local');

  let words = [];
  if (provider === 'groq') {
    const res = await alignWithGroqWhisper({ audioPath, outWordsPath, language: 'vi' });
    words = res.words;
  } else {
    const pyScript = path.join(STUDIO_ROOT, 'src', 'providers', 'align', 'local-whisper.py');
    const r = spawnSync('python', [pyScript, audioPath, '--output', outWordsPath, '--language', 'vi'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (r.status !== 0) throw new Error(r.stderr || 'Local Whisper thất bại');
    words = JSON.parse(fs.readFileSync(outWordsPath, 'utf8')).words;
  }

  raw.captions = buildCaptionsFromWords(words, {
    lead: raw.voice?.lead || 0.15,
    isPortrait: (raw.height || 1080) > (raw.width || 1920)
  });
  saveJsonAtomic(projectFile, raw);
  console.log(JSON.stringify({ status: 'ok', provider, captionsCount: raw.captions.length }, null, 2));
}

async function cmdImage() {
  const prompt = getFlag('--prompt');
  const outArg = getFlag('--out');
  if (!prompt || !outArg) {
    throw new Error('Cách dùng: npm run image -- --prompt "..." --out projects/ten/images/prop.png [--provider pollinations|gemini|cloudflare]');
  }
  const provider = getFlag('--provider', 'pollinations');
  const outPath = path.resolve(outArg);
  const width = Number(getFlag('--width', 1024));
  const height = Number(getFlag('--height', 1024));
  const seed = Number(getFlag('--seed', 42));

  let result;
  if (provider === 'gemini') {
    const ref = getFlag('--reference');
    result = await generateImageGemini({ prompt, outPath, referencePaths: ref ? [ref] : [] });
  } else if (provider === 'cloudflare') {
    result = await generateImageCloudflare({ prompt, outPath });
  } else {
    result = await generateImagePollinations({ prompt, outPath, width, height, seed });
  }
  console.log(JSON.stringify({ status: 'ok', provider, ...result }, null, 2));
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
    case 'clean':
      await cmdClean();
      break;
    case 'align':
      await cmdAlign();
      break;
    case 'image':
      await cmdImage();
      break;
    default:
      console.log(`
MT5 Whiteboard Video Studio (Web5Ngay · Thuần Tiếng Việt)
Các lệnh chính:
  npm run doctor                                  Kiểm tra môi trường Windows, FFmpeg/QSV, VieNeu-TTS & tài nguyên
  npm run init -- <slug> [--template daily|weekly] [--bgm B1..B8] [--ratio 16:9|9:16]
                                                  Tạo mới tập video (episode.json + project.json)
  npm run build -- <slug> [--preview] [--force-tts]
                                                  Pipeline End-to-End 1 lệnh: TTS -> Biên dịch -> Render MP4 + player.html
  npm run compile -- <slug>                       Biên dịch nhanh episode.json -> project.json (không tạo lại giọng)
  npm run tts -- <slug> [--force]                 Chỉ tổng hợp giọng đọc & word timestamps
  npm run render -- <slug>                        Xuất bản chính thức (dùng lại cache shot)
  npm run preview -- <slug> [--seconds 15]        Xuất nhanh bản nháp kiểm tra
  npm run clean -- [slug|--all]                   Dọn sạch bộ nhớ đệm .cache/ của dự án
      `.trim());
  }
}

main().catch(err => {
  console.error(`Lỗi: ${err.message}`);
  process.exitCode = 1;
});
