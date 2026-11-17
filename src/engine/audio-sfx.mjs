import fs from 'node:fs';

const PROCEDURAL_DUR = Object.freeze({
  marker: 1.6,
  swoosh: 0.22
});

/**
 * Bộ tổng hợp hiệu ứng âm thanh Foley bằng toán học cho bảng trắng (marker, swoosh)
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

    let lowpass = 0;
    for (let i = 0; i < sampleLen; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;
      const t = i / rate;
      const u = t / lenSec;
      let val = 0;

      if (sfx.kind === 'swoosh') {
        lowpass = lowpass * 0.76 + whiteNoise() * 0.24;
        val = lowpass * Math.sin(Math.pow(u, 0.8) * Math.PI) * 2.2;
      } else if (sfx.kind === 'marker') {
        const stroke = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 9 * t), 1.4);
        lowpass = lowpass * 0.78 + whiteNoise() * 0.22;
        val = lowpass * stroke * Math.sin(u * Math.PI) * 0.85;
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
