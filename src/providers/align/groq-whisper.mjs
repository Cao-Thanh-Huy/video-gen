import fs from 'node:fs';
import path from 'node:path';
import { saveJsonAtomic } from '../../core/cache.mjs';

/**
 * Đồng bộ phụ đề từng từ Tiếng Việt siêu tốc (~1 giây) bằng Groq Cloud Whisper Free Tier
 * Phù hợp khi bạn dùng file thu âm giọng thật hoặc audio từ Gemini TTS.
 */
export async function alignWithGroqWhisper({
  audioPath,
  outWordsPath,
  language = 'vi',
  model = 'whisper-large-v3-turbo'
}) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('Thiếu GROQ_API_KEY trong .env để chạy Groq Whisper Cloud (hoặc dùng --provider local để chạy faster-whisper trên máy).');
  }
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Không tìm thấy file âm thanh: ${audioPath}`);
  }

  const bytes = fs.readFileSync(audioPath);
  const form = new FormData();
  form.append('file', new Blob([bytes]), path.basename(audioPath));
  form.append('model', model);
  form.append('language', language);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(60000)
  });

  if (!res.ok) {
    throw new Error(`Groq Whisper API lỗi HTTP ${res.status}`);
  }

  const data = await res.json();
  const words = (data.words || [])
    .filter(w => w.word && w.end > w.start)
    .map(w => ({
      word: String(w.word).trim(),
      start: Number(Number(w.start).toFixed(3)),
      end: Number(Number(w.end).toFixed(3))
    }));

  if (!words.length) {
    throw new Error('Groq Whisper không trả về mốc từ nào. Hãy kiểm tra lại âm thanh.');
  }

  if (outWordsPath) {
    saveJsonAtomic(outWordsPath, {
      provider: 'groq-whisper',
      model,
      language,
      generatedAt: new Date().toISOString(),
      words
    });
  }

  return { words, wordsPath: outWordsPath };
}
