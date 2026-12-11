import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { ASSETS_DIR, getMediaBinaries, supportsIntelQsv, probeMedia, runCmd } from '../core/config.mjs';
import { loadAndValidateProject, resolveAssetPath, TRADING_SFX_MAP } from '../core/schema.mjs';
import { getShotCacheKey, ensureProjectDirs, saveJsonAtomic } from '../core/cache.mjs';
import { inspectProjectQuality, generateContactSheet } from '../core/qa.mjs';
import {
  applyProcessPriority,
  loadEnvResourceOverrides,
  loadGlobalResourceConfig,
  mergeResourceSettings,
  resolveResourcePlan,
  sampleSystemTelemetry
} from '../core/resources.mjs';
import { createProjectPainter, prepareProjectSketches } from './canvas-renderer.mjs';
import { synthesizeProceduralSfxWav } from './audio-sfx.mjs';
import { exportSrt, exportVtt } from './captions.mjs';
import { generateEpisodeThumbnail } from './thumbnail.mjs';

function buildVideoCodecArgs() {
  const colorFlags = [
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-color_range', 'tv'
  ];
  if (supportsIntelQsv()) {
    return [...colorFlags, '-c:v', 'h264_qsv', '-global_quality', '20', '-pix_fmt', 'nv12'];
  }
  return [...colorFlags, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p'];
}

/**
 * Mã hóa một phân đoạn khung hình từ Canvas RGBA sang MP4 qua pipe
 */
export async function encodeSegmentFrames(
  project,
  paintFrame,
  startFrame,
  frameCount,
  outMp4,
  { ffmpegThreads = 0, priority = 'normal' } = {}
) {
  const { ffmpeg } = getMediaBinaries();
  const args = [
    '-v', 'error', '-y',
    '-f', 'rawvideo',
    '-pixel_format', 'rgba',
    '-video_size', `${project.width}x${project.height}`,
    '-framerate', String(project.fps),
    '-i', 'pipe:0',
    '-an',
    ...(ffmpegThreads > 0 ? ['-threads', String(ffmpegThreads)] : []),
    ...buildVideoCodecArgs(),
    outMp4
  ];

  const child = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  if (child.pid && priority && priority !== 'normal') {
    applyProcessPriority(priority, child.pid);
  }
  let stderrLog = '';
  child.stderr.on('data', chunk => {
    stderrLog = (stderrLog + chunk.toString()).slice(-2400);
  });
  child.stdin.on('error', () => {});

  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg encode thất bại (code ${code}): ${stderrLog}`));
    });
  });

  try {
    for (let i = 0; i < frameCount; i++) {
      const t = (startFrame + i) / project.fps;
      const rgbaBuffer = paintFrame(t).data();
      if (!child.stdin.write(rgbaBuffer)) {
        await Promise.race([
          once(child.stdin, 'drain'),
          done.then(() => { throw new Error('FFmpeg đóng luồng ghi sớm bất thường'); })
        ]);
      }
    }
    child.stdin.end();
    await done;
  } catch (err) {
    child.kill();
    await done.catch(() => {});
    throw err;
  }
}

/**
 * Trộn toàn bộ âm thanh (Giọng đọc Tiếng Việt + Procedural SFX + File SFX + Nhạc nền Auto-Ducking)
 */
function buildMasterAudioMix(project, duration, cacheDir, outMasterM4a, { ffmpegThreads = 0 } = {}) {
  const { ffmpeg } = getMediaBinaries();
  const sfxWav = path.join(cacheDir, 'procedural-sfx.wav');
  const activeSfx = (project.sfx || []).filter(s => s.time < duration);
  synthesizeProceduralSfxWav(activeSfx, duration, sfxWav);

  const inputs = [];
  const filters = [];
  const mixNodes = [];

  let hasVoice = false;
  if (project.voicePath && fs.existsSync(project.voicePath)) {
    hasVoice = true;
    inputs.push('-i', project.voicePath);
    const delayMs = Math.round((project.voice.lead || 0) * 1000);
    const podcastChain = [
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      'highpass=f=75',
      'equalizer=f=135:width_type=q:width=1.2:g=3.2',
      'equalizer=f=3200:width_type=q:width=1.8:g=-2.4',
      'equalizer=f=8500:width_type=q:width=1.4:g=1.8',
      'acompressor=threshold=-18dB:ratio=2.4:attack=12:release=180:makeup=2',
      ...(delayMs > 0 ? [`adelay=${delayMs}|${delayMs}`] : []),
      'apad',
      `atrim=0:${duration.toFixed(3)}`
    ].join(',');
    filters.push(`[0:a]${podcastChain}[voice_raw]`);
  }

  const sfxIdx = inputs.filter(x => x === '-i').length;
  inputs.push('-i', sfxWav);
  filters.push(`[${sfxIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${duration.toFixed(3)}[psfx]`);
  mixNodes.push('[psfx]');

  const fileSfxList = activeSfx.filter(s => TRADING_SFX_MAP[s.kind]);
  fileSfxList.forEach((item, idx) => {
    const candidate = path.join(ASSETS_DIR, TRADING_SFX_MAP[item.kind]);
    if (!fs.existsSync(candidate)) return;
    const inIdx = inputs.filter(x => x === '-i').length;
    inputs.push('-i', candidate);
    const dMs = Math.round(item.time * 1000);
    const g = (item.gain ?? 0.45).toFixed(3);
    filters.push(
      `[${inIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${g},${dMs > 0 ? `adelay=${dMs}|${dMs},` : ''}apad,atrim=0:${duration.toFixed(3)}[fsfx${idx}]`
    );
    mixNodes.push(`[fsfx${idx}]`);
  });

  const hasBgm = Boolean(project.bgm?.path);
  if (hasBgm) {
    const bgmFile = resolveAssetPath(project.baseDir, project.bgm.path);
    const inIdx = inputs.filter(x => x === '-i').length;
    inputs.push('-stream_loop', '-1', '-i', bgmFile);
    const bgmGain = (project.bgm.gain ?? 0.42).toFixed(3);
    const tWindows = (project.audioCues?.tensionWindows || []).filter(w => w && w.end > w.start && w.start < duration);
    const tensionFilter = tWindows.length > 0
      ? `,volume='if(${tWindows.map(w => `between(t,${w.start.toFixed(2)},${w.end.toFixed(2)})`).join('+')},0.64,1)':eval=frame`
      : '';
    filters.push(
      `[${inIdx}:a]atrim=0:${duration.toFixed(3)},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${bgmGain}${tensionFilter},afade=t=in:st=0:d=0.45,afade=t=out:st=${Math.max(0, duration - 0.75).toFixed(2)}:d=0.75[bgm_raw]`
    );

    if (hasVoice && project.bgm.ducking !== false) {
      filters.push('[voice_raw]asplit=2[voice][voice_sc]');
      filters.push('[bgm_raw][voice_sc]sidechaincompress=threshold=0.035:ratio=3.2:attack=35:release=380[bgm]');
      mixNodes.push('[voice]', '[bgm]');
    } else {
      if (hasVoice) {
        filters.push('[voice_raw]anull[voice]');
        mixNodes.push('[voice]');
      }
      mixNodes.push('[bgm_raw]');
    }
  } else if (hasVoice) {
    filters.push('[voice_raw]anull[voice]');
    mixNodes.push('[voice]');
  }

  // Chuẩn hóa âm lượng -14 LUFS chuẩn YouTube/Facebook (2-pass linear tránh bơm/giật âm lượng ở khoảng nghỉ),
  // resample chuẩn 48 kHz & khóa True Peak <= -1.0 dBTP (tắt auto-gain của alimiter)
  const mixRawExpr = `${mixNodes.join('')}amix=inputs=${mixNodes.length}:duration=first:dropout_transition=0,volume=${mixNodes.length}`;
  let loudnormStep = '';
  if (duration >= 3.0) {
    const preMixWav = path.join(cacheDir, 'master-pre-loudnorm.wav');
    const preFilters = [...filters, `${mixRawExpr},aresample=48000[amix_raw]`];
    runCmd(ffmpeg, [
      '-v', 'error', '-y',
      ...(ffmpegThreads > 0 ? ['-threads', String(ffmpegThreads)] : []),
      ...inputs,
      '-filter_complex', preFilters.join(';'),
      '-map', '[amix_raw]',
      '-t', duration.toFixed(3),
      '-ar', '48000', '-ac', '2',
      '-c:a', 'pcm_f32le',
      preMixWav
    ]);

    let linearFilter = 'loudnorm=I=-14:TP=-1.5:LRA=11';
    try {
      const probeRes = spawnSync(
        ffmpeg,
        [
          '-hide_banner', '-nostats', '-y',
          ...(ffmpegThreads > 0 ? ['-threads', String(ffmpegThreads)] : []),
          '-i', preMixWav,
          '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json',
          '-f', 'null', '-'
        ],
        { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
      );
      const stderrTxt = probeRes.stderr || '';
      const jsonMatch = stderrTxt.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
      if (jsonMatch) {
        const m = JSON.parse(jsonMatch[0]);
        if (
          Number.isFinite(Number(m.input_i)) &&
          Number.isFinite(Number(m.input_tp)) &&
          Number.isFinite(Number(m.input_lra)) &&
          Number.isFinite(Number(m.input_thresh)) &&
          Number.isFinite(Number(m.target_offset))
        ) {
          linearFilter =
            `loudnorm=I=-14:TP=-1.5:LRA=11:linear=true` +
            `:measured_I=${m.input_i}:measured_TP=${m.input_tp}` +
            `:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}` +
            `:offset=${m.target_offset}`;
        }
      }
    } catch {
      /* fallback single-pass loudnorm */
    }

    try {
      runCmd(ffmpeg, [
        '-v', 'error', '-y',
        ...(ffmpegThreads > 0 ? ['-threads', String(ffmpegThreads)] : []),
        '-i', preMixWav,
        '-af', `${linearFilter},aresample=48000,alimiter=limit=0.88:level=disabled:attack=3:release=50`,
        '-t', duration.toFixed(3),
        '-ar', '48000', '-ac', '2',
        '-c:a', 'aac', '-b:a', '192k',
        outMasterM4a
      ]);
    } finally {
      try { fs.unlinkSync(preMixWav); } catch { /* ignore */ }
    }
    return outMasterM4a;
  }

  filters.push(
    `${mixRawExpr}${loudnormStep},aresample=48000,alimiter=limit=0.88:level=disabled:attack=3:release=50[aout]`
  );

  runCmd(ffmpeg, [
    '-v', 'error', '-y',
    ...(ffmpegThreads > 0 ? ['-threads', String(ffmpegThreads)] : []),
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[aout]',
    '-t', duration.toFixed(3),
    '-ar', '48000', '-ac', '2',
    '-c:a', 'aac', '-b:a', '192k',
    outMasterM4a
  ]);

  return outMasterM4a;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function writeEpisodePlayerHtml({ outputDir, baseName, title, durationSec, resolution, hasThumbnail = false }) {
  const playerFile = path.join(outputDir, baseName === 'preview' ? 'preview-player.html' : 'player.html');
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; padding: 24px 16px; }
    main { max-width: 1080px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0 0 6px; color: #f8fafc; }
    .meta { font-size: 13px; color: #94a3b8; margin-bottom: 16px; }
    video { max-width: 100%; max-height: 76vh; width: auto; margin: 0 auto; border-radius: 12px; background: #000; box-shadow: 0 12px 32px rgba(0,0,0,0.45); display: block; }
    .links { margin: 12px 0 24px; display: flex; gap: 12px; flex-wrap: wrap; font-size: 13px; }
    .links a { color: #fbbf24; text-decoration: none; border: 1px solid #334155; padding: 6px 12px; border-radius: 8px; background: #1e293b; }
    h2 { font-size: 15px; margin: 18px 0 10px; color: #cbd5e1; }
    img { width: 100%; border-radius: 10px; border: 1px solid #334155; display: block; }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">${escapeHtml(resolution)} · ${Number(durationSec).toFixed(2)}s · Hai Dang + H3 + I1 + L1 · -14 LUFS</div>
    <video controls preload="metadata" src="./${baseName}.mp4">
      <track kind="subtitles" srclang="vi" label="Tiếng Việt" src="./${baseName}.vtt" />
    </video>
    <div class="links">
      <a href="./${baseName}.mp4" download>Tải Video MP4</a>
      <a href="./${baseName}.srt" download>Tải Phụ đề .SRT</a>
      <a href="./${baseName}.vtt" download>Tải Phụ đề .VTT</a>
      ${hasThumbnail ? '<a href="./thumbnail.png" download>Tải Thumbnail YouTube</a>' : ''}
    </div>
    ${hasThumbnail ? '<h2>Thumbnail Dọc 9:16 Tự Động (1080×1920)</h2><img src="./thumbnail.png" alt="Poster Thumbnail 9:16" />' : ''}
    <h2>Contact Sheet Kiểm Tra Nhanh</h2>
    <img src="./${baseName}-contact-sheet.jpg" alt="Contact sheet" />
  </main>
</body>
</html>
`;
  fs.writeFileSync(playerFile, html, 'utf8');
  return playerFile;
}

function moveSegmentSafely(tmpMp4, cachedMp4) {
  try {
    fs.renameSync(tmpMp4, cachedMp4);
  } catch {
    fs.copyFileSync(tmpMp4, cachedMp4);
    try { fs.unlinkSync(tmpMp4); } catch { /* ignore */ }
  }
}

async function runShotWorkers(pendingJobs, totalShots, workerCount, { projectFile, maxSeconds, resourcePlan, onProgress }) {
  // Longest-Job-First: vẽ shot dài/nhiều lớp trước để tránh 1 worker gánh đuôi cuối một mình
  const queue = [...pendingJobs].sort((a, b) => (b.frameCount + b.shotIndex * 25) - (a.frameCount + a.shotIndex * 25));
  const selfUrl = new URL(import.meta.url);

  await Promise.all(
    Array.from({ length: workerCount }, async (_, i) => {
      const workerId = i + 1;
      const worker = new Worker(selfUrl, {
        execArgv: [],
        workerData: {
          kind: 'shot-worker',
          projectFile,
          maxSeconds,
          ffmpegThreads: resourcePlan.ffmpegThreads,
          priority: resourcePlan.priority
        }
      });
      try {
        while (queue.length > 0) {
          const job = queue.shift();
          onProgress?.({
            stage: 'shot-render',
            shotIndex: job.shotIndex + 1,
            totalShots,
            frames: job.frameCount,
            workerId
          });
          const replyPromise = new Promise((resolve, reject) => {
            const onMsg = msg => {
              cleanup();
              msg?.type === 'done' ? resolve() : reject(new Error(msg?.message || `Worker #${workerId} thất bại`));
            };
            const onErr = err => { cleanup(); reject(err); };
            const onExit = code => { cleanup(); reject(new Error(`Worker #${workerId} thoát bất thường (code ${code})`)); };
            const cleanup = () => {
              worker.off('message', onMsg);
              worker.off('error', onErr);
              worker.off('exit', onExit);
            };
            worker.on('message', onMsg);
            worker.on('error', onErr);
            worker.on('exit', onExit);
          });
          worker.postMessage(job);
          await replyPromise;
        }
      } finally {
        await worker.terminate().catch(() => {});
      }
    })
  );
}

/**
 * Render dự án thành video MP4 hoàn chỉnh (có cache từng shot + song song đa worker theo tải máy)
 */
export async function renderProjectVideo(project, { isPreview = false, maxSeconds, resourcePlan = null, onProgress } = {}) {
  const { ffmpeg } = getMediaBinaries();
  const { cacheDir, outputDir } = ensureProjectDirs(project.baseDir);
  const qaWarnings = inspectProjectQuality(project);
  if (qaWarnings.length > 0) {
    onProgress?.({ stage: 'qa-warnings', warnings: qaWarnings });
  }

  const effectivePlan = resourcePlan || resolveResourcePlan(
    mergeResourceSettings(loadGlobalResourceConfig(), project.resources, loadEnvResourceOverrides()),
    await sampleSystemTelemetry({ sampleMs: 80 })
  );
  applyProcessPriority(effectivePlan.priority);

  const targetDuration = project.rangeEnd;
  const totalFrames = Math.max(1, Math.round(targetDuration * project.fps));

  const shotFiles = [];
  const pendingJobs = [];
  let cachedShotsReused = 0;

  for (let idx = 0; idx < project.shots.length; idx++) {
    const shot = project.shots[idx];
    const segStartSec = shot.start;
    const isLast = idx === project.shots.length - 1;
    const segEndSec = isLast ? targetDuration : Math.min(shot.end, targetDuration);
    if (segEndSec <= segStartSec) continue;

    const startFrame = Math.round(segStartSec * project.fps);
    const endFrame = isLast ? totalFrames : Math.round(segEndSec * project.fps);
    const frameCount = Math.max(1, endFrame - startFrame);

    const cacheKey = getShotCacheKey(project, { ...shot, end: segEndSec });
    const cachedMp4 = path.join(cacheDir, `shot-${String(idx).padStart(3, '0')}-${cacheKey}.mp4`);

    let hit = false;
    if (fs.existsSync(cachedMp4) && fs.statSync(cachedMp4).size > 512) {
      try {
        const info = probeMedia(cachedMp4);
        if (info.streams?.some(s => s.codec_type === 'video')) hit = true;
      } catch {
        hit = false;
      }
    }

    if (hit) {
      cachedShotsReused++;
      onProgress?.({ stage: 'shot-cache-hit', shotIndex: idx + 1, totalShots: project.shots.length });
    } else {
      pendingJobs.push({
        shotIndex: idx,
        startFrame,
        frameCount,
        cachedMp4,
        tmpMp4: `${cachedMp4}.${process.pid}.s${idx}.tmp.mp4`
      });
    }

    shotFiles.push(cachedMp4);
  }

  const canUseWorkers = Boolean(project.file && fs.existsSync(project.file));
  const requestedWorkers = effectivePlan.workers || 1;
  const workersUsed = pendingJobs.length === 0
    ? 0
    : (canUseWorkers ? Math.min(requestedWorkers, pendingJobs.length) : 1);

  let sharedPainter = null;
  if (pendingJobs.length > 0) {
    if (workersUsed <= 1) {
      sharedPainter = await createProjectPainter(project);
      for (const job of pendingJobs) {
        onProgress?.({
          stage: 'shot-render',
          shotIndex: job.shotIndex + 1,
          totalShots: project.shots.length,
          frames: job.frameCount
        });
        await encodeSegmentFrames(
          project,
          sharedPainter,
          job.startFrame,
          job.frameCount,
          job.tmpMp4,
          { ffmpegThreads: effectivePlan.ffmpegThreads, priority: effectivePlan.priority }
        );
        moveSegmentSafely(job.tmpMp4, job.cachedMp4);
      }
    } else {
      await prepareProjectSketches(project);
      await runShotWorkers(pendingJobs, project.shots.length, workersUsed, {
        projectFile: project.file,
        maxSeconds,
        resourcePlan: effectivePlan,
        onProgress
      });
    }
  }

  const concatListFile = path.join(cacheDir, 'concat-list.txt');
  const concatLines = shotFiles
    .map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
    .join('\n');
  fs.writeFileSync(concatListFile, concatLines + '\n', 'utf8');

  const videoOnlyMp4 = path.join(cacheDir, `${isPreview ? 'preview' : 'film'}-video-only.mp4`);
  runCmd(ffmpeg, [
    '-v', 'error', '-y',
    '-f', 'concat', '-safe', '0',
    '-i', concatListFile,
    '-c', 'copy',
    videoOnlyMp4
  ]);

  onProgress?.({ stage: 'audio-mix' });
  const masterAudio = path.join(cacheDir, `${isPreview ? 'preview' : 'film'}-audio.m4a`);
  buildMasterAudioMix(project, targetDuration, cacheDir, masterAudio, { ffmpegThreads: effectivePlan.ffmpegThreads });

  const baseName = isPreview ? 'preview' : 'film';
  const finalMp4 = path.join(outputDir, `${baseName}.mp4`);
  runCmd(ffmpeg, [
    '-v', 'error', '-y',
    '-i', videoOnlyMp4,
    '-i', masterAudio,
    '-c:v', 'copy',
    '-c:a', 'copy',
    '-movflags', '+faststart',
    finalMp4
  ]);

  const activeCaptions = (project.captions || []).filter(c => c.start < targetDuration);
  const srtPath = path.join(outputDir, `${baseName}.srt`);
  const vttPath = path.join(outputDir, `${baseName}.vtt`);
  fs.writeFileSync(srtPath, exportSrt(activeCaptions), 'utf8');
  fs.writeFileSync(vttPath, exportVtt(activeCaptions), 'utf8');

  if (!sharedPainter) {
    sharedPainter = await createProjectPainter(project);
  }
  const contactSheetPath = path.join(outputDir, `${baseName}-contact-sheet.jpg`);
  generateContactSheet(project, sharedPainter, contactSheetPath);

  let thumbnailPath = null;
  if (!isPreview) {
    thumbnailPath = await generateEpisodeThumbnail(project, path.join(outputDir, 'thumbnail.png'));
  }

  const probeResult = probeMedia(finalMp4);
  const durationSec = Number(probeResult.format?.duration || targetDuration);
  const resolution = `${project.width}x${project.height}`;
  const playerHtmlPath = writeEpisodePlayerHtml({
    outputDir,
    baseName,
    title: project.title,
    durationSec,
    resolution,
    hasThumbnail: Boolean(thumbnailPath)
  });

  const report = {
    generatedAt: new Date().toISOString(),
    mode: isPreview ? 'preview' : 'full',
    encoder: supportsIntelQsv() ? 'h264_qsv (Intel Hardware)' : 'libx264 (CPU)',
    outputMp4: finalMp4,
    playerHtmlPath,
    srtPath,
    vttPath,
    contactSheetPath,
    ...(thumbnailPath ? { thumbnailPath } : {}),
    durationSec,
    resolution,
    fps: project.fps,
    shotsTotal: project.shots.length,
    cachedShotsReused,
    renderedShotsCount: pendingJobs.length,
    resources: {
      profile: effectivePlan.profile,
      workersRequested: requestedWorkers,
      workersUsed,
      ffmpegThreads: effectivePlan.ffmpegThreads,
      priority: effectivePlan.priority
    },
    qaWarnings
  };

  const reportPath = path.join(outputDir, `${baseName}-report.json`);
  saveJsonAtomic(reportPath, report);

  return report;
}

if (!isMainThread && workerData?.kind === 'shot-worker') {
  const ready = (async () => {
    const proj = loadAndValidateProject(workerData.projectFile, {
      maxSeconds: workerData.maxSeconds,
      requireAudio: true
    });
    const painter = await createProjectPainter(proj);
    return { proj, painter };
  })();

  parentPort.on('message', async job => {
    try {
      const { proj, painter } = await ready;
      await encodeSegmentFrames(proj, painter, job.startFrame, job.frameCount, job.tmpMp4, {
        ffmpegThreads: workerData.ffmpegThreads || 0,
        priority: workerData.priority || 'normal'
      });
      moveSegmentSafely(job.tmpMp4, job.cachedMp4);
      parentPort.postMessage({ type: 'done', shotIndex: job.shotIndex });
    } catch (err) {
      try { if (job?.tmpMp4 && fs.existsSync(job.tmpMp4)) fs.unlinkSync(job.tmpMp4); } catch { /* ignore */ }
      parentPort.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  });
}
