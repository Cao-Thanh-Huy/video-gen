import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ASSETS_DIR } from './config.mjs';

export function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function hashFile(filePath) {
  return sha256(fs.readFileSync(filePath));
}

/**
 * Ghi file JSON an toàn trên Windows NTFS (tránh lỗi EPERM do Windows Defender lock ngắn)
 */
export function saveJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const content = JSON.stringify(data, null, 2) + '\n';
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Fallback trên Windows nếu đích đang bị giữ handle đọc ngắn
    fs.copyFileSync(tmpPath, filePath);
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
  }
}

function collectShotAssetFingerprints(baseDir, layers) {
  const fps = [];
  const walk = list => {
    for (const l of list || []) {
      if ((l.type === 'image' || l.type === 'sketch_image') && l.path) {
        const p = l.path.startsWith('@assets/')
          ? path.resolve(ASSETS_DIR, l.path.slice(8))
          : path.resolve(baseDir || process.cwd(), l.path);
        if (fs.existsSync(p)) {
          const st = fs.statSync(p);
          fps.push(`${l.path}:${st.size}:${Math.round(st.mtimeMs)}`);
        }
      }
      if (l.type === 'group' && Array.isArray(l.children)) walk(l.children);
    }
  };
  walk(layers);
  return fps;
}

function collectHandAssetFingerprint(handConfig) {
  const style = handConfig?.style || 'illustrated';
  if (style === 'none' || style === 'legacy-vector') return `${style}:none`;
  const handPath = path.join(ASSETS_DIR, 'hands', `hand-${style}.png`);
  if (!fs.existsSync(handPath)) return `${style}:missing`;
  const st = fs.statSync(handPath);
  return `${style}:${st.size}:${Math.round(st.mtimeMs)}`;
}

export function getShotCacheKey(project, shot, engineVersion = 'v3.0.0-mt5-whiteboard') {
  const includeCaptions = (project.captionConfig?.mode || 'none') !== 'none';
  const overlappingCaptions = includeCaptions
    ? (project.captions || []).filter(c => c.end > shot.start && c.start < shot.end)
    : undefined;
  const shotIndex = (project.shots || []).findIndex(s =>
    s === shot || (shot.id && s.id === shot.id) || (Math.abs(s.start - shot.start) < 0.001)
  );
  const priorZones =
    project.mode === 'whiteboard' && shotIndex > 0
      ? project.shots.slice(0, shotIndex).map(s => ({
          id: s.id,
          start: s.start,
          end: s.end,
          boardZone: s.boardZone,
          connectorFromPrev: s.connectorFromPrev,
          layers: s.layers,
          assets: collectShotAssetFingerprints(project.baseDir, s.layers)
        }))
      : undefined;
  const payload = {
    engineVersion,
    mode: project.mode || 'standard',
    width: project.width,
    height: project.height,
    fps: project.fps,
    style: project.style,
    theme: project.theme,
    handConfig: project.handConfig,
    handAsset: collectHandAssetFingerprint(project.handConfig),
    captionConfig: project.captionConfig,
    shot,
    shotAssets: collectShotAssetFingerprints(project.baseDir, shot.layers),
    priorZones,
    overlappingCaptions
  };
  return sha256(JSON.stringify(payload)).slice(0, 24);
}

export function ensureProjectDirs(baseDir) {
  const cacheDir = path.join(baseDir, '.cache', 'shots');
  const outputDir = path.join(baseDir, 'output');
  const audioDir = path.join(baseDir, 'audio');
  const imagesDir = path.join(baseDir, 'images');
  for (const d of [cacheDir, outputDir, audioDir, imagesDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  return { cacheDir, outputDir, audioDir, imagesDir };
}
