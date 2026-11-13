import fs from 'node:fs';

/**
 * Bộ tổng hợp hiệu ứng âm thanh Foley bằng toán học (Procedural SFX Synthesizer)
 * Miễn phí 100% bản quyền, không cần tìm file mp3 rời cho các thao tác cơ bản!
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
    if (sfx.kind === 'file') continue;
    const gain = Math.min(0.8, Math.max(0, sfx.gain ?? 0.18));
    const startSample = Math.round((sfx.time || 0) * rate);

    const durMap = {
      pop: 0.11,
      tap: 0.09,
      paper: 0.24,
      chime: 0.55,
      ding: 0.65,
      jingle: 0.52,
      whoosh: 0.34,
      swoosh: 0.22,
      thud: 0.25,
      scribble: 0.38,
      marker: 1.6,
      riser: 0.75
    };
    const lenSec = durMap[sfx.kind] || 0.18;
    const sampleLen = Math.floor(lenSec * rate);

    let lowpass = 0;
    for (let i = 0; i < sampleLen; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;
      const t = i / rate;
      const u = t / lenSec;
      let val = 0;

      switch (sfx.kind) {
        case 'pop':
          val = Math.sin(2 * Math.PI * (340 + 480 * u) * t) * Math.exp(-t * 28);
          break;
        case 'tap':
          val = (whiteNoise() * 0.55 + Math.sin(2 * Math.PI * 190 * t) * 0.45) * Math.exp(-t * 36);
          break;
        case 'paper':
          lowpass = lowpass * 0.72 + whiteNoise() * 0.28;
          val = lowpass * Math.sin(u * Math.PI) * 1.4;
          break;
        case 'whoosh':
        case 'swoosh': {
          const alpha = sfx.kind === 'whoosh' ? 0.86 : 0.76;
          lowpass = lowpass * alpha + whiteNoise() * (1 - alpha);
          const env = Math.sin(Math.pow(u, 0.8) * Math.PI);
          val = lowpass * env * 2.2;
          break;
        }
        case 'thud':
          val = (Math.sin(2 * Math.PI * (95 - 55 * u) * t) * 0.85 + whiteNoise() * 0.15 * Math.exp(-t * 40)) * Math.exp(-t * 14);
          break;
        case 'chime':
          val = (Math.sin(2 * Math.PI * 880 * t) * 0.7 + Math.sin(2 * Math.PI * 1320 * t) * 0.3) * Math.exp(-t * 7.5);
          break;
        case 'ding':
          val = (Math.sin(2 * Math.PI * 1046.5 * t) * 0.65 + Math.sin(2 * Math.PI * 2093 * t) * 0.35) * Math.exp(-t * 6.2);
          break;
        case 'jingle':
          for (const [delay, f] of [[0, 2460], [0.085, 3110], [0.20, 2080]]) {
            const q = t - delay;
            if (q >= 0) {
              val += (Math.sin(2 * Math.PI * f * q) * 0.55 + Math.sin(2 * Math.PI * f * 1.73 * q) * 0.25) * Math.exp(-q * 18);
            }
          }
          break;
        case 'scribble': {
          // Tiếng bút dạ vẽ sột soạt lên bảng/giấy
          const burst = 0.5 + 0.5 * Math.sin(2 * Math.PI * 13 * t);
          lowpass = lowpass * 0.55 + whiteNoise() * 0.45;
          val = lowpass * burst * Math.sin(u * Math.PI) * 0.9;
          break;
        }
        case 'marker': {
          // Tiếng bút lông vẽ êm trên bảng trắng (9Hz nhịp đưa bút)
          const stroke = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 9 * t), 1.4);
          lowpass = lowpass * 0.78 + whiteNoise() * 0.22;
          val = lowpass * stroke * Math.sin(u * Math.PI) * 0.85;
          break;
        }
        case 'riser':
          val = Math.sin(2 * Math.PI * (180 + 620 * u * u) * t) * Math.pow(u, 1.6) * (1 - Math.pow(u, 12));
          break;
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
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // Mono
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

function masterBgmBuffer(samples, targetRms = 0.26, ceiling = 0.88) {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  if (rms < 1e-6) return samples;

  const drive = targetRms / rms;
  let sumSq2 = 0;
  let peak2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = ceiling * Math.tanh((samples[i] * drive) / ceiling);
    samples[i] = v;
    sumSq2 += v * v;
    const a = Math.abs(v);
    if (a > peak2) peak2 = a;
  }
  const rms2 = Math.sqrt(sumSq2 / Math.max(1, samples.length));
  const finalGain = Math.min(ceiling / Math.max(1e-6, peak2), (targetRms * 1.04) / Math.max(1e-6, rms2));
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= finalGain;
  }
  return samples;
}

/**
 * Tổng hợp nhạc nền kể chuyện ấm áp (Piano Ấm / Rhodes Warm Pad) bằng toán học
 * Vòng hợp âm Fmaj7 -> Em7 -> Dm7 -> Cmaj7 kèm giai điệu phím cao rõ nét ở dải 260–900 Hz
 */
