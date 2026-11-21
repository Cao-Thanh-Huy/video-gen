/**
 * Thư viện hàm Easing, chuyển động vào (Entrance), nhịp sống liên tục (Idle Life)
 * và hiệu ứng rung nét vẽ tay (Hand-drawn Boil) hoàn toàn tất định (deterministic) cho đa worker.
 */

export const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, u) => a + (b - a) * u;

export function pseudoRand(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Hạt giống rung nét vẽ tay 6fps (kiểu hoạt hình vẽ tay thủ công)
 */
export function boilSeed(globalTime = 0, enabled = true, fps = 6) {
  if (!enabled) return 0;
  return Math.floor(Math.max(0, globalTime) * fps);
}

export function applyEasing(u, mode = 'smooth') {
  const x = clamp(u, 0, 1);
  switch (mode) {
    case 'linear':
      return x;
    case 'out':
      return 1 - Math.pow(1 - x, 3);
    case 'in':
      return x * x * x;
    case 'bounce':
    case 'out-back': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'elastic': {
      if (x === 0 || x === 1) return x;
      return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    }
    case 'spring': {
      const c1 = 2.1;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'smooth':
    default:
      return x * x * (3 - 2 * x);
  }
}

/**
 * Tính độ dịch chuyển/tỷ lệ/độ mờ khi layer xuất hiện (Entrance Presets)
 */
export function computeEntranceTransform(layer, localTime) {
  const preset = layer.enter;
  if (!preset || preset === 'none') {
    return { dx: 0, dy: 0, scale: 1, alpha: 1 };
  }
  const from = layer.from ?? 0;
  const dur = Math.max(0.08, layer.enterDuration ?? 0.45);
  const raw = clamp((localTime - from) / dur, 0, 1);

  switch (preset) {
    case 'pop': {
      const s = lerp(0.82, 1, applyEasing(raw, 'out-back'));
      return { dx: 0, dy: 0, scale: s, alpha: clamp(raw * 2.2) };
    }
    case 'slide-up': {
      const u = applyEasing(raw, 'out');
      return { dx: 0, dy: lerp(28, 0, u), scale: lerp(0.97, 1, u), alpha: clamp(raw * 1.8) };
    }
    case 'slide-left': {
      const u = applyEasing(raw, 'out');
      return { dx: lerp(44, 0, u), dy: 0, scale: 1, alpha: clamp(raw * 1.8) };
    }
    case 'slide-right': {
      const u = applyEasing(raw, 'out');
      return { dx: lerp(-44, 0, u), dy: 0, scale: 1, alpha: clamp(raw * 1.8) };
    }
    case 'fade':
    default:
      return { dx: 0, dy: 0, scale: 1, alpha: applyEasing(raw, 'out') };
  }
}

/**
 * Nhịp sống tinh tế sau khi layer xuất hiện (để khung hình không bị "đứng im chết")
 */
export function computeIdleTransform(layer, localTime, globalTime) {
  const mode = layer.idle;
  if (!mode || mode === 'none') {
    return { dx: 0, dy: 0, scale: 1, rot: 0 };
  }
  const from = layer.from ?? 0;
  const phase = Number(layer.idlePhase || 0);
  const age = Math.max(0, localTime - from);
  const ramp = clamp(age / 0.5, 0, 1);

  switch (mode) {
    case 'float': {
      const amp = layer.idleAmp ?? 3.5;
      return { dx: 0, dy: Math.sin(globalTime * 2.1 + phase) * amp * ramp, scale: 1, rot: 0 };
    }
    case 'pulse': {
      const amp = layer.idleAmp ?? 0.032;
      return { dx: 0, dy: 0, scale: 1 + Math.sin(age * 5.2 + phase) * amp * ramp, rot: 0 };
    }
    case 'wobble': {
      const b = boilSeed(globalTime, true, 6);
      return {
        dx: (pseudoRand(b + phase * 17 + 1) - 0.5) * 1.6 * ramp,
        dy: (pseudoRand(b + phase * 17 + 2) - 0.5) * 1.6 * ramp,
        scale: 1,
        rot: (pseudoRand(b + phase * 17 + 3) - 0.5) * 0.008 * ramp
      };
    }
    default:
      return { dx: 0, dy: 0, scale: 1, rot: 0 };
  }
}
