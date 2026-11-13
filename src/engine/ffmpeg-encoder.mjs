import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { ASSETS_DIR, getMediaBinaries, supportsIntelQsv, probeMedia, runCmd } from '../core/config.mjs';
import { resolveAssetPath } from '../core/schema.mjs';
import { getShotCacheKey, ensureProjectDirs, saveJsonAtomic } from '../core/cache.mjs';
import { inspectProjectQuality, generateContactSheet } from '../core/qa.mjs';
import { createProjectPainter } from './canvas-renderer.mjs';
import {
  synthesizeProceduralSfxWav,
  synthesizeWarmBgmWav,
  synthesizeAcousticGentleBgmWav,
  synthesizeLofiBeatBgmWav
} from './audio-sfx.mjs';
import { exportSrt, exportVtt } from './captions.mjs';

export const TRADING_SFX_MAP = Object.freeze({
  'tp-kaching': 'sfx/trading/tp1-cash-register-kaching.mp3',
  'tp-chime': 'sfx/trading/tp2-fintech-crystal-chime.mp3',
  'tp-fanfare': 'sfx/trading/tp3-victory-brass-fanfare.mp3',
  'tp-bot': 'sfx/trading/tp4-mt5-target-coin.mp3',
  'sl-shield': 'sfx/trading/sl1-stoic-shield-stop.mp3',
  'sl-strings': 'sfx/trading/sl2-sad-strings-trio.mp3',
  'sl-trombone': 'sfx/trading/sl3-wah-wah-trombone.mp3',
  'sl-alert': 'sfx/trading/sl4-mt5-stoploss-alert.mp3'
});

function buildVideoCodecArgs() {
  if (supportsIntelQsv()) {
    return ['-c:v', 'h264_qsv', '-global_quality', '21', '-pix_fmt', 'nv12'];
  }
  return ['-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p'];
}

/**
 * Mã hóa một phân đoạn khung hình từ Canvas RGBA sang MP4 qua pipe
 */
