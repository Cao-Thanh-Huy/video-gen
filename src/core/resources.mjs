import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { STUDIO_ROOT } from './config.mjs';
import { saveJsonAtomic } from './cache.mjs';

export const RESOURCE_PROFILES = Object.freeze(['auto', 'eco', 'balanced', 'turbo']);
export const PRIORITY_LEVELS = Object.freeze(['idle', 'below-normal', 'normal']);
export const RESOURCES_CONFIG_PATH = path.join(STUDIO_ROOT, 'config', 'resources.json');
export const DEFAULT_LOCK_PATH = path.join(os.tmpdir(), 'mt5-whiteboard-studio.lock');

const RESOURCE_SPEC = Object.freeze({
  profile: { cli: 'profile', env: 'STUDIO_PROFILE', kind: 'enum', values: RESOURCE_PROFILES },
  maxCpuPercent: { cli: 'max-cpu', env: 'STUDIO_MAX_CPU', kind: 'num', min: 10, max: 100, suffix: '%' },
  maxRamMB: { cli: 'max-ram', env: 'STUDIO_MAX_RAM_MB', kind: 'num', min: 400, max: 65536, suffix: 'mb' },
  workers: { cli: 'workers', env: 'STUDIO_WORKERS', kind: 'num', min: 1, max: 8, int: true },
  ttsThreads: { cli: 'tts-threads', env: 'STUDIO_TTS_THREADS', kind: 'num', min: 1, max: 32, int: true },
  ffmpegThreads: { cli: 'ffmpeg-threads', env: 'STUDIO_FFMPEG_THREADS', kind: 'num', min: 0, max: 32, int: true },
  lowRam: { cli: 'low-ram', env: 'STUDIO_LOW_RAM', kind: 'bool' },
  priority: { cli: 'priority', env: 'STUDIO_PRIORITY', kind: 'enum', values: PRIORITY_LEVELS }
});

const RESOURCE_KEYS = Object.keys(RESOURCE_SPEC);
const DEFAULT_SAVED_CONFIG = Object.freeze(
  Object.fromEntries(RESOURCE_KEYS.map(k => [k, k === 'profile' ? 'auto' : null]))
);
const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

function parseField(raw, spec, name) {
  if (spec.kind === 'enum') {
    const norm = String(raw).trim().toLowerCase();
    if (!spec.values.includes(norm)) {
      throw new Error(`Tham số ${name} không hợp lệ ('${raw}'): chỉ nhận ${spec.values.join(' | ')}`);
    }
    return norm;
  }
  if (spec.kind === 'bool') {
    if (typeof raw === 'boolean') return raw;
    const norm = String(raw).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(norm)) return true;
    if (['0', 'false', 'no', 'off'].includes(norm)) return false;
    throw new Error(`Tham số ${name} không hợp lệ ('${raw}'): chỉ nhận true/false hoặc 1/0`);
  }
  let str = typeof raw === 'string' ? raw.trim() : raw;
  if (typeof str === 'string' && spec.suffix && str.toLowerCase().endsWith(spec.suffix)) {
    str = str.slice(0, -spec.suffix.length).trim();
  }
  const num = typeof raw === 'number' ? raw : Number(str);
  if (!Number.isFinite(num) || (spec.int && !Number.isInteger(num)) || num < spec.min || num > spec.max) {
    throw new Error(`Tham số ${name} không hợp lệ ('${raw}'): cần ${spec.int ? 'số nguyên' : 'số'} trong khoảng ${spec.min}..${spec.max}`);
  }
  return num;
}

/**
 * Chuẩn hóa đối tượng cấu hình resources từ file JSON
 */
