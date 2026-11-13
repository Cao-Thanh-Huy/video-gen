import fs from 'node:fs';
import path from 'node:path';
import { sha256, saveJsonAtomic } from '../../core/cache.mjs';

/**
 * Bộ 3 Adapter Tạo Ảnh Đạo Cụ / Bối Cảnh Minh Họa (AI Image Generation)
 * 1. Pollinations.ai (Flux — 100% Free không cần API Key, sẵn sàng chạy ngay)
 * 2. Google Gemini Image (Free Tier AI Studio — hỗ trợ ảnh tham chiếu --reference giữ đồng nhất nhân vật)
 * 3. Cloudflare Workers AI (Free 100k neurons/ngày — Flux-1-schnell cực nhanh)
 */

export async function generateImagePollinations({
  prompt,
  outPath,
  width = 1024,
  height = 1024,
  seed = 42,
  model = 'flux'
}) {
  const encoded = encodeURIComponent(prompt.trim());
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&seed=${seed}&model=${model}&nologo=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!res.ok) {
    throw new Error(`Pollinations Image API trả về HTTP ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);

  const receiptPath = `${outPath}.receipt.json`;
  saveJsonAtomic(receiptPath, {
    provider: 'pollinations',
    model,
    seed,
    width,
    height,
    prompt,
    sha256: sha256(bytes),
    generatedAt: new Date().toISOString()
  });

  return { outPath, receiptPath };
}

export async function generateImageGemini({
  prompt,
  outPath,
  referencePaths = [],
  model = 'gemini-2.0-flash-preview-image-generation'
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Thiếu GEMINI_API_KEY trong .env để dùng Gemini Image.');
  }

  const parts = [{ text: prompt.trim() }];
  for (const ref of referencePaths) {
    const abs = path.resolve(ref);
    const mimeType = /\.png$/i.test(abs) ? 'image/png' : 'image/jpeg';
    parts.push({
      inlineData: {
        mimeType,
        data: fs.readFileSync(abs).toString('base64')
      }
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      }),
      signal: AbortSignal.timeout(120000)
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini Image API lỗi HTTP ${res.status}`);
  }

  const data = await res.json();
  const candidates = data.candidates?.[0]?.content?.parts || [];
  const imgPart = candidates.map(p => p.inlineData || p.inline_data).find(p => p?.mimeType?.startsWith('image/'));
  if (!imgPart?.data) {
    throw new Error('Gemini không trả về dữ liệu ảnh.');
  }

  const bytes = Buffer.from(imgPart.data, 'base64');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);

  const receiptPath = `${outPath}.receipt.json`;
  saveJsonAtomic(receiptPath, {
    provider: 'gemini-image',
    model,
    prompt,
    references: referencePaths,
    sha256: sha256(bytes),
    generatedAt: new Date().toISOString()
  });

  return { outPath, receiptPath };
}

export async function generateImageCloudflare({
  prompt,
  outPath,
  model = '@cf/black-forest-labs/flux-1-schnell'
}) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) {
    throw new Error('Thiếu CLOUDFLARE_ACCOUNT_ID hoặc CLOUDFLARE_API_TOKEN trong .env.');
  }

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prompt: prompt.trim(), num_steps: 4 }),
      signal: AbortSignal.timeout(90000)
    }
  );

  if (!res.ok) {
    throw new Error(`Cloudflare Workers AI lỗi HTTP ${res.status}`);
  }

  const json = await res.json();
  const b64 = json.result?.image;
  if (!b64) throw new Error('Cloudflare AI không trả về dữ liệu base64 image.');

  const bytes = Buffer.from(b64, 'base64');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);

  const receiptPath = `${outPath}.receipt.json`;
  saveJsonAtomic(receiptPath, {
    provider: 'cloudflare-workers-ai',
    model,
    prompt,
    sha256: sha256(bytes),
    generatedAt: new Date().toISOString()
  });

  return { outPath, receiptPath };
}