async function encodeSegmentFrames(project, paintFrame, startFrame, frameCount, outMp4) {
  const { ffmpeg } = getMediaBinaries();
  const args = [
    '-v', 'error', '-y',
    '-f', 'rawvideo',
    '-pixel_format', 'rgba',
    '-video_size', `${project.width}x${project.height}`,
    '-framerate', String(project.fps),
    '-i', 'pipe:0',
    '-an',
    ...buildVideoCodecArgs(),
    outMp4
  ];

  const child = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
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
 * Trộn toàn bộ âm thanh (Giọng đọc Tiếng Việt + Procedural SFX + File SFX + Nhạc nền Auto-Ducking + Loudnorm -14 LUFS)
 */
function buildMasterAudioMix(project, duration, cacheDir, outMasterM4a) {
  const { ffmpeg } = getMediaBinaries();
  const sfxWav = path.join(cacheDir, 'procedural-sfx.wav');
  const activeSfx = (project.sfx || []).filter(s => s.time < duration);
  synthesizeProceduralSfxWav(activeSfx, duration, sfxWav);

  const inputs = [];
  const filters = [];
  const mixNodes = [];

  // Input 0: Giọng đọc chính + Studio Podcast Mastering (tăng độ trầm ấm, khử chói vocoder, nén đều)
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

  // Input tiếp theo: Procedural SFX
  const sfxIdx = inputs.filter(x => x === '-i').length;
  inputs.push('-i', sfxWav);
  filters.push(`[${sfxIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${duration.toFixed(3)}[psfx]`);
  mixNodes.push('[psfx]');

  // Các file SFX rời tùy chọn & Preset Âm thanh Trading (Chốt lời TP / Cắt lỗ SL)
  const fileSfxList = activeSfx.filter(s => (s.kind === 'file' && s.path) || TRADING_SFX_MAP[s.kind]);
  fileSfxList.forEach((item, idx) => {
    let p;
    if (item.kind === 'file') {
      p = resolveAssetPath(project.baseDir, item.path);
    } else {
      const candidate = path.join(ASSETS_DIR, TRADING_SFX_MAP[item.kind]);
      if (!fs.existsSync(candidate)) return;
      p = candidate;
    }
    const inIdx = inputs.filter(x => x === '-i').length;
    inputs.push('-i', p);
    const dMs = Math.round(item.time * 1000);
    const g = (item.gain ?? 0.45).toFixed(3);
    filters.push(
      `[${inIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${g},${dMs > 0 ? `adelay=${dMs}|${dMs},` : ''}apad,atrim=0:${duration.toFixed(3)}[fsfx${idx}]`
    );
    mixNodes.push(`[fsfx${idx}]`);
  });

  // Nhạc nền (BGM file rời, Procedural Piano Ấm, Guitar Acoustic, hoặc Lo-fi Chill) + Auto-Ducking
  const hasBgm = Boolean(
    project.bgm &&
    project.bgm.procedural !== 'none' &&
    (project.bgm.path || ['warm-pad', 'acoustic-gentle', 'lofi-beat'].includes(project.bgm.procedural))
  );
  if (hasBgm) {
    let bgmFile;
    if (project.bgm.path) {
      bgmFile = resolveAssetPath(project.baseDir, project.bgm.path);
    } else if (project.bgm.procedural === 'acoustic-gentle') {
      bgmFile = path.join(cacheDir, 'acoustic-gentle-bgm.wav');
      synthesizeAcousticGentleBgmWav(duration + 0.5, bgmFile);
    } else if (project.bgm.procedural === 'lofi-beat') {
      bgmFile = path.join(cacheDir, 'lofi-beat-bgm.wav');
      synthesizeLofiBeatBgmWav(duration + 0.5, bgmFile);
    } else {
      bgmFile = path.join(cacheDir, 'warm-bgm.wav');
      synthesizeWarmBgmWav(duration + 0.5, bgmFile);
    }
    const inIdx = inputs.filter(x => x === '-i').length;
    inputs.push('-stream_loop', '-1', '-i', bgmFile);
    const bgmGain = (project.bgm.gain ?? 0.42).toFixed(3);
    filters.push(
      `[${inIdx}:a]atrim=0:${duration.toFixed(3)},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${bgmGain},afade=t=in:st=0:d=0.45,afade=t=out:st=${Math.max(0, duration - 0.75).toFixed(2)}:d=0.75[bgm_raw]`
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

  // Tương thích mọi phiên bản FFmpeg (4.x -> 9.x): bù hệ số chia 1/N mặc định của amix và giới hạn đỉnh an toàn
  filters.push(
    `${mixNodes.join('')}amix=inputs=${mixNodes.length}:duration=first:dropout_transition=0,volume=${mixNodes.length},alimiter=limit=0.95[aout]`
  );

  runCmd(ffmpeg, [
    '-v', 'error', '-y',
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[aout]',
    '-t', duration.toFixed(3),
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

function writeEpisodePlayerHtml({ outputDir, baseName, title, durationSec, resolution }) {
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
    video { width: 100%; border-radius: 12px; background: #000; box-shadow: 0 12px 32px rgba(0,0,0,0.45); display: block; }
    .links { margin: 12px 0 24px; display: flex; gap: 12px; flex-wrap: wrap; font-size: 13px; }
    .links a { color: #fbbf24; text-decoration: none; border: 1px solid #334155; padding: 6px 12px; border-radius: 8px; background: #1e293b; }
    h2 { font-size: 15px; margin: 0 0 10px; color: #cbd5e1; }
    img { width: 100%; border-radius: 10px; border: 1px solid #334155; display: block; }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">${escapeHtml(resolution)} · ${Number(durationSec).toFixed(2)}s · Hai Dang + H3 + I1 + L1</div>
    <video controls preload="metadata" src="./${baseName}.mp4">
      <track kind="subtitles" srclang="vi" label="Tiếng Việt" src="./${baseName}.vtt" />
    </video>
    <div class="links">
      <a href="./${baseName}.mp4" download>Tải Video MP4</a>
      <a href="./${baseName}.srt" download>Tải Phụ đề .SRT</a>
      <a href="./${baseName}.vtt" download>Tải Phụ đề .VTT</a>
    </div>
    <h2>Contact Sheet Kiểm Tra Nhanh</h2>
    <img src="./${baseName}-contact-sheet.jpg" alt="Contact sheet" />
  </main>
</body>
</html>
`;
  fs.writeFileSync(playerFile, html, 'utf8');
  return playerFile;
}

/**
 * Render dự án thành video MP4 hoàn chỉnh (có cache từng shot siêu tốc)
 */
export async function renderProjectVideo(project, { isPreview = false, onProgress } = {}) {
  const { ffmpeg } = getMediaBinaries();
  const { cacheDir, outputDir } = ensureProjectDirs(project.baseDir);
  const qaReport = inspectProjectQuality(project);

  const painter = await createProjectPainter(project);
  const targetDuration = project.rangeEnd;
  const totalFrames = Math.max(1, Math.round(targetDuration * project.fps));

  // Chia khoảng frame theo từng shot để cache độc lập
  const shotFiles = [];
  let cachedShotsReused = 0;
  let renderedShotsCount = 0;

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
      renderedShotsCount++;
      onProgress?.({ stage: 'shot-render', shotIndex: idx + 1, totalShots: project.shots.length, frames: frameCount });
      const tmpMp4 = `${cachedMp4}.${process.pid}.tmp.mp4`;
      await encodeSegmentFrames(project, painter, startFrame, frameCount, tmpMp4);
      fs.renameSync(tmpMp4, cachedMp4);
    }

    shotFiles.push(cachedMp4);
  }

  // Ghép nối các shot MP4 lại bằng FFmpeg concat demuxer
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

  // Trộn âm thanh Master
  onProgress?.({ stage: 'audio-mix' });
  const masterAudio = path.join(cacheDir, `${isPreview ? 'preview' : 'film'}-audio.m4a`);
  buildMasterAudioMix(project, targetDuration, cacheDir, masterAudio);

  // Xuất file MP4 cuối cùng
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

  // Xuất phụ đề rời UTF-8 Tiếng Việt (.srt & .vtt)
  const activeCaptions = (project.captions || []).filter(c => c.start < targetDuration);
  const srtPath = path.join(outputDir, `${baseName}.srt`);
  const vttPath = path.join(outputDir, `${baseName}.vtt`);
  fs.writeFileSync(srtPath, exportSrt(activeCaptions), 'utf8');
  fs.writeFileSync(vttPath, exportVtt(activeCaptions), 'utf8');

  // Xuất Contact Sheet kiểm duyệt nhanh
  const contactSheetPath = path.join(outputDir, `${baseName}-contact-sheet.jpg`);
  await generateContactSheet(
    project,
    async t => painter(t).toBuffer('image/png'),
    contactSheetPath
  );

  const probeResult = probeMedia(finalMp4);
  const durationSec = Number(probeResult.format?.duration || targetDuration);
  const resolution = `${project.width}x${project.height}`;
  const playerHtmlPath = writeEpisodePlayerHtml({
    outputDir,
    baseName,
    title: project.title,
    durationSec,
    resolution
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
    durationSec,
    resolution,
    fps: project.fps,
    shotsTotal: project.shots.length,
    cachedShotsReused,
    renderedShotsCount,
    qaWarnings: qaReport.warnings
  };

  const reportPath = path.join(outputDir, `${baseName}-report.json`);
  saveJsonAtomic(reportPath, report);

  return report;
}
