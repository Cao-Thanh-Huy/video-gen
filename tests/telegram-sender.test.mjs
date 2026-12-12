import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildEpisodeCaption,
  buildPinnedCommentCaption,
  buildPublishDescription,
  buildPublishTitle,
  parsePrivateChatId,
  resolvePublishHashtags,
  sendProjectToTelegram,
  verifyPrivateChat
} from '../src/pipeline/telegram-sender.mjs';

test('parsePrivateChatId: chấp nhận ID cá nhân số dương, chặn tuyệt đối nhóm/kênh/danh sách', () => {
  assert.equal(parsePrivateChatId('1663826938'), '1663826938');
  assert.equal(parsePrivateChatId(1663826938), '1663826938');

  // Chặn ID âm (group / supergroup / channel)
  assert.throws(() => parsePrivateChatId('-1001234567890'), /không phải chat riêng/);
  assert.throws(() => parsePrivateChatId('-456789123'), /không phải chat riêng/);
  // Chặn @channel username
  assert.throws(() => parsePrivateChatId('@my_channel'), /không phải chat riêng/);
  // Chặn danh sách nhiều chat ID
  assert.throws(() => parsePrivateChatId('1663826938,-100123456'), /không phải chat riêng/);
  assert.throws(() => parsePrivateChatId('1663826938, 999999999'), /không phải chat riêng/);
  // Chặn rỗng / ký tự lạ
  assert.throws(() => parsePrivateChatId(''), /Thiếu TELEGRAM_CHAT_ID/);
  assert.throws(() => parsePrivateChatId('abc123'), /không hợp lệ/);
});

test('verifyPrivateChat: chỉ cho phép chat.type === "private", chặn group/supergroup/channel', async () => {
  const makeFetch = chatType => async url => {
    if (url.endsWith('/getMe')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { id: 8670558218, username: 'TestBot', first_name: 'Test' } })
      };
    }
    if (url.endsWith('/getChat')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { id: 1663826938, type: chatType, username: 'owner', first_name: 'Owner' } })
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const ok = await verifyPrivateChat('123:ABC', '1663826938', { fetchImpl: makeFetch('private') });
  assert.equal(ok.chat.type, 'private');
  assert.equal(ok.chat.id, '1663826938');

  for (const blockedType of ['group', 'supergroup', 'channel']) {
    await assert.rejects(
      () => verifyPrivateChat('123:ABC', '1663826938', { fetchImpl: makeFetch(blockedType) }),
      /KHÓA AN TOÀN/
    );
  }
});