export function synthesizeWarmBgmWav(durationSec, outWavPath) {
  const rate = 48000;
  const totalSamples = Math.max(rate, Math.ceil(durationSec * rate));
  const buf = new Float32Array(totalSamples);

  const chords = [
    [174.61, 261.63, 329.63, 440.00], // Fmaj7
    [164.81, 246.94, 293.66, 392.00], // Em7
    [146.83, 220.00, 261.63, 349.23], // Dm7
    [130.81, 196.00, 246.94, 329.63]  // Cmaj7
  ];
  const melodySeq = [
    [523.25, 659.25], // C5 -> E5
    [493.88, 587.33], // B4 -> D5
    [440.00, 523.25], // A4 -> C5
    [392.00, 493.88]  // G4 -> B4
  ];
  const barDur = 3.2;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / rate;
    const barIdx = Math.floor(t / barDur) % chords.length;
    const barLocal = t % barDur;
    const notes = chords[barIdx];

    const attack = Math.min(1, barLocal / 0.14);
    const release = Math.min(1, (barDur - barLocal) / 0.25);
    const decay = Math.exp(-barLocal * 0.42);
    const env = attack * release * (0.45 + 0.55 * decay);

    let chordSum = 0;
    for (let n = 0; n < notes.length; n++) {
      const f = notes[n];
      chordSum +=
        Math.sin(2 * Math.PI * f * t) * 0.52 +
        Math.sin(2 * Math.PI * (f * 2) * t) * 0.24 * Math.exp(-barLocal * 0.9) +
        Math.sin(2 * Math.PI * (f * 3) * t) * 0.09 * Math.exp(-barLocal * 1.8);
    }

    // Nốt giai điệu piano ngân ở phách 1 (0s) và phách 3 (1.6s) giúp tai nghe/loa laptop bắt rõ giai điệu
    const melNotes = melodySeq[barIdx];
    const halfBar = barDur * 0.5;
    const melIdx = barLocal < halfBar ? 0 : 1;
    const melLocal = barLocal < halfBar ? barLocal : barLocal - halfBar;
    const melFreq = melNotes[melIdx];
    const melAttack = Math.min(1, melLocal / 0.015);
    const melEnv = melAttack * Math.exp(-melLocal * 1.55);
    const melody =
      (Math.sin(2 * Math.PI * melFreq * t) * 0.68 +
       Math.sin(2 * Math.PI * (melFreq * 2) * t) * 0.26 * Math.exp(-melLocal * 3.0) +
       Math.sin(2 * Math.PI * (melFreq * 3) * t) * 0.08 * Math.exp(-melLocal * 5.0)) * melEnv;

    const bass = Math.sin(2 * Math.PI * (notes[0] * 0.5) * t) * 0.28;
    buf[i] = (chordSum * 0.20 + bass * 0.22) * env + melody * 0.34;
  }

  masterBgmBuffer(buf, 0.26, 0.88);
  return writeMonoWav(buf, rate, outWavPath);
}

/**
 * Tổng hợp nhạc nền Guitar Acoustic tươi sáng nhịp 86 BPM
 * Vòng hợp âm Cmaj7 -> Gadd9 -> Am7 -> Fmaj7 dải trung-cao sắc nét chuẩn Web5Ngay
 */
export function synthesizeAcousticGentleBgmWav(durationSec, outWavPath) {
  const rate = 48000;
  const totalSamples = Math.max(rate, Math.ceil(durationSec * rate));
  const buf = new Float32Array(totalSamples);

  const chords = [
    [130.81, 261.63, 329.63, 392.00, 493.88, 659.25, 392.00, 493.88], // Cmaj7
    [196.00, 293.66, 392.00, 440.00, 587.33, 783.99, 440.00, 587.33], // Gadd9
    [110.00, 220.00, 329.63, 392.00, 523.25, 659.25, 392.00, 523.25], // Am7
    [174.61, 261.63, 349.23, 440.00, 523.25, 698.46, 440.00, 523.25]  // Fmaj7
  ];

  const stepDur = 60 / 86 / 2; // ~0.3488s mỗi nốt gảy móc đơn
  const noteLen = 1.45;
  const noteSamples = Math.floor(noteLen * rate);

  let stepIdx = 0;
  while (stepIdx * stepDur < durationSec) {
    const startSec = stepIdx * stepDur;
    const startSample = Math.floor(startSec * rate);
    const chord = chords[Math.floor(stepIdx / 8) % chords.length];
    const freq = chord[stepIdx % 8];
    const isBass = stepIdx % 8 === 0 || stepIdx % 8 === 4;
    const amp = isBass ? 0.34 : 0.24;

    for (let i = 0; i < noteSamples; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;
      const t = i / rate;
      const attack = Math.min(1, t / 0.006);
      const bodyDecay = Math.exp(-t * (isBass ? 2.2 : 3.0));
      const harmonicDecay = Math.exp(-t * 7.2);
      const pluckSnap = Math.sin(2 * Math.PI * Math.min(2400, freq * 4) * t) * 0.14 * Math.exp(-t * 28);
      const tone =
        Math.sin(2 * Math.PI * freq * t) * 0.62 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.28 * Math.exp(-t * 4.0) +
        Math.sin(2 * Math.PI * freq * 3 * t) * 0.14 * harmonicDecay +
        pluckSnap;
      buf[idx] += tone * amp * attack * bodyDecay;
    }
    stepIdx++;
  }

  masterBgmBuffer(buf, 0.26, 0.88);
  return writeMonoWav(buf, rate, outWavPath);
}

