import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { VI_VOICE_PRESETS, getMediaBinaries } from '../../core/config.mjs';
import { saveJsonAtomic } from '../../core/cache.mjs';

const SAMPLE_RATE = 48000;

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Khôi phục dấu câu (, . ? ! : ;) và đánh dấu *từ khóa* từ kịch bản gốc sang mảng WordBoundary trả về từ Edge TTS
 */
function alignPunctuationAndEmphasis(rawScript, edgeWords) {
  const normalizedScript = rawScript.replace(/\*([^*]+)\*/g, (_, phrase) =>
    phrase
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(w => `*${w}*`)
      .join(' ')
  );

  const sourceTokens = normalizedScript
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(tok => {
      const starred = /^\*.+\*[,.;:?!…]?$/.test(tok);
      const core = tok.replace(/^\*|\*(?=[,.;:?!…]*$)/g, '');
      const norm = core.replace(/[^\p{L}\d]/gu, '').toLowerCase();
      return { raw: tok, core, norm, starred };
    });

  let srcCursor = 0;
  return edgeWords.map(ew => {
    const ewNorm = String(ew.word || '').replace(/[^\p{L}\d]/gu, '').toLowerCase();
    let matched = null;

    for (let look = 0; look < 5 && srcCursor + look < sourceTokens.length; look++) {
      const cand = sourceTokens[srcCursor + look];
      if (cand.norm === ewNorm || (ewNorm && cand.norm.includes(ewNorm))) {
        matched = cand;
        srcCursor = srcCursor + look + 1;
        break;
      }
    }

    const displayWord = matched ? matched.core : ew.word;
    return {
      word: matched?.starred ? `*${displayWord}*` : displayWord,
      start: ew.start,
      end: ew.end
    };
  });
}

/**
 * Chuẩn hóa văn bản đưa vào Edge TTS (loại bỏ dấu *nhấn mạnh* và dấu ba chấm dễ gây ngắt luồng WebSocket)
 */
