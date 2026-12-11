import { FONT_CATALOG } from '../core/config.mjs';
import { applyEasing, clamp, lerp } from './motion-fx.mjs';

/**
 * Hiệu ứng chuyển cảnh Bảng Trắng mượt mà (Paper Slide + Accent Ink Ribbon + Chapter Flash)
 * Hoàn toàn tất định theo localTime của shot — tương thích 100% đa worker.
 */
export function drawSceneTransitionOverlay(ctx, plane, shot, shotIdx, localTime, theme) {
  if (!shot || shotIdx <= 0) return;
  const dur = 0.52;
  if (localTime < 0 || localTime > dur) return;

  const u = clamp(localTime / dur, 0, 1);
  const accent = shot.chapterAccent || theme?.accent || '#D9381E';
  const w = plane.width;
  const h = plane.height;

  // 1. Dải ruy-băng mực chéo quét nhanh qua màn hình (tạo cảm giác chuyển trang bảng trắng sắc nét)
  const sweep = applyEasing(u, 'out');
  const leadX = lerp(-w * 0.28, w * 1.28, sweep);
  const trailWidth = lerp(w * 0.34, 0, Math.pow(u, 1.35));
  const slant = 95;

  if (trailWidth > 2) {
    ctx.save();
    // Lớp giấy bảng trắng phía trước
    ctx.fillStyle = theme?.background || '#FAF8F3';
    ctx.globalAlpha = clamp((1 - u) * 1.4, 0, 0.92);
    ctx.beginPath();
    ctx.moveTo(leadX, 0);
    ctx.lineTo(leadX + trailWidth, 0);
    ctx.lineTo(leadX + trailWidth - slant, h);
    ctx.lineTo(leadX - slant, h);
    ctx.closePath();
    ctx.fill();

    // Viền mực nhấn sắc nét ở mép cắt
    ctx.strokeStyle = accent;
    ctx.globalAlpha = clamp((1 - u) * 1.5, 0, 0.95);
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(leadX, 0);
    ctx.lineTo(leadX - slant, h);
    ctx.stroke();

    // Đường highlight mảnh song song
    ctx.strokeStyle = theme?.highlight || 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(leadX + 14, 0);
    ctx.lineTo(leadX + 14 - slant, h);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Thẻ chương nổi nhanh ở giữa phía trên trong 0.48s chuyển cảnh
  if (shot.chapterBadge && u < 0.95) {
    const popU = u < 0.35 ? applyEasing(u / 0.35, 'out-back') : 1;
    const fadeOut = u > 0.65 ? clamp((0.95 - u) / 0.30, 0, 1) : 1;
    ctx.save();
    ctx.globalAlpha = fadeOut;
    ctx.translate(w / 2, h * 0.46);
    ctx.scale(popU, popU);

    ctx.font = `700 ${plane.isPortrait ? 40 : (plane.isCompactVertical ? 36 : 32)}px "${FONT_CATALOG.sansBold.family}"`;
    const tw = ctx.measureText(shot.chapterBadge).width;
    const bw = tw + 68;
    const bh = plane.isPortrait ? 78 : (plane.isCompactVertical ? 72 : 64);

    ctx.fillStyle = accent;
    ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shot.chapterBadge, 0, 1);
    ctx.restore();
  }
}
