import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
export const STUDIO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ASSETS_DIR = path.join(STUDIO_ROOT, 'assets');
export const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
export const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');

// Nạp biến môi trường từ .env nếu có
const envPath = path.join(STUDIO_ROOT, '.env');
if (fs.existsSync(envPath)) {
  if (typeof process.loadEnvFile === 'function') {
    try { process.loadEnvFile(envPath); } catch { /* ignore */ }
  } else {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx > 0) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
        if (!(key in process.env)) process.env[key] = val;
      }
    }
  }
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
 * Danh sách giọng đọc Tiếng Việt chuẩn (Microsoft Neural TTS)
 */
export const VI_VOICE_PRESETS = Object.freeze({
  'nam-tram': {
    id: 'vi-VN-NamMinhNeural',
    locale: 'vi-VN',
    rate: '-2%',
    pitch: '-3Hz',
    gender: 'Nam',
    desc: 'Giọng nam Podcast trầm ấm, điềm tĩnh, ngắt nhịp sâu (Khuyên dùng mặc định)'
  },
  'nam-minh': {
    id: 'vi-VN-NamMinhNeural',
    locale: 'vi-VN',
    rate: '+0%',
    pitch: '-2Hz',
    gender: 'Nam',
    desc: 'Giọng nam rõ chữ, nhịp vừa phải cho video giải thích kiến thức'
  },
  'hoai-my': {
    id: 'vi-VN-HoaiMyNeural',
    locale: 'vi-VN',
    rate: '-2%',
    pitch: '-1Hz',
    gender: 'Nữ',
    desc: 'Giọng nữ tự nhiên, dịu dàng cho kể chuyện, đời sống, chữa lành'
  },
  'andrew-vi': {
    id: 'en-US-AndrewMultilingualNeural',
    locale: 'vi-VN',
    rate: '-2%',
    pitch: '-2Hz',
    gender: 'Nam (Multilingual)',
    desc: 'Giọng nam đa ngôn ngữ dày ấm hiện đại, đọc cực mượt thuật ngữ tiếng Anh xen Tiếng Việt'
  },
  'ava-vi': {
    id: 'en-US-AvaMultilingualNeural',
    locale: 'vi-VN',
    rate: '-2%',
    pitch: '+0Hz',
    gender: 'Nữ (Multilingual)',
    desc: 'Giọng nữ đa ngôn ngữ trẻ trung, hiện đại'
  }
});

/**
 * Bộ Font chữ Tiếng Việt đóng gói sẵn trong assets/fonts
 */
export const FONT_CATALOG = Object.freeze({
  sansBold: { family: 'StickmanSansBold', file: 'BeVietnamPro-Bold.ttf', fallback: 'NotoSans.ttf' },
  sans: { family: 'StickmanSans', file: 'BeVietnamPro-SemiBold.ttf', fallback: 'NotoSans.ttf' },
  hand: { family: 'StickmanHand', file: 'PlaypenSans.ttf', fallback: 'Caveat.ttf' },
  display: { family: 'StickmanDisplay', file: 'Anton-Regular.ttf', fallback: 'Nunito.ttf' },
  rounded: { family: 'StickmanRounded', file: 'Nunito.ttf', fallback: 'NotoSans.ttf' }
});

export function resolveFontFile(role) {
  const entry = FONT_CATALOG[role] || FONT_CATALOG.sansBold;
  const primary = path.join(FONTS_DIR, entry.file);
  if (fs.existsSync(primary) && fs.statSync(primary).size > 4000) return { family: entry.family, path: primary };
  const fallback = path.join(FONTS_DIR, entry.fallback);
  if (fs.existsSync(fallback) && fs.statSync(fallback).size > 4000) return { family: entry.family, path: fallback };
  throw new Error(`Thiếu file font cho '${role}' trong ${FONTS_DIR}`);
}

let cachedBins = null;

function findInWinGet(exeName) {
  if (process.platform !== 'win32') return null;
  const localAppData = process.env.LOCALAPPDATA;
  const roots = [
    localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Packages') : null,
    localAppData ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links') : null,
    'C:\\ffmpeg\\bin',
    'C:\\Program Files\\ffmpeg\\bin'
  ].filter(Boolean);

  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const direct = path.join(root, exeName);
    if (fs.existsSync(direct)) return direct;
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && /ffmpeg/i.test(e.name)) {
          const pkgDir = path.join(root, e.name);
          const stack = [pkgDir];
          while (stack.length) {
            const cur = stack.pop();
            for (const item of fs.readdirSync(cur, { withFileTypes: true })) {
              const full = path.join(cur, item.name);
              if (item.isDirectory()) stack.push(full);
              else if (item.name.toLowerCase() === exeName.toLowerCase()) return full;
            }
          }
        }
      }
    } catch { /* ignore permission errors */ }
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

  const wingetHit = findInWinGet(exe);
  if (wingetHit) return wingetHit;

  // Fallback tự động sang binary đóng gói sẵn trong node_modules
  try {
    const pkgName = baseName === 'ffmpeg' ? '@ffmpeg-installer/ffmpeg' : '@ffprobe-installer/ffprobe';
    const mod = require(pkgName);
    if (mod?.path && fs.existsSync(mod.path)) return mod.path;
  } catch { /* ignore */ }

  return baseName;
}

export function getMediaBinaries() {
  if (cachedBins) return cachedBins;
  cachedBins = {
    ffmpeg: resolveExecutable('FFMPEG_PATH', 'ffmpeg'),
    ffprobe: resolveExecutable('FFPROBE_PATH', 'ffprobe')
  };
  return cachedBins;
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
