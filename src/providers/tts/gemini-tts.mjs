import fs from 'node:fs';
import path from 'node:path';

function pcmToWavBuffer(pcmBuffer, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/**
 * Tạo giọng đọc Tiếng Việt qua Google AI Studio (Gemini 2.5 Flash TTS Free Tier)
 * Lưu ý: Gemini TTS không trả về word-timestamps trực tiếp, nên sau bước này
 * hệ thống sẽ tự gọi Groq Whisper hoặc Faster-Whisper để căn chỉnh từng từ.
 */
export async function synthesizeGeminiSpeech({
  script,
  voiceName = 'Kore',
  model = 'gemini-2.5-flash-preview-tts',
  outAudioPath
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Thiếu GEMINI_API_KEY trong file .env để dùng Gemini TTS (hoặc dùng --provider edge miễn phí không cần key).');
  }

  const cleanText = script.replace(/\*([^*]+)\*/g, '$1').trim();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: cleanText }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName }
            }
          }
        }
      }),
      signal: AbortSignal.timeout(120000)
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini TTS trả về lỗi HTTP ${res.status}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.map(p => p.inlineData || p.inline_data).find(p => p?.mimeType?.startsWith('audio/'));
  if (!audioPart?.data) {
    throw new Error('Gemini TTS không trả về dữ liệu âm thanh.');
  }

  const pcm = Buffer.from(audioPart.data, 'base64');
  const rate = Number(audioPart.mimeType.match(/rate=(\d+)/)?.[1] || 24000);
  const wavBuf = pcmToWavBuffer(pcm, rate);

  const wavOut = outAudioPath.replace(/\.\w+$/, '.wav');
  fs.mkdirSync(path.dirname(wavOut), { recursive: true });
  fs.writeFileSync(wavOut, wavBuf);

  return { audioPath: wavOut, voiceId: voiceName, model };
}