function prepareSpokenScript(script) {
  return script
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\.{2,}|…/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeToPcm48k(ffmpegExe, audioPath) {
  const res = spawnSync(
    ffmpegExe,
    ['-v', 'error', '-i', audioPath, '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1'],
    { maxBuffer: 32 * 1024 * 1024, windowsHide: true }
  );
  if (res.error || res.status !== 0) {
    throw new Error(`Không giải mã được âm thanh TTS: ${res.stderr?.toString() || res.error?.message}`);
  }
  return res.stdout;
}

function trimPcmSilence(pcmBuf) {
  const totalSamples = Math.floor(pcmBuf.length / 2);
  if (totalSamples === 0) return { pcm: pcmBuf, trimStartSec: 0 };

  const threshold = 220;
  let first = -1;
  let last = -1;

  for (let i = 0; i < totalSamples; i++) {
    if (Math.abs(pcmBuf.readInt16LE(i * 2)) > threshold) {
      first = i;
      break;
    }
  }
  for (let i = totalSamples - 1; i >= 0; i--) {
    if (Math.abs(pcmBuf.readInt16LE(i * 2)) > threshold) {
      last = i;
      break;
    }
  }

  if (first === -1 || last <= first) {
    return { pcm: pcmBuf, trimStartSec: 0 };
  }

  const startSample = Math.max(0, first - Math.round(0.04 * SAMPLE_RATE));
  const endSample = Math.min(totalSamples - 1, last + Math.round(0.08 * SAMPLE_RATE));
  const sliced = pcmBuf.subarray(startSample * 2, (endSample + 1) * 2);

  return {
    pcm: sliced,
    trimStartSec: startSample / SAMPLE_RATE
  };
}

function buildWavFromPcm48k(pcmBuffer) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/**
 * Chèn khoảng lặng lấy hơi tự nhiên giữa các câu vào vùng yên tĩnh nhất của PCM 48kHz
 * Đồng thời tịnh tiến mốc thời gian WordBoundary phía sau tương ứng.
 */
function insertNaturalSentenceBreaths(pcmBuf, words) {
  const totalSamples = Math.floor(pcmBuf.length / 2);
  if (totalSamples === 0 || words.length < 2) {
    return { pcm: pcmBuf, words };
  }

  // Giữ bản sao mốc gốc (trước khi tịnh tiến) để dò chỉ số sample chính xác trong pcmBuf
  const rawWords = words.map(w => ({ ...w }));
  const shiftedWords = words.map(w => ({ ...w }));
  const insertions = [];
  let cumulativeExtraSec = 0;

  for (let i = 0; i < rawWords.length - 1; i++) {
    const clean = rawWords[i].word.replace(/\*+$/g, '');
    if (!/[.?!…]$/.test(clean)) continue;

    const targetGap = /[?!]$/.test(clean) ? 0.44 : 0.35;
    const currentGap = rawWords[i + 1].start - rawWords[i].end;
    if (currentGap >= targetGap) continue;

    const extraSec = Number(Math.min(0.3, targetGap - currentGap).toFixed(3));
    if (extraSec <= 0.02) continue;

    const s0 = Math.max(0, Math.min(totalSamples - 1, Math.floor(rawWords[i].end * SAMPLE_RATE)));
    const s1 = Math.max(
      s0 + 1,
      Math.min(totalSamples - 1, Math.floor(Math.max(rawWords[i].end + 0.02, rawWords[i + 1].start) * SAMPLE_RATE))
    );

    let splitSample = s0;
    let minAmp = Infinity;
    for (let idx = s0; idx <= s1; idx++) {
      const amp = Math.abs(pcmBuf.readInt16LE(idx * 2));
      if (amp < minAmp) {
        minAmp = amp;
        splitSample = idx;
      }
    }

    insertions.push({
      splitSample,
      extraSamples: Math.round(extraSec * SAMPLE_RATE)
    });

    cumulativeExtraSec += extraSec;
    for (let k = i + 1; k < shiftedWords.length; k++) {
      shiftedWords[k].start = Number((shiftedWords[k].start + extraSec).toFixed(3));
      shiftedWords[k].end = Number((shiftedWords[k].end + extraSec).toFixed(3));
    }
  }

  if (insertions.length === 0) {
    return { pcm: pcmBuf, words: shiftedWords, extraSec: 0 };
  }

  const outChunks = [];
  let cursorSample = 0;
  for (const ins of insertions) {
    const split = Math.max(cursorSample, ins.splitSample);
    if (split > cursorSample) {
      outChunks.push(pcmBuf.subarray(cursorSample * 2, split * 2));
    }
    outChunks.push(Buffer.alloc(ins.extraSamples * 2));
    cursorSample = split;
  }
  if (cursorSample < totalSamples) {
    outChunks.push(pcmBuf.subarray(cursorSample * 2));
  }

  return {
    pcm: Buffer.concat(outChunks),
    words: shiftedWords,
    extraSec: Number(cumulativeExtraSec.toFixed(3))
  };
}

/**
 * Tạo giọng đọc Podcast Tiếng Việt tự nhiên (Single-Shot Edge TTS + Smart PCM Sentence Breathing)
 * Xuất file WAV 48kHz sạch + mảng Word Timestamps khớp từng mili-giây
 */
export async function synthesizeEdgeVietnamese({
  script,
  voiceId = 'nam-tram',
  rate,
  pitch,
  outAudioPath,
  outWordsPath
}) {
  if (!script || !script.trim()) {
    throw new Error('Kịch bản lời thoại (script) đang trống.');
  }

  const preset = VI_VOICE_PRESETS[voiceId];
  const resolvedVoice = preset?.id || voiceId;
  const voiceLocale = preset?.locale || 'vi-VN';
  const effectiveRate = rate ?? preset?.rate ?? '-2%';
  const effectivePitch = pitch ?? preset?.pitch ?? '-2Hz';
  const { ffmpeg } = getMediaBinaries();

  const spokenText = prepareSpokenScript(script);
  const safeSsmlInput = escapeXml(spokenText);

  let rawPcm = null;
  let trimStartSec = 0;
  let alignedWords = [];
  let lastError = null;

  for (let attempt = 1; attempt <= 4; attempt++) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stickman-edgetts-'));
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 30000 });

    try {
      await tts.setMetadata(resolvedVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
        wordBoundaryEnabled: true,
        sentenceBoundaryEnabled: false,
        voiceLocale
      });

      const { audioFilePath, metadataFilePath } = await tts.toFile(tmpDir, safeSsmlInput, {
        rate: effectiveRate,
        pitch: effectivePitch
      });

      const decoded = decodeToPcm48k(ffmpeg, audioFilePath);
      const trimmed = trimPcmSilence(decoded);
      rawPcm = trimmed.pcm;
      trimStartSec = trimmed.trimStartSec;

      let rawWords = [];
      if (metadataFilePath && fs.existsSync(metadataFilePath)) {
        const meta = JSON.parse(fs.readFileSync(metadataFilePath, 'utf8'));
        const rawBoundaries = (meta.Metadata || []).filter(m => m.Type === 'WordBoundary' && m.Data);
        rawWords = rawBoundaries
          .map(m => {
            const startSec = Math.max(0, Number(((m.Data.Offset / 1e7) - trimStartSec).toFixed(3)));
            const durSec = Math.max(0.04, Number((m.Data.Duration / 1e7).toFixed(3)));
            return {
              word: String(m.Data.text?.Text || '').trim(),
              start: startSec,
              end: Number((startSec + durSec).toFixed(3))
            };
          })
          .filter(w => w.word.length > 0);
      }

      alignedWords = alignPunctuationAndEmphasis(script, rawWords);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (attempt < 4) {
        await new Promise(r => setTimeout(r, 700 * attempt));
      }
    } finally {
      try {
        const sock = tts._ws;
        tts.close();
        sock?.terminate?.();
      } catch { /* ignore */ }
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  if (lastError || !rawPcm) {
    throw lastError || new Error('Edge TTS không tạo được dữ liệu âm thanh.');
  }

  const { pcm: finalPcm, words: allWords } = insertNaturalSentenceBreaths(rawPcm, alignedWords);
  const wavBuffer = buildWavFromPcm48k(finalPcm);

  fs.mkdirSync(path.dirname(outAudioPath), { recursive: true });
  if (/\.mp3$/i.test(outAudioPath)) {
    const tmpWav = `${outAudioPath}.tmp.wav`;
    fs.writeFileSync(tmpWav, wavBuffer);
    try {
      const enc = spawnSync(
        ffmpeg,
        ['-v', 'error', '-y', '-i', tmpWav, '-c:a', 'libmp3lame', '-b:a', '192k', outAudioPath],
        { encoding: 'utf8', windowsHide: true }
      );
      if (enc.error || enc.status !== 0) {
        throw new Error(`Lỗi mã hóa MP3 từ WAV: ${enc.stderr || enc.error?.message}`);
      }
    } finally {
      try { fs.unlinkSync(tmpWav); } catch { /* ignore */ }
    }
  } else {
    fs.writeFileSync(outAudioPath, wavBuffer);
  }

  if (outWordsPath) {
    saveJsonAtomic(outWordsPath, {
      provider: 'msedge-tts-breath',
      voiceId: resolvedVoice,
      voiceLocale,
      rate: effectiveRate,
      pitch: effectivePitch,
      generatedAt: new Date().toISOString(),
      words: allWords
    });
  }

  return {
    audioPath: outAudioPath,
    wordsPath: outWordsPath,
    words: allWords,
    voiceId: resolvedVoice
  };
}
