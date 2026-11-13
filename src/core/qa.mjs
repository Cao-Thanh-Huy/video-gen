import sharp from 'sharp';
import { walkLayerTree } from './schema.mjs';

/**
 * Kiểm tra chất lượng nhịp điệu hình ảnh & phụ đề Tiếng Việt
 */
export function inspectProjectQuality(project) {
  const warnings = [];
  const errors = [];

  // 1. Kiểm tra độ phủ shots so với giọng đọc
  if (project.voiceDuration > 0 && project.rangeEnd === project.totalDuration) {
    const lastShotEnd = project.shots.at(-1)?.end || 0;
    const diff = project.totalDuration - lastShotEnd;
    if (diff > 0.25) {
      warnings.push(
        `Các phân cảnh kết thúc tại ${lastShotEnd.toFixed(2)}s, sớm hơn âm thanh (${project.totalDuration.toFixed(2)}s) khoảng ${diff.toFixed(2)}s. Cảnh cuối sẽ được giữ nguyên tới hết tiếng.`
      );
    }
  }

  // 2. Kiểm tra quy tắc 2.5s chuyển động (Retention Gate kế thừa từ repo gốc)
  for (const [idx, shot] of project.shots.entries()) {
    const dur = shot.end - shot.start;
    const layers = [...walkLayerTree(shot.layers)];
    const hasSketchMotion = layers.some(l => l.type === 'sketch_image' || l.handWrite);
    const hasKeyframes = layers.some(l => (l.keys && l.keys.length > 1) || l.typewriter);
    const hasCameraMove = (shot.camera?.keys?.length || 0) > 1 || Boolean(shot.boardZone);

    if (dur > 3.0 && !hasSketchMotion && !hasKeyframes && !hasCameraMove) {
      warnings.push(
        `Shot #${idx + 1} (${shot.start.toFixed(1)}s–${shot.end.toFixed(1)}s) kéo dài ${dur.toFixed(1)}s nhưng không có nét vẽ động hoặc chuyển động camera. Nên thêm sketch_image, handWrite hoặc keyframe để giữ chân người xem!`
      );
    }
  }

  // 3. Kiểm tra độ dài câu phụ đề Tiếng Việt
  for (const [idx, cue] of (project.captions || []).entries()) {
    const syllableCount = cue.text.trim().split(/\s+/).length;
    const maxRecommended = project.plane.isPortrait ? 9 : 16;
    if (syllableCount > maxRecommended) {
      warnings.push(
        `Phụ đề #${idx + 1} ("${cue.text.slice(0, 35)}...") có ${syllableCount} âm tiết — hơi dài cho khung ${project.plane.isPortrait ? '9:16 dọc' : '16:9 ngang'} (khuyên dùng <= ${maxRecommended} âm tiết/nhịp).`
      );
    }
  }

  return { ok: errors.length === 0, warnings, errors };
}

/**
 * Xuất bảng ảnh Contact Sheet (gồm các khung hình tiêu biểu của từng shot) để duyệt nhanh trong 3 giây
 */
export async function generateContactSheet(project, renderFramePngBuffer, outputPath) {
  const frac = project.mode === 'whiteboard' ? 0.86 : 0.5;
  const sampleTimes = project.shots.map(s =>
    Number((s.start + (Math.min(s.end, project.rangeEnd) - s.start) * frac).toFixed(2))
  );
  const cols = project.plane.isPortrait ? 4 : 3;
  const thumbW = project.plane.isPortrait ? 270 : 400;
  const thumbH = Math.round((thumbW * project.height) / project.width);
  const pad = 16;
  const rows = Math.max(1, Math.ceil(sampleTimes.length / cols));
  const sheetW = cols * thumbW + (cols + 1) * pad;
  const sheetH = rows * thumbH + (rows + 1) * pad;

  const composites = [];
  for (let i = 0; i < sampleTimes.length; i++) {
    const t = sampleTimes[i];
    const pngBuf = await renderFramePngBuffer(t);
    const resized = await sharp(pngBuf).resize(thumbW, thumbH).png().toBuffer();
    const col = i % cols;
    const row = Math.floor(i / cols);
    composites.push({
      input: resized,
      left: pad + col * (thumbW + pad),
      top: pad + row * (thumbH + pad)
    });
  }

  await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 3,
      background: { r: 24, g: 24, b: 28 }
    }
  })
    .composite(composites)
    .jpeg({ quality: 88 })
    .toFile(outputPath);

  return outputPath;
}