/**
 * Tổng hợp nhạc nền Lo-fi Chill nhịp 84 BPM (Hợp âm Jazz ấm + trống Kick/Brushed Snare/Hi-hat mềm)
 */
export function synthesizeLofiBeatBgmWav(durationSec, outWavPath) {
  const rate = 48000;
  const totalSamples = Math.max(rate, Math.ceil(durationSec * rate));
  const buf = new Float32Array(totalSamples);

  const chords = [
    [146.83, 220.00, 261.63, 329.63, 440.00], // Dm9
    [196.00, 246.94, 293.66, 349.23, 493.88], // G13
    [130.81, 196.00, 246.94, 293.66, 392.00], // Cmaj9
    [110.00, 196.00, 261.63, 329.63, 392.00]  // Am7
  ];

  const beatDur = 60 / 84; // ~0.7143s mỗi phách, 4 phách = 1 ô nhịp (~2.857s)
  const barDur = beatDur * 4;
  const eighthDur = beatDur * 0.5;

  let seed = 42421;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  // Lớp hợp âm Rhodes Lofi êm & dày
  for (let i = 0; i < totalSamples; i++) {
    const t = i / rate;
    const barIdx = Math.floor(t / barDur) % chords.length;
    const barLocal = t % barDur;
    const notes = chords[barIdx];
    const attack = Math.min(1, barLocal / 0.045);
    const release = Math.min(1, (barDur - barLocal) / 0.18);
    const env = attack * release * (0.38 + 0.62 * Math.exp(-barLocal * 0.36));

    let sum = 0;
    for (let n = 0; n < notes.length; n++) {
      const f = notes[n];
      sum +=
        Math.sin(2 * Math.PI * f * t) * 0.55 +
        Math.sin(2 * Math.PI * (f * 2) * t) * 0.16 * Math.exp(-barLocal * 1.4);
    }
    const bass = Math.sin(2 * Math.PI * (notes[0] * 0.5) * t) * 0.22;
    buf[i] += (sum * 0.26 + bass) * env;
  }

  // Lớp trống Lo-fi mềm ở từng phách móc đơn (8 bước / ô nhịp)
  let step = 0;
  let hatHp = 0;
  while (step * eighthDur < durationSec) {
    const posInBar = step % 8;
    const startSample = Math.floor(step * eighthDur * rate);

    // Kick mềm ở bước 0 (phách 1) và bước 3 (lẻ trước phách 2.5 kiểu boom-bap nhẹ)
    if (posInBar === 0 || posInBar === 3) {
      const len = Math.floor(0.22 * rate);
      for (let k = 0; k < len; k++) {
        const idx = startSample + k;
        if (idx >= totalSamples) break;
        const t = k / rate;
        const f = 50 + 78 * Math.exp(-t * 28);
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 14);
        buf[idx] += Math.sin(2 * Math.PI * f * t) * 0.36 * env;
      }
    }

    // Brushed Snare ấm ở bước 2 (phách 2) và bước 6 (phách 4)
    if (posInBar === 2 || posInBar === 6) {
      const len = Math.floor(0.16 * rate);
      let lp = 0;
      for (let k = 0; k < len; k++) {
        const idx = startSample + k;
        if (idx >= totalSamples) break;
        const t = k / rate;
        lp = lp * 0.58 + noise() * 0.42;
        const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 24) * 0.35;
        const brush = lp * Math.exp(-t * 18) * 0.48;
        buf[idx] += (body + brush) * 0.34;
      }
    }

    // Closed Hi-Hat lách tách nhẹ ở mọi bước móc đơn
    const hatLen = Math.floor(0.055 * rate);
    for (let k = 0; k < hatLen; k++) {
      const idx = startSample + k;
      if (idx >= totalSamples) break;
      const t = k / rate;
      const raw = noise();
      const hp = raw - hatHp;
      hatHp = hatHp * 0.85 + raw * 0.15;
      const amp = posInBar % 2 === 0 ? 0.13 : 0.08;
      buf[idx] += hp * amp * Math.exp(-t * 48);
    }

    step++;
  }

  masterBgmBuffer(buf, 0.26, 0.88);
  return writeMonoWav(buf, rate, outWavPath);
}
