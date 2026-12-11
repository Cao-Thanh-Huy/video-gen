import fs from 'node:fs';

const PROCEDURAL_DUR = Object.freeze({
  marker: 1.5,
  swoosh: 0.24,
  pop: 0.14,
  stamp: 0.28,
  tick: 0.055,
  confetti: 0.55,
  heartbeat: 0.72,
  riser: 0.85,
  page_turn: 0.26,
  click: 0.08,
  bell: 0.65,
  boom: 0.62,
  alarm: 0.38
});

/**
 * Bộ tổng hợp hiệu ứng âm thanh Foley & UI bằng toán học cho Video Studio:
 * - marker: tiếng bút dạ nét vẽ bảng trắng (bandpass felt-tip texture)
 * - swoosh: tiếng lướt chuyển cảnh camera
 * - pop: tiếng nảy nhẹ khi thẻ KPI/callout bật ra
 * - stamp: tiếng đóng dấu trầm chắc cho TP HIT / SL CUT
 * - tick: tiếng đếm số fintech tinh tế
 * - confetti: tiếng lấp lánh nhẹ ăn mừng chốt lời
 */
export function synthesizeProceduralSfxWav(sfxEvents, durationSec, outWavPath) {
  const rate = 48000;
  const totalSamples = Math.max(rate, Math.ceil(durationSec * rate));
  const mixBuf = new Float32Array(totalSamples);

  let seed = 9187;
  const whiteNoise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  for (const sfx of sfxEvents || []) {
    const lenSec = PROCEDURAL_DUR[sfx.kind];
    if (!lenSec) continue;
    const gain = Math.min(0.8, Math.max(0, sfx.gain ?? 0.18));
    const startSample = Math.round((sfx.time || 0) * rate);
    const sampleLen = Math.floor(lenSec * rate);

    let lp1 = 0;
    let lp2 = 0;
    let hpPrev = 0;
    let phase = 0;

    for (let i = 0; i < sampleLen; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;
      const t = i / rate;
      const u = t / lenSec;
      let val = 0;

      if (sfx.kind === 'swoosh') {
        // Quét tần số lọc gió êm theo hình chuông
        const cutoff = 0.08 + 0.34 * Math.sin(u * Math.PI);
        lp1 = lp1 + cutoff * (whiteNoise() - lp1);
        lp2 = lp2 + cutoff * (lp1 - lp2);
        const env = Math.sin(Math.pow(u, 0.82) * Math.PI);
        val = lp2 * env * 2.4;
      } else if (sfx.kind === 'marker') {
        // Tiếng bút dạ sột soạt mượt nhờ bandpass lọc bớt ù trầm và chói gắt
        const n = whiteNoise();
        lp1 = lp1 * 0.72 + n * 0.28;
        const hp = lp1 - hpPrev * 0.92;
        hpPrev = lp1;
        const stroke = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 8.5 * t + Math.sin(t * 17)), 1.5);
        const env = Math.sin(u * Math.PI);
        val = hp * stroke * env * 0.95;
      } else if (sfx.kind === 'pop') {
        // Tiếng pop UI nảy nhẹ (tăng tần số nhanh 280Hz -> 620Hz)
        const freq = 280 + 340 * Math.pow(u, 0.55);
        phase += (2 * Math.PI * freq) / rate;
        const env = Math.pow(1 - u, 2.4) * Math.min(1, u * 18);
        val = Math.sin(phase) * env * 0.85;
      } else if (sfx.kind === 'stamp') {
        // Tiếng đóng dấu trầm chắc (pitch drop 155Hz -> 48Hz + tiếng giấy đập ngắn)
        const freq = 48 + 107 * Math.exp(-u * 14);
        phase += (2 * Math.PI * freq) / rate;
        const thump = Math.sin(phase) * Math.exp(-u * 10);
        const slap = whiteNoise() * Math.exp(-u * 38) * 0.32;
        val = (thump * 0.9 + slap) * 1.1;
      } else if (sfx.kind === 'tick') {
        // Tiếng click nhẹ sắc gọn cho bộ đếm số
        const freq = 1400 - 450 * u;
        phase += (2 * Math.PI * freq) / rate;
        const env = Math.exp(-u * 26);
        val = Math.sin(phase) * env * 0.65;
      } else if (sfx.kind === 'confetti') {
        // Tiếng lấp lánh nhẹ hợp âm major triad mềm + hạt giấy
        const env = Math.pow(1 - u, 1.8) * Math.min(1, u * 16);
        const shimmer =
          Math.sin(2 * Math.PI * 1046.5 * t) * 0.35 +
          Math.sin(2 * Math.PI * 1318.5 * t) * 0.30 +
          Math.sin(2 * Math.PI * 1568.0 * t) * 0.25;
        lp1 = lp1 * 0.85 + whiteNoise() * 0.15;
        const crackle = lp1 * Math.exp(-u * 12) * 0.35;
        val = (shimmer * 0.5 + crackle) * env;
      } else if (sfx.kind === 'heartbeat') {
        // Hai nhịp tim trầm hồi hộp (lub-dub) khi giá quét sát SL
        const beat1 = t < 0.22 ? Math.sin(2 * Math.PI * (64 - 22 * (t / 0.22)) * t) * Math.exp(-t * 16) : 0;
        const t2 = t - 0.24;
        const beat2 = t2 >= 0 && t2 < 0.26 ? Math.sin(2 * Math.PI * (58 - 20 * (t2 / 0.26)) * t2) * Math.exp(-t2 * 14) * 0.82 : 0;
        val = (beat1 + beat2) * 1.15;
      } else if (sfx.kind === 'riser') {
        // Nhịp tăng tốc mượt trước khi giá lao vào mục tiêu TP
        const freq = 260 + 620 * (u * u);
        phase += (2 * Math.PI * freq) / rate;
        const env = Math.pow(u, 1.5) * Math.min(1, (1 - u) * 14);
        lp1 = lp1 * 0.86 + whiteNoise() * 0.14;
        val = (Math.sin(phase) * 0.32 + lp1 * 0.45) * env;
      } else if (sfx.kind === 'page_turn') {
        // Tiếng lật giấy bảng trắng gọn gàng khi chuyển lệnh
        const n = whiteNoise();
        lp1 = lp1 * 0.65 + n * 0.35;
        const hp = lp1 - hpPrev * 0.88;
        hpPrev = lp1;
        const env = Math.sin(Math.pow(u, 0.7) * Math.PI);
        val = hp * env * 1.4;
      } else if (sfx.kind === 'click') {
        // Tiếng click chuột giòn khi bấm nút Follow
        const freq = 1850 - 900 * u;
        phase += (2 * Math.PI * freq) / rate;
        const env = Math.exp(-u * 30);
        val = (Math.sin(phase) * 0.7 + whiteNoise() * 0.3) * env * 0.9;
      } else if (sfx.kind === 'bell') {
        // Tiếng chuông thông báo trong trẻo sau khi bấm Follow
        const env = Math.exp(-u * 4.8) * Math.min(1, u * 40);
        val = (
          Math.sin(2 * Math.PI * 1318.5 * t) * 0.48 +
          Math.sin(2 * Math.PI * 2637.0 * t) * 0.28 +
          Math.sin(2 * Math.PI * 3951.0 * t) * 0.14
        ) * env * 0.9;
      } else if (sfx.kind === 'boom') {
        // Sonic Hook 0.05s: cú đập sub-bass điện ảnh (110Hz -> 36Hz) + ping tin nóng gọn sắc kéo chú ý tức thì
        const freq = 36 + 74 * Math.exp(-u * 10);
        phase += (2 * Math.PI * freq) / rate;
        const sub = Math.sin(phase) * Math.exp(-u * 4.2) * Math.min(1, u * 90);
        const ping = Math.sin(2 * Math.PI * 987.8 * t) * Math.exp(-u * 26) * 0.28;
        const hitNoise = whiteNoise() * Math.exp(-u * 42) * 0.24;
        val = (sub * 0.95 + ping + hitNoise) * 1.15;
      } else if (sfx.kind === 'alarm') {
        // Tiếng cảnh báo 2 nhịp sắc gọn kiểu terminal tài chính khi giá quét mạnh
        const pulse1 = t < 0.13 ? Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 20) * Math.min(1, t * 140) : 0;
        const t2 = t - 0.15;
        const pulse2 = t2 >= 0 && t2 < 0.20 ? Math.sin(2 * Math.PI * 659.25 * t2) * Math.exp(-t2 * 16) * Math.min(1, t2 * 140) : 0;
        val = (pulse1 * 0.72 + pulse2 * 0.80);
      }

      mixBuf[idx] += val * gain;
    }
  }

  return writeMonoWav(mixBuf, rate, outWavPath);
}

function writeMonoWav(samples, rate, outWavPath) {
  const totalSamples = samples.length;
  const header = Buffer.alloc(44);
  const pcmBytes = totalSamples * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBytes, 40);

  const data = Buffer.allocUnsafe(pcmBytes);
  for (let i = 0; i < totalSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  fs.writeFileSync(outWavPath, Buffer.concat([header, data]));
  return outWavPath;
}