export function parseResourceConfig(raw, label = 'resources') {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${label} phải là JSON object`);
  }
  const out = {};
  for (const [key, spec] of Object.entries(RESOURCE_SPEC)) {
    if (raw[key] === undefined) continue;
    out[key] = raw[key] === null && key !== 'profile' ? null : parseField(raw[key], spec, `${label}.${key}`);
  }
  return out;
}

/**
 * Phân tích & kiểm tra các cờ điều chỉnh tài nguyên từ CLI
 */
export function parseCliResourceFlags(flags = {}) {
  const out = {};
  for (const [key, spec] of Object.entries(RESOURCE_SPEC)) {
    if (key === 'lowRam') {
      if (flags['no-low-ram']) out.lowRam = false;
      else if (flags['low-ram']) out.lowRam = true;
    } else if (flags[spec.cli] !== undefined) {
      out[key] = parseField(flags[spec.cli], spec, `--${spec.cli}`);
    }
  }
  return out;
}

/**
 * Đọc biến môi trường STUDIO_* nếu người dùng muốn ép qua env
 */
export function loadEnvResourceOverrides(env = process.env) {
  const out = {};
  for (const [key, spec] of Object.entries(RESOURCE_SPEC)) {
    const val = env[spec.env];
    if (val !== undefined && val !== '') out[key] = parseField(val, spec, spec.env);
  }
  return out;
}

export function loadGlobalResourceConfig(configPath = RESOURCES_CONFIG_PATH) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return { ...DEFAULT_SAVED_CONFIG, ...(raw && typeof raw === 'object' ? raw : {}) };
  } catch {
    return { ...DEFAULT_SAVED_CONFIG };
  }
}

export function saveGlobalResourceConfig(patch = {}, { reset = false, configPath = RESOURCES_CONFIG_PATH } = {}) {
  const next = reset ? { ...DEFAULT_SAVED_CONFIG } : loadGlobalResourceConfig(configPath);
  for (const key of RESOURCE_KEYS) {
    if (patch[key] !== undefined) next[key] = patch[key];
  }
  if (!RESOURCE_PROFILES.includes(next.profile)) next.profile = 'auto';
  saveJsonAtomic(configPath, next);
  return next;
}

export function mergeResourceSettings(...layers) {
  const merged = { profile: 'auto' };
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    for (const key of RESOURCE_KEYS) {
      if (layer[key] !== undefined && layer[key] !== null) merged[key] = layer[key];
    }
  }
  if (!RESOURCE_PROFILES.includes(merged.profile)) merged.profile = 'auto';
  return merged;
}

function readCpuTimes() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
  }
  return { count: cpus.length || 4, idle, total };
}

function readAvailableRamMB() {
  const osFreeMB = Math.round(os.freemem() / 1048576);
  if (process.platform !== 'darwin') return osFreeMB;
  // Trên macOS, os.freemem() bỏ qua bộ nhớ inactive/purgeable nên báo rất thấp; đọc vm_stat để lấy RAM khả dụng thực tế
  try {
    const res = spawnSync('vm_stat', [], { encoding: 'utf8', timeout: 800 });
    if (res.status === 0 && res.stdout) {
      const pageSizeMatch = res.stdout.match(/page size of (\d+) bytes/i);
      const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 16384;
      const pick = (re) => {
        const m = res.stdout.match(re);
        return m ? Number(m[1]) : 0;
      };
      const availPages =
        pick(/Pages free:\s+(\d+)/i) +
        pick(/Pages inactive:\s+(\d+)/i) +
        pick(/Pages speculative:\s+(\d+)/i);
      const availMB = Math.round((availPages * pageSize) / 1048576);
      if (availMB > osFreeMB) return availMB;
    }
  } catch { /* fallback to os.freemem() */ }
  return osFreeMB;
}

function readQuickTelemetry(cpuBusyPercent = 25, logicalCount = os.cpus()?.length || 4) {
  const logicalCores = Math.max(2, logicalCount);
  const physicalCores = logicalCores <= 4 ? logicalCores : Math.max(2, Math.floor(logicalCores / 2));
  return {
    logicalCores,
    physicalCores,
    totalRamMB: Math.round(os.totalmem() / 1048576),
    freeRamMB: readAvailableRamMB(),
    cpuBusyPercent
  };
}

/**
 * Đo nhanh tình trạng CPU bận (%) và RAM trống (MB) theo thời gian thực
 */
export async function sampleSystemTelemetry({ sampleMs = 220 } = {}) {
  const first = readCpuTimes();
  let cpuBusyPercent = 25;
  if (sampleMs > 0) {
    await new Promise(resolve => setTimeout(resolve, sampleMs));
    const second = readCpuTimes();
    const totalDiff = Math.max(1, second.total - first.total);
    cpuBusyPercent = Number(clamp(((totalDiff - Math.max(0, second.idle - first.idle)) / totalDiff) * 100, 0, 100).toFixed(1));
  }
  return readQuickTelemetry(cpuBusyPercent, first.count);
}

/**
 * Tính toán kế hoạch phân bổ tài nguyên cụ thể theo profile, tải CPU/RAM và giới hạn cấu hình
 */
export function resolveResourcePlan(settings = {}, tel = readQuickTelemetry()) {
  const profile = RESOURCE_PROFILES.includes(settings.profile) ? settings.profile : 'auto';
  const physicalCores = Math.max(1, tel.physicalCores || 2);
  const logicalCores = Math.max(physicalCores, tel.logicalCores || physicalCores);
  const availCpuRatio = clamp((100 - (tel.cpuBusyPercent ?? 25)) / 100, 0.1, 1);

  let ttsThreads;
  let lowRam;
  let workers;
  let ffmpegThreads;
  let priority;

  if (profile === 'eco') {
    ttsThreads = Math.min(2, physicalCores);
    lowRam = true;
    workers = 1;
    ffmpegThreads = 2;
    priority = 'idle';
  } else if (profile === 'balanced') {
    ttsThreads = clamp(physicalCores, 2, 4);
    lowRam = true;
    workers = clamp(Math.floor(physicalCores / 2), 1, 2);
    ffmpegThreads = 2;
    priority = 'below-normal';
  } else if (profile === 'turbo') {
    ttsThreads = Math.min(8, physicalCores);
    lowRam = tel.freeRamMB < 3200;
    workers = physicalCores >= 6 ? 4 : clamp(physicalCores - 1, 1, 4);
    ffmpegThreads = workers === 1 ? 0 : 2;
    priority = 'normal';
  } else {
    lowRam = tel.freeRamMB < 4500;
    priority = tel.cpuBusyPercent >= 70 ? 'idle' : (tel.cpuBusyPercent >= 25 || tel.freeRamMB < 4000 ? 'below-normal' : 'normal');
    ttsThreads = (tel.cpuBusyPercent >= 70 || tel.freeRamMB < 1800)
      ? Math.min(2, physicalCores)
      : clamp(Math.round(physicalCores * availCpuRatio), 2, Math.min(8, physicalCores));
    const maxWorkersByRam = Math.max(1, Math.floor((tel.freeRamMB - 950) / 650));
    const maxWorkersByCpu = Math.max(1, Math.floor((logicalCores * availCpuRatio) / 2.6));
    workers = clamp(Math.min(4, maxWorkersByRam, maxWorkersByCpu), 1, 4);
    ffmpegThreads = workers >= 2 ? 2 : 0;
  }

  const maxCpuPercent = typeof settings.maxCpuPercent === 'number' ? settings.maxCpuPercent : null;
  if (maxCpuPercent !== null) {
    const allowedLogical = Math.max(1, Math.floor((logicalCores * maxCpuPercent) / 100));
    ttsThreads = Math.min(ttsThreads, Math.max(1, Math.min(physicalCores, allowedLogical)));
    workers = Math.min(workers, Math.max(1, Math.floor(allowedLogical / 2)));
    ffmpegThreads = Math.min(ffmpegThreads || allowedLogical, Math.max(1, Math.floor(allowedLogical / workers)));
    if (!settings.priority) {
      if (maxCpuPercent <= 20) priority = 'idle';
      else if (maxCpuPercent <= 40 && priority === 'normal') priority = 'below-normal';
    }
  }

  const maxRamMB = typeof settings.maxRamMB === 'number' ? settings.maxRamMB : null;
  if (maxRamMB !== null) {
    if (maxRamMB < 1850) lowRam = true;
    workers = Math.min(workers, Math.max(1, Math.floor((maxRamMB - 160) / 230)));
  }

  if (typeof settings.workers === 'number') workers = clamp(settings.workers, 1, 8);
  if (typeof settings.ttsThreads === 'number') ttsThreads = clamp(settings.ttsThreads, 1, 32);
  if (typeof settings.ffmpegThreads === 'number') ffmpegThreads = clamp(settings.ffmpegThreads, 0, 32);
  if (typeof settings.lowRam === 'boolean') lowRam = settings.lowRam;
  if (PRIORITY_LEVELS.includes(settings.priority)) priority = settings.priority;

  return {
    profile,
    ttsThreads,
    lowRam,
    workers,
    ffmpegThreads,
    priority,
    maxCpuPercent,
    maxRamMB,
    telemetry: tel
  };
}

export function applyProcessPriority(priority = 'normal', pid = process.pid) {
  const val = {
    idle: os.constants.priority.PRIORITY_LOW,
    'below-normal': os.constants.priority.PRIORITY_BELOW_NORMAL,
    normal: os.constants.priority.PRIORITY_NORMAL
  }[priority];
  if (typeof val !== 'number') return;
  try { os.setPriority(pid, val); } catch { /* ignore */ }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
}

/**
 * Khóa hàng đợi liên tiến trình (chống chạy 2 job nặng đè RAM cùng lúc)
 */
// ponytail: global tmpdir PID lockfile; upgrade to named queue daemon only if multi-job scheduling is needed
export async function withStudioLock(label, fn, { enabled = true, lockPath = DEFAULT_LOCK_PATH, timeoutMs = 600000, pollMs = 400, onWait } = {}) {
  if (!enabled) return await fn();
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let notifiedPid = null;

  while (true) {
    try {
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, label, startedAt: new Date().toISOString() }) + '\n', { flag: 'wx' });
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      let holder = null;
      let stale = false;
      try {
        holder = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        stale = !isPidAlive(holder?.pid);
      } catch {
        try { stale = Date.now() - fs.statSync(lockPath).mtimeMs > 2000; } catch { stale = true; }
      }
      if (stale) {
        try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Hết thời gian chờ khóa tài nguyên (${lockPath}, PID ${holder?.pid || '?'})`);
      }
      if (holder?.pid !== notifiedPid) {
        notifiedPid = holder?.pid ?? -1;
        onWait?.(holder || { pid: null, label: 'unknown' });
      }
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
  }

  try {
    return await fn();
  } finally {
    try {
      if (JSON.parse(fs.readFileSync(lockPath, 'utf8'))?.pid === process.pid) fs.unlinkSync(lockPath);
    } catch { /* ignore */ }
  }
}
