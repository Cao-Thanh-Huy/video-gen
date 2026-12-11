import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

/**
 * Kiểm tra chất lượng nhịp điệu hình ảnh & phụ đề Tiếng Việt
 */
export function inspectProjectQuality(project) {
  const warnings = [];

  if (project.voiceDuration > 0 && project.rangeEnd === project.totalDuration) {
    const lastShotEnd = project.shots.at(-1)?.end || 0;
    const diff = project.totalDuration - lastShotEnd;
    if (diff > 0.25) {
      warnings.push(
        `Các phân cảnh kết thúc tại ${lastShotEnd.toFixed(2)}s, sớm hơn âm thanh (${project.totalDuration.toFixed(2)}s) khoảng ${diff.toFixed(2)}s. Cảnh cuối sẽ được giữ nguyên tới hết tiếng.`
      );
    }
  }

  for (const [idx, shot] of project.shots.entries()) {
    const dur = shot.end - shot.start;
    const layers = shot.layers || [];
    const hasSketchMotion = layers.some(
      l =>
        l.type === 'sketch_image' ||
        l.type === 'live_candlestick' ||
        l.type === 'live_equity' ||
        l.type === 'trade_grid_100' ||
        l.type === 'rolling_counter' ||
        l.type === 'stamp_verdict' ||
        l.type === 'highlighter' ||
        l.type === 'compare_panel' ||
        l.type === 'step_card' ||
        l.type === 'bot_mascot' ||
        l.type === 'r_meter' ||
        l.type === 'mystery_hook' ||
        l.handWrite
    );
    const hasKeyframes = layers.some(l => (l.keys && l.keys.length > 1) || (l.enter && l.enter !== 'none'));
    const hasCameraMove = (shot.camera?.keys?.length || 0) > 1 || Boolean(shot.boardZone);

    if (dur > 3.0 && !hasSketchMotion && !hasKeyframes && !hasCameraMove) {
      warnings.push(
        `Shot #${idx + 1} (${shot.start.toFixed(1)}s–${shot.end.toFixed(1)}s) kéo dài ${dur.toFixed(1)}s nhưng không có nét vẽ động hoặc chuyển động camera. Nên thêm sketch_image, handWrite hoặc keyframe để giữ chân người xem!`
      );
    }
  }

  for (const [idx, cue] of (project.captions || []).entries()) {
    const syllableCount = cue.text.trim().split(/\s+/).length;
    const maxRecommended = project.plane.isPortrait ? 9 : (project.plane.isCompactVertical ? 12 : 16);
    const ratioLabel = project.plane.isPortrait
      ? '9:16 dọc'
      : (project.plane.isFeed45 ? '4:5 dọc' : (project.plane.isSquare ? '1:1 vuông' : '16:9 ngang'));
    if (syllableCount > maxRecommended) {
      warnings.push(
        `Phụ đề #${idx + 1} ("${cue.text.slice(0, 35)}...") có ${syllableCount} âm tiết — hơi dài cho khung ${ratioLabel} (khuyên dùng <= ${maxRecommended} âm tiết/nhịp).`
      );
    }
  }

  return warnings;
}

/**
 * Xuất bảng ảnh Contact Sheet (gồm các khung hình tiêu biểu của từng shot) bằng Canvas nội bộ
 */
export function generateContactSheet(project, paintFrame, outputPath) {
  const frac = 0.86;
  const sampleTimes = project.shots.map(s =>
    Number((s.start + (Math.min(s.end, project.rangeEnd) - s.start) * frac).toFixed(2))
  );
  const cols = project.plane.isPortrait ? 4 : 3;
  const thumbW = project.plane.isPortrait ? 270 : (project.plane.isCompactVertical ? 340 : 400);
  const thumbH = Math.round((thumbW * project.height) / project.width);
  const pad = 16;
  const rows = Math.max(1, Math.ceil(sampleTimes.length / cols));
  const sheetW = cols * thumbW + (cols + 1) * pad;
  const sheetH = rows * thumbH + (rows + 1) * pad;

  const sheetCanvas = createCanvas(sheetW, sheetH);
  const ctx = sheetCanvas.getContext('2d');
  ctx.fillStyle = '#18181C';
  ctx.fillRect(0, 0, sheetW, sheetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (let i = 0; i < sampleTimes.length; i++) {
    const frameCanvas = paintFrame(sampleTimes[i]);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = pad + col * (thumbW + pad);
    const top = pad + row * (thumbH + pad);
    ctx.drawImage(frameCanvas, left, top, thumbW, thumbH);
  }

  fs.writeFileSync(outputPath, sheetCanvas.toBuffer('image/jpeg', 88));
  return outputPath;
}
