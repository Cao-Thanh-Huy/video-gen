import fs from 'node:fs';
import path from 'node:path';
import { getMediaBinaries, probeMedia, runCmd } from '../core/config.mjs';

/**
 * Tạo nhanh bản video 9:16 (1080x1920) từ bản gốc 4:5 (1080x1350) cho Facebook Reels
 * bằng cách đặt khung 4:5 vào trung tâm nền Midnight Capital (#070B13), copy nguyên âm thanh (~3 giây, 1 luồng eco).
 */
export function ensureReels9x16Video(mp4Path, { force = false, bgColor = '0x070B13' } = {}) {
  if (!fs.existsSync(mp4Path)) {
    throw new Error(`Không tìm thấy file video nguồn: ${mp4Path}`);
  }

  const info = probeMedia(mp4Path);
  const vStream = info.streams?.find(s => s.codec_type === 'video');
  const width = Number(vStream?.width || 0);
  const height = Number(vStream?.height || 0);

  // Đã đúng 9:16 rồi thì dùng thẳng
  if (width > 0 && height > 0 && Math.abs(width / height - 9 / 16) < 0.02) {
    return { path: mp4Path, generated: false, width, height };
  }

  const outPath = path.join(path.dirname(mp4Path), 'film-reels-9x16.mp4');
  if (!force && fs.existsSync(outPath)) {
    const srcStat = fs.statSync(mp4Path);
    const outStat = fs.statSync(outPath);
    if (outStat.mtimeMs >= srcStat.mtimeMs && outStat.size > 10000) {
      return { path: outPath, generated: false, width: 1080, height: 1920 };
    }
  }

  const { ffmpeg } = getMediaBinaries();
  const vf = `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=${bgColor},format=yuv420p`;

  runCmd(ffmpeg, [
    '-y',
    '-threads', '1',
    '-i', mp4Path,
    '-vf', vf,
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '19',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-colorspace', 'bt709',
    '-c:a', 'copy',
    '-movflags', '+faststart',
    outPath
  ]);

  return { path: outPath, generated: true, width: 1080, height: 1920 };
}
