import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const STUDIO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ASSETS_DIR = path.join(STUDIO_ROOT, 'assets');
export const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
export const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
export const DATA_DIR = path.join(STUDIO_ROOT, 'data');
export const DEFAULT_LEDGER_PATH = path.join(DATA_DIR, 'ledger-100.json');

// Nạp biến môi trường từ .env nếu có
const envPath = path.join(STUDIO_ROOT, '.env');
if (fs.existsSync(envPath)) {
  try { process.loadEnvFile(envPath); } catch { /* ignore */ }
}

/**
 * Chuẩn hóa đường dẫn an toàn trên Windows (hỗ trợ cả C:\ và c:\)
 */
export function normalizeWinPath(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.replace(/^[a-z]:/, m => m.toUpperCase()) : resolved;
}

export function isSubPath(parentDir, childPath) {
  const parent = normalizeWinPath(parentDir);
  const child = normalizeWinPath(childPath);
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Bộ Font chữ Tiếng Việt đóng gói sẵn trong assets/fonts
 */
export const FONT_CATALOG = Object.freeze({
  sansBold: { family: 'StickmanSansBold', file: 'BeVietnamPro-Bold.ttf' },
  sans: { family: 'StickmanSans', file: 'BeVietnamPro-SemiBold.ttf' },
  hand: { family: 'StickmanHand', file: 'PlaypenSans.ttf' }
});

export function resolveFontFile(role) {
  const entry = FONT_CATALOG[role] || FONT_CATALOG.sansBold;
  const fontPath = path.join(FONTS_DIR, entry.file);
  if (fs.existsSync(fontPath) && fs.statSync(fontPath).size > 4000) {
    return { family: entry.family, path: fontPath };
  }
  throw new Error(`Thiếu file font '${entry.file}' cho '${role}' trong ${FONTS_DIR}`);
}

let cachedBins = null;

function findInWinGet(exeName) {
  if (process.platform !== 'win32') return null;
  const localAppData = process.env.LOCALAPPDATA;
  const directRoots = [
    localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links') : null,
    'C:\\ffmpeg\\bin',
    'C:\\Program Files\\ffmpeg\\bin'
  ].filter(Boolean);

  for (const root of directRoots) {
    const candidate = path.join(root, exeName);
    if (fs.existsSync(candidate)) return candidate;
  }

  const pkgRoot = localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Packages') : null;
  if (pkgRoot && fs.existsSync(pkgRoot)) {
    try {
      const hits = fs.globSync(`**/${exeName}`, { cwd: pkgRoot });
      if (hits.length) return path.join(pkgRoot, hits[0]);
    } catch { /* ignore */ }
  }
  return null;
}

function resolveExecutable(envVar, baseName) {
  const exe = process.platform === 'win32' ? `${baseName}.exe` : baseName;
  if (process.env[envVar] && fs.existsSync(process.env[envVar])) {
    return path.resolve(process.env[envVar]);
  }
  const check = spawnSync(baseName, ['-version'], { encoding: 'utf8', windowsHide: true });
  if (!check.error && check.status === 0) return baseName;

  return findInWinGet(exe) || baseName;
}

export function getMediaBinaries() {
  if (cachedBins) return cachedBins;
  cachedBins = {
    ffmpeg: resolveExecutable('FFMPEG_PATH', 'ffmpeg'),
    ffprobe: resolveExecutable('FFPROBE_PATH', 'ffprobe')
  };
  return cachedBins;
}

let cachedPython = null;

/**
 * Tự động tìm Python (ưu tiên PYTHON_PATH -> .venv/venv nội bộ -> python/python3 trong PATH)
 */
export function getPythonBinary() {
  if (cachedPython) return cachedPython;
  if (process.env.PYTHON_PATH && fs.existsSync(process.env.PYTHON_PATH)) {
    cachedPython = path.resolve(process.env.PYTHON_PATH);
    return cachedPython;
  }
  const venvDirs = ['.venv', 'venv'];
  for (const dir of venvDirs) {
    const candidate = process.platform === 'win32'
      ? path.join(STUDIO_ROOT, dir, 'Scripts', 'python.exe')
      : path.join(STUDIO_ROOT, dir, 'bin', 'python');
    if (fs.existsSync(candidate)) {
      cachedPython = candidate;
      return cachedPython;
    }
  }
  for (const cmd of ['python', 'python3']) {
    const res = spawnSync(cmd, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (!res.error && res.status === 0) {
      cachedPython = cmd;
      return cachedPython;
    }
  }
  cachedPython = 'python';
  return cachedPython;
}

let cachedQsv = null;

/**
 * Kiểm tra phần cứng Intel QuickSync (h264_qsv) có hoạt động thực sự trên Windows hay không
 */
export function supportsIntelQsv() {
  if (cachedQsv !== null) return cachedQsv;
  const pref = (process.env.FFMPEG_ENCODER || 'auto').toLowerCase();
  if (pref === 'libx264') {
    cachedQsv = false;
    return false;
  }
  const { ffmpeg } = getMediaBinaries();
  const res = spawnSync(
    ffmpeg,
    ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=128x128:d=0.1', '-c:v', 'h264_qsv', '-f', 'null', '-'],
    { encoding: 'utf8', timeout: 4000, windowsHide: true }
  );
  cachedQsv = !res.error && res.status === 0;
  return cachedQsv;
}

export function runCmd(exe, args, { maxBuffer = 16 * 1024 * 1024 } = {}) {
  const res = spawnSync(exe, args, { encoding: 'utf8', maxBuffer, windowsHide: true });
  if (res.error || res.status !== 0) {
    throw new Error(`${path.basename(exe)} thất bại: ${res.error?.message || res.stderr?.slice(-2000)}`);
  }
  return res.stdout;
}

export function probeMedia(filePath) {
  const { ffprobe } = getMediaBinaries();
  const out = runCmd(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath]);
  return JSON.parse(out);
}