test('sendProjectToTelegram: xác thực private trước, gửi đúng 3 tin nhắn (video+tiêu đề, mô tả, thumbnail)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-tg-test-'));
  try {
    const outDir = path.join(tmpDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'episode.json'), JSON.stringify({ title: 'Bão Tin Nvidia & 3 Lệnh Mở Màn · Vốn $1,000' }));
    fs.writeFileSync(path.join(tmpDir, 'mt5-context.json'), JSON.stringify({
      ledgerStats: { closedCount: 3, targetTrades: 100, netProfit: -94.58, totalR: -2.83, currentBalance: 905.44, maxDrawdownPct: 9.5 },
      trades: [
        { tradeNo: 1, symbol: 'USDJPY', side: 'BUY', netProfit: -4.55, rMultiple: -0.73, exitReason: 'BOT_EXIT' }
      ]
    }));
    fs.writeFileSync(path.join(outDir, 'film.mp4'), Buffer.alloc(2048, 0x42));
    fs.writeFileSync(path.join(outDir, 'thumbnail.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'film-report.json'), JSON.stringify({ durationSec: 48.5, resolution: '1920x1080' }));

    const calls = [];
    const mockFetch = async (url, init) => {
      const method = url.split('/').pop();
      let chatIdSent = null;
      let caption = null;
      let text = null;
      if (init?.body instanceof FormData) {
        chatIdSent = init.body.get('chat_id');
        caption = init.body.get('caption');
      } else if (typeof init?.body === 'string') {
        const parsed = JSON.parse(init.body);
        chatIdSent = parsed.chat_id;
        text = parsed.text;
      }
      calls.push({ method, chatIdSent, caption, text });
      if (method === 'getMe') {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1, username: 'SpotBot', first_name: 'Spot' } }) };
      }
      if (method === 'getChat') {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1663826938, type: 'private', username: 'huy' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: calls.length * 10 } }) };
    };

    const res = await sendProjectToTelegram(
      tmpDir,
      { token: '123:TEST', chatId: '1663826938', mode: 'video', sendThumb: true, sendPost: true },
      { fetchImpl: mockFetch }
    );

    assert.equal(res.status, 'ok');
    assert.equal(res.chatType, 'private');
    assert.equal(res.chatId, '1663826938');
    // Đúng 3 message: (1) video + tiêu đề đăng, (2) mô tả, (3) thumbnail
    assert.deepEqual(res.sent.map(s => s.kind), ['video', 'description', 'thumbnail']);

    const methods = calls.map(c => c.method);
    assert.ok(methods.indexOf('getChat') < methods.indexOf('sendVideo'), 'Phải kiểm tra getChat trước sendVideo');
    const videoCall = calls.find(c => c.method === 'sendVideo');
    const descCall = calls.find(c => c.method === 'sendMessage');
    const thumbCall = calls.find(c => c.method === 'sendPhoto');

    const [firstLine, ...restLines] = videoCall.caption.split('\n');
    assert.ok(firstLine.includes('Bão Tin Nvidia'), 'Dòng 1 caption video phải là tiêu đề đăng sạch (cho YouTube Title)');
    assert.ok(!firstLine.includes('#'), 'Dòng 1 tiêu đề không lẫn hashtag');
    assert.ok(!videoCall.caption.includes('1920x1080'), 'Caption video không nhồi thông số kỹ thuật');
    const tagLine = restLines.filter(Boolean).join(' ');
    assert.ok(tagLine.includes('#MT5') && tagLine.includes('#HanhTrinh100Lenh') && tagLine.includes('#USDJPY') && tagLine.includes('#trending'), 'Caption video phải kèm tối đa 5 hashtag trọng tâm có #trending');
    assert.ok((tagLine.match(/#/g) || []).length <= 5, 'Caption video chỉ gắn tối đa 5 hashtag trọng tâm');
    assert.ok(descCall.text.includes('Lệnh #001'), 'Tin nhắn 2 phải chứa mô tả lệnh thật');
    assert.ok(!descCall.text.includes('BOT_EXIT'), 'Tin nhắn 2 không được lộ mã BOT_EXIT');
    assert.ok(descCall.text.includes('https://social.tp-redirect.com/s/YleLoAjg'), 'Tin nhắn 2 phải kèm link XM Copy Trading mặc định');
    const descLastLine = descCall.text.trim().split('\n').at(-1);
    assert.ok(descLastLine.includes('#MT5 #PhanTichKyThuat #HanhTrinh100Lenh') && descLastLine.includes('#trending'), 'Tin nhắn 2 giữ đúng cụm <= 5 hashtag có #trending với 3 tag đầu ưu tiên YouTube');
    assert.ok((descLastLine.match(/#/g) || []).length <= 5, 'Tin nhắn 2 chỉ gắn tối đa 5 hashtag');
    assert.ok(!descCall.text.includes('TIÊU ĐỀ ĐĂNG'), 'Tin nhắn 2 chỉ chứa mô tả, không lặp tiêu đề');
    assert.ok(thumbCall, 'Tin nhắn 3 phải gửi ảnh thumbnail');
    assert.equal(thumbCall.caption, null, 'Tin nhắn 3 ảnh thumbnail không chèn caption thừa');

    for (const c of calls.filter(x => x.method !== 'getMe')) {
      assert.equal(c.chatIdSent, '1663826938');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildPublishTitle & buildPublishDescription & resolvePublishHashtags: chuẩn đa nền tảng tối đa 5 hashtag có #trending', () => {
  const title = buildPublishTitle({
    episode: {
      title: 'Tập 1 Test',
      hashtags: ['#MT5', '#PhanTichKyThuat', '#HanhTrinh100Lenh', '#Nvidia', '#Bitcoin', '#ETH', '#QuanTriVon']
    },
    mt5Context: { ledgerStats: { closedCount: 3, targetTrades: 100 } }
  });
  const titleLines = title.split('\n\n');
  assert.equal(titleLines.length, 2, 'Tiêu đề và cụm hashtag phải tách bằng 1 dòng trống');
  assert.ok(titleLines[0].includes('Tập 1 Test'));
  assert.ok(titleLines[0].includes('003/100'));
  assert.ok(!titleLines[0].includes('#'));
  assert.equal(titleLines[1], '#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #Nvidia #trending');

  const tagsFromDesc = resolvePublishHashtags({
    episode: { publishDescription: 'Nội dung mẫu\n\n#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #Nvidia #Bitcoin #ETH' },
    limit: 5
  });
  assert.deepEqual(tagsFromDesc, ['#MT5', '#PhanTichKyThuat', '#HanhTrinh100Lenh', '#Nvidia', '#trending']);

  // Mô tả có sẵn 10 tag cũ vẫn tự chuẩn hóa về đúng tối đa 5 tag kèm #trending
  const normalizedDesc = buildPublishDescription({
    episode: {
      title: 'Tập 1 Test',
      publishDescription: 'Lệnh #001 thật.\n\nLưu ý: Nhật ký.\n\n#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #Nvidia #Bitcoin #ETH #USDJPY'
    }
  });
  const footerTags = normalizedDesc.trim().split('\n').at(-1);
  assert.equal(footerTags, '#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #Nvidia #trending');
  assert.ok(normalizedDesc.includes('Lệnh #001 thật.'), 'Không được xóa #001 trong thân mô tả');

  const desc = buildPublishDescription({
    episode: { title: 'Tập 1 Test' },
    mt5Context: { trades: [], ledgerStats: null }
  });
  assert.ok(desc.includes('#MT5 #PhanTichKyThuat #HanhTrinh100Lenh') && desc.includes('#trending'));
  assert.ok(!desc.includes('TIÊU ĐỀ ĐĂNG'));
});

test('buildEpisodeCaption: giới hạn an toàn <= 1024 ký tự', () => {
  const cap = buildEpisodeCaption({
    slug: 'tap-01',
    title: 'A'.repeat(1200),
    durationSec: 55.2,
    resolution: '1920x1080',
    fileSizeBytes: 5 * 1024 * 1024
  });
  assert.ok(cap.length <= 1024);
});

test('sendProjectToTelegram: khi có output/history-chart-*.png thì Tin nhắn 2 gửi ảnh History Chart kèm caption ngắn có link XM Copy Trading', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-tg-hist-'));
  try {
    const outDir = path.join(tmpDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'episode.json'), JSON.stringify({
      title: '2 Bẫy Tâm Lý · Mốc 032/100',
      publishTitle: 'Tập 8 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: 2 Bẫy Tâm Lý (+$8.87)',
      thumbnail: { episodeNo: 8 }
    }));
    fs.writeFileSync(path.join(tmpDir, 'mt5-context.json'), JSON.stringify({
      ledgerStats: { closedCount: 32, targetTrades: 100, currentBalance: 893.32 },
      trades: [{ tradeNo: 32, symbol: 'USDJPY', side: 'BUY', netProfit: 8.87, rMultiple: 1.13 }]
    }));
    fs.writeFileSync(path.join(outDir, 'film.mp4'), Buffer.alloc(1024, 0x42));
    fs.writeFileSync(path.join(outDir, 'history-chart-032.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'thumbnail.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'film-report.json'), JSON.stringify({ durationSec: 104.1, resolution: '1080x1350' }));

    const calls = [];
    const mockFetch = async (url, init) => {
      const method = url.split('/').pop();
      let caption = null;
      if (init?.body instanceof FormData) caption = init.body.get('caption');
      calls.push({ method, caption });
      if (method === 'getMe') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1, username: 'SpotBot' } }) };
      if (method === 'getChat') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1663826938, type: 'private', username: 'huy' } }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: calls.length * 10 } }) };
    };

    const res = await sendProjectToTelegram(
      tmpDir,
      { token: '123:TEST', chatId: '1663826938', mode: 'video', sendThumb: true, sendPost: true },
      { fetchImpl: mockFetch }
    );
    assert.deepEqual(res.sent.map(s => s.kind), ['video', 'history-chart', 'thumbnail']);
    const photoCalls = calls.filter(c => c.method === 'sendPhoto');
    assert.equal(photoCalls.length, 2, 'Gửi 1 ảnh History Chart (kèm caption ngắn) + 1 ảnh Thumbnail (không caption)');
    assert.ok(photoCalls[0].caption.includes('Lịch sử lệnh thật MT5 Tập 8 (#032: +$8.87 | Số dư: $893.32 | 032/100)'));
    assert.ok(photoCalls[0].caption.includes('https://social.tp-redirect.com/s/YleLoAjg'));
    assert.ok(!photoCalls[0].caption.includes('BOT_EXIT'));
    assert.equal(photoCalls[1].caption, null);

    const cap = buildPinnedCommentCaption({
      episode: { thumbnail: { episodeNo: 8 } },
      mt5Context: { ledgerStats: { closedCount: 32, targetTrades: 100, currentBalance: 893.32 }, trades: [{ tradeNo: 32, netProfit: 8.87 }] }
    });
    assert.ok(cap.length < 320, 'Caption bình luận ghim phải ngắn gọn');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sendProjectToTelegram: khi tập có nhiều lệnh (nhiều file history-chart-*.png) thì gửi trọn album sendMediaGroup kèm caption ngắn', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-tg-album-'));
  try {
    const outDir = path.join(tmpDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'episode.json'), JSON.stringify({
      title: 'Tập 9 Test Nhiều Lệnh',
      publishTitle: 'Tập 9 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: Test (+$12.00)',
      thumbnail: { episodeNo: 9 }
    }));
    fs.writeFileSync(path.join(tmpDir, 'mt5-context.json'), JSON.stringify({
      ledgerStats: { closedCount: 35, targetTrades: 100, currentBalance: 905.32 },
      trades: [
        { tradeNo: 33, symbol: 'USDJPY', side: 'BUY', netProfit: -2.00, rMultiple: -0.3 },
        { tradeNo: 34, symbol: 'ETHUSD', side: 'SELL', netProfit: 6.00, rMultiple: 1.1 },
        { tradeNo: 35, symbol: 'BTCUSD', side: 'BUY', netProfit: 8.00, rMultiple: 1.4 }
      ]
    }));
    fs.writeFileSync(path.join(outDir, 'film.mp4'), Buffer.alloc(1024, 0x42));
    fs.writeFileSync(path.join(outDir, 'history-chart-033.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'history-chart-034.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'history-chart-035.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'thumbnail.png'), Buffer.alloc(512, 0x89));
    fs.writeFileSync(path.join(outDir, 'film-report.json'), JSON.stringify({ durationSec: 95.0, resolution: '1080x1350' }));

    const calls = [];
    const mockFetch = async (url, init) => {
      const method = url.split('/').pop();
      let media = null;
      let attached = [];
      if (init?.body instanceof FormData) {
        if (init.body.get('media')) media = JSON.parse(init.body.get('media'));
        for (const k of ['photo_0', 'photo_1', 'photo_2']) {
          if (init.body.get(k)) attached.push(k);
        }
      }
      calls.push({ method, media, attached });
      if (method === 'getMe') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1, username: 'SpotBot' } }) };
      if (method === 'getChat') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1663826938, type: 'private', username: 'huy' } }) };
      if (method === 'sendMediaGroup') {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: [{ message_id: 21 }, { message_id: 22 }, { message_id: 23 }] }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: calls.length * 10 } }) };
    };

    const res = await sendProjectToTelegram(
      tmpDir,
      { token: '123:TEST', chatId: '1663826938', mode: 'video', sendThumb: true, sendPost: true },
      { fetchImpl: mockFetch }
    );
    const mg = calls.find(c => c.method === 'sendMediaGroup');
    assert.ok(mg, 'Phải dùng sendMediaGroup khi có nhiều ảnh History Chart');
    assert.equal(mg.media.length, 3);
    assert.deepEqual(mg.attached, ['photo_0', 'photo_1', 'photo_2']);
    assert.ok(mg.media[0].caption.includes('#033-#035: +$12.00'));
    assert.ok(mg.media[0].caption.includes('https://social.tp-redirect.com/s/YleLoAjg'));
    assert.equal(mg.media[1].caption, undefined);
    assert.deepEqual(res.sent.map(s => s.kind), ['video', 'history-chart', 'history-chart', 'history-chart', 'thumbnail']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sendProjectToTelegram: hỗ trợ ghi đè videoPath và thumbPath (9:16 Claymation) với đúng kích thước thật từ probe', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-tg-clay-'));
  try {
    const outDir = path.join(tmpDir, 'output');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'episode.json'), JSON.stringify({
      title: 'Tập 7 Claymation',
      publishTitle: 'Tập 7 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: Test Clay (-$42.85)',
      thumbnail: { episodeNo: 7 }
    }));
    // film-report.json cũ ở tỷ lệ 4:5 không được làm méo video 9:16 truyền qua videoPath
    fs.writeFileSync(path.join(outDir, 'film-report.json'), JSON.stringify({ durationSec: 120.0, resolution: '1080x1350' }));
    const customVideo = path.join(tmpDir, 'clay-9x16.mp4');
    const customThumb = path.join(tmpDir, 'clay-thumb.png');
    fs.writeFileSync(customVideo, Buffer.alloc(1024, 0x42));
    fs.writeFileSync(customThumb, Buffer.alloc(512, 0x89));

    const calls = [];
    const mockFetch = async (url, init) => {
      const method = url.split('/').pop();
      const fields = {};
      if (init?.body instanceof FormData) {
        for (const k of ['width', 'height', 'duration']) {
          if (init.body.get(k) != null) fields[k] = init.body.get(k);
        }
      }
      calls.push({ method, fields });
      if (method === 'getMe') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1, username: 'SpotBot' } }) };
      if (method === 'getChat') return { ok: true, status: 200, json: async () => ({ ok: true, result: { id: 1663826938, type: 'private', username: 'huy' } }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: calls.length * 10 } }) };
    };
    const mockProbe = () => ({
      streams: [{ codec_type: 'video', width: 1080, height: 1920 }],
      format: { duration: '92.8' }
    });

    const res = await sendProjectToTelegram(
      tmpDir,
      { token: '123:TEST', chatId: '1663826938', mode: 'video', sendThumb: true, sendPost: false, videoPath: customVideo, thumbPath: customThumb },
      { fetchImpl: mockFetch, probeImpl: mockProbe }
    );
    const vCall = calls.find(c => c.method === 'sendVideo');
    assert.equal(vCall.fields.width, '1080');
    assert.equal(vCall.fields.height, '1920');
    assert.equal(vCall.fields.duration, '93');
    assert.equal(res.sent[0].file, customVideo);
    assert.equal(res.sent[1].file, customThumb);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
