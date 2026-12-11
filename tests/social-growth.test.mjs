import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { STUDIO_ROOT } from '../src/core/config.mjs';
import { buildPlatformPayloads, validateBrandCompliance } from '../src/social/content-adapter.mjs';
import {
  appendMetricSnapshot,
  createEmptySocialLedger,
  ingestStudioCsv,
  loadSocialLedger,
  saveSocialLedger,
  upsertEpisodePost
} from '../src/social/social-ledger.mjs';
import {
  computeEpisodeScores,
  formatWeeklyTelegramDigest,
  generateChannelPlaybook,
  suggestNextEpisodeBrief
} from '../src/social/growth-coach.mjs';
import { fetchYouTubeMetrics, publishYouTubeVideo } from '../src/social/adapters/youtube.mjs';
import { fetchFacebookMetrics, publishFacebookVideo } from '../src/social/adapters/facebook.mjs';
import { fetchTikTokMetrics, publishTikTokInboxDraft } from '../src/social/adapters/tiktok.mjs';
import { extractPlatformPostId, publishEpisode } from '../src/social/social-service.mjs';

test('validateBrandCompliance: chặn tuyệt đối Bot/EA/BOT_EXIT/emoji/link ngoài FB và kiểm tra <= 5 hashtag có #trending', () => {
  const clean = validateBrandCompliance({
    youtubeTitle: 'Tập 3 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: Phá Chuỗi Thua (+$9.30)',
    youtubeDescription: 'Nhật ký phân tích kỹ thuật.\n\nLưu ý: Đây là nhật ký kiểm chứng chiến lược giao dịch cá nhân trên MT5, không phải lời khuyên đầu tư tài chính.',
    facebookCaption: 'Tập 3 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: Phá Chuỗi Thua (+$9.30)\n\n#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #SP500 #trending',
    facebookFirstComment: 'Theo dõi nhật ký lệnh thực chiến tại Telegram: https://t.me/LEARNFROMEVERYTRADE',
    tiktokCaption: 'Tập 3 | Phá Chuỗi Thua\n\n#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #SP500 #trending',
    hashtags: ['#MT5', '#PhanTichKyThuat', '#HanhTrinh100Lenh', '#SP500', '#trending']
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.errors.length, 0);

  const bad = validateBrandCompliance({
    youtubeTitle: '🔥 Bot MT5 tự động chốt lời BOT_EXIT siêu đỉnh trên EA',
    youtubeDescription: 'Giao dịch tự động cực mạnh',
    facebookCaption: 'Xem ngay tại https://t.me/LEARNFROMEVERYTRADE',
    facebookFirstComment: 'ok',
    tiktokCaption: 'Link https://example.com',
    hashtags: ['#A', '#B', '#C', '#D', '#E', '#F']
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some(e => /Bot \/ Robot \/ EA/.test(e)));
  assert.ok(bad.errors.some(e => /emoji/i.test(e)));
  assert.ok(bad.errors.some(e => /Quá giới hạn hashtag/.test(e)));
  assert.ok(bad.errors.some(e => /Thiếu hashtag bắt buộc #trending/.test(e)));
  assert.ok(bad.errors.some(e => /Facebook caption không được chứa link ngoài/.test(e)));
  assert.ok(bad.errors.some(e => /TikTok caption không được chứa link ngoài/.test(e)));
});

test('buildPlatformPayloads: tạo payload chuẩn AGENTS.md trên tập thật tap-03-pha-chuoi-thua-sp500-4x5', () => {
  const tap3Dir = path.join(STUDIO_ROOT, 'projects', 'tap-03-pha-chuoi-thua-sp500-4x5');
  const payloads = buildPlatformPayloads(tap3Dir, { strict: true });

  assert.equal(payloads.compliance.ok, true);
  assert.ok(payloads.youtube.title.length <= 100);
  assert.equal(payloads.hashtags.length, 5);
  assert.equal(payloads.hashtags.at(-1), '#trending');
  assert.ok(!payloads.facebook.caption.includes('http'));
  assert.ok(payloads.facebook.firstComment.includes('https://t.me/LEARNFROMEVERYTRADE'));
  assert.ok(!payloads.tiktok.caption.includes('http'));
});

test('extractPlatformPostId: tách đúng ID từ mọi biến thể URL YouTube / Facebook / TikTok', () => {
  assert.equal(extractPlatformPostId('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s'), 'dQw4w9WgXcQ');
  assert.equal(extractPlatformPostId('youtube', 'https://www.youtube.com/shorts/AbCdEf12345'), 'AbCdEf12345');
  assert.equal(extractPlatformPostId('youtube', 'https://youtu.be/XyZ98765432'), 'XyZ98765432');
  assert.equal(extractPlatformPostId('facebook', 'https://www.facebook.com/123456/videos/987654321098765/'), '987654321098765');
  assert.equal(extractPlatformPostId('facebook', 'https://www.facebook.com/reel/555444333222111'), '555444333222111');
  assert.equal(extractPlatformPostId('tiktok', 'https://www.tiktok.com/@tradervn/video/7412345678901234567'), '7412345678901234567');
  assert.equal(extractPlatformPostId('youtube', 'rawVideoId99'), 'rawVideoId99');
});

test('social-ledger + ingestStudioCsv + growth-coach: chấm điểm, nạp CSV Studio, sinh playbook & gợi ý tập sau', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-social-test-'));
  try {
    const ledgerPath = path.join(tmpDir, 'social-ledger.json');
    const playbookPath = path.join(tmpDir, 'channel-playbook.json');
    const ledger = createEmptySocialLedger();

    upsertEpisodePost(ledger, 'tap-01-nvidia', 'youtube', {
      postId: 'yt001',
      publishedAt: '2026-11-24T13:00:00Z', // 20:00 VN
      status: 'published'
    });
    ledger.episodes[0].episodeNo = 1;
    ledger.episodes[0].creative = {
      slug: 'tap-01-nvidia',
      episodeNo: 1,
      hookCategory: 'loss-news',
      durationSec: 70,
      bgmPreset: 'B8'
    };
    appendMetricSnapshot(ledger, 'tap-01-nvidia', {
      platform: 'youtube',
      source: 'youtube-analytics-api',
      capturedAt: '2026-11-25T13:00:00Z',
      metrics: {
        views: 4200,
        likes: 240,
        comments: 42,
        shares: 25,
        avgViewDurationSec: 52,
        avgViewPct: 74.2,
        subscribersGained: 38
      },
      topComments: [
        { id: 'c1', author: 'Minh', text: 'Quản trị vốn 1000$ đặt SL khung M15 thế nào vậy bạn?', likes: 12 },
        { id: 'c2', author: 'An', text: 'Chiến lược vào lệnh có dùng chỉ báo gì không?', likes: 8 }
      ]
    });

    upsertEpisodePost(ledger, 'tap-02-usdjpy', 'youtube', {
      postId: 'yt002',
      publishedAt: '2026-11-26T05:00:00Z', // 12:00 VN
      status: 'published'
    });
    ledger.episodes[1].episodeNo = 2;
    ledger.episodes[1].creative = {
      slug: 'tap-02-usdjpy',
      episodeNo: 2,
      hookCategory: 'loss-discipline',
      durationSec: 98,
      bgmPreset: 'B1'
    };
    appendMetricSnapshot(ledger, 'tap-02-usdjpy', {
      platform: 'youtube',
      source: 'youtube-analytics-api',
      capturedAt: '2026-11-27T05:00:00Z',
      metrics: {
        views: 700,
        likes: 18,
        comments: 3,
        shares: 1,
        avgViewDurationSec: 29,
        avgViewPct: 29.5,
        subscribersGained: 1
      }
    });

    saveSocialLedger(ledger, ledgerPath);

    // Kiểm tra nạp YouTube Studio CSV bổ sung Impressions & CTR %
    const csvPath = path.join(tmpDir, 'yt-studio.csv');
    fs.writeFileSync(csvPath, [
      'Content,Video title,Views,Impressions,Impressions click-through rate (%),Average percentage viewed (%)',
      'yt001,"Tập 1 | Bão Tin Nvidia",4350,52000,7.4,75.0',
      'yt002,"Tập 2 | Trần 160 USDJPY",720,18000,2.1,30.0'
    ].join('\n'), 'utf8');

    const csvRes = ingestStudioCsv({ ledgerPath, platform: 'youtube', csvPath });
    assert.equal(csvRes.importedCount, 2);

    const reloaded = loadSocialLedger(ledgerPath);
    const { episodeRankings } = computeEpisodeScores(reloaded);
    assert.equal(episodeRankings[0].slug, 'tap-01-nvidia');
    assert.ok(episodeRankings[0].compositeScore > episodeRankings[1].compositeScore);

    const playbook = generateChannelPlaybook(reloaded, { savePath: playbookPath, write: true });
    assert.equal(fs.existsSync(playbookPath), true);
    assert.equal(playbook.bestHookCategories[0].category, 'loss-news');
    assert.equal(playbook.bestPublishHoursVn.youtube[0].hourVn, 20);
    assert.equal(playbook.durationPerformance[0].bucket, '66-85s');
    assert.ok(playbook.audienceInsights.topQuestions.length >= 2);
    assert.ok(playbook.underperformingAlerts.some(a => a.slug === 'tap-02-usdjpy'));

    const digest = formatWeeklyTelegramDigest(playbook);
    assert.ok(digest.includes('tap-01-nvidia'));
    assert.ok(!/[\p{Extended_Pictographic}]/u.test(digest));

    const brief = suggestNextEpisodeBrief({ playbook });
    assert.equal(brief.recommendedPublishSlotsVn.youtube, '20:00 VN');
    assert.equal(brief.creativeStrategy.targetDurationBucket, '66-85s');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('youtube adapter: chờ processingStatus=succeeded rồi mới gọi thumbnails.set & kéo Analytics API', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-yt-test-'));
  try {
    const mp4 = path.join(tmpDir, 'film.mp4');
    const thumb = path.join(tmpDir, 'thumbnail.png');
    fs.writeFileSync(mp4, Buffer.alloc(1024, 0x11));
    fs.writeFileSync(thumb, Buffer.alloc(256, 0x89));

    const trace = [];
    let pollCount = 0;
    const mockFetch = async (url, init) => {
      trace.push({ method: init?.method || 'GET', url });
      if (url.includes('oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'yt_access_tok' }) };
      }
      if (url.includes('upload/youtube/v3/videos?uploadType=resumable')) {
        return { ok: true, status: 200, headers: new Headers({ location: 'https://upload.mock/session-1' }), json: async () => ({}) };
      }
      if (url === 'https://upload.mock/session-1') {
        return { ok: true, status: 200, json: async () => ({ id: 'ytVid999', snippet: { publishedAt: '2026-11-28T13:00:00Z' } }) };
      }
      if (url.includes('youtube/v3/videos?part=processingDetails')) {
        pollCount++;
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [{ processingDetails: { processingStatus: pollCount >= 2 ? 'succeeded' : 'processing' } }] })
        };
      }
      if (url.includes('thumbnails/set?videoId=ytVid999')) {
        return { ok: true, status: 200, json: async () => ({ items: [{ default: { url: 'https://img/thumb.png' } }] }) };
      }
      if (url.includes('youtube/v3/videos?part=snippet,statistics')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{
              snippet: { publishedAt: '2026-11-28T13:00:00Z' },
              statistics: { viewCount: '1250', likeCount: '88', commentCount: '14' }
            }]
          })
        };
      }
      if (url.includes('youtubeanalytics.googleapis.com/v2/reports')) {
        if (url.includes('dimensions=insightTrafficSourceType')) {
          return { ok: true, status: 200, json: async () => ({ rows: [['SHORTS', 980, 740]] }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            columnHeaders: [
              { name: 'views' }, { name: 'estimatedMinutesWatched' }, { name: 'averageViewDuration' },
              { name: 'averageViewPercentage' }, { name: 'likes' }, { name: 'comments' }, { name: 'shares' }, { name: 'subscribersGained' }
            ],
            rows: [[1250, 910, 44, 62.5, 88, 14, 9, 12]]
          })
        };
      }
      if (url.includes('commentThreads')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 't1', snippet: { topLevelComment: { snippet: { authorDisplayName: 'Khang', textOriginal: 'Kỷ luật cắt lỗ quá chuẩn!', likeCount: 5 } } } }]
          })
        };
      }
      throw new Error(`Unexpected YT URL: ${url}`);
    };

    const env = { YOUTUBE_CLIENT_ID: 'cid', YOUTUBE_CLIENT_SECRET: 'csec', YOUTUBE_REFRESH_TOKEN: 'rtok' };
    const pub = await publishYouTubeVideo(
      { videoPath: mp4, thumbnailPath: thumb, title: 'Tập 3 Test', description: 'Mô tả test', tags: ['MT5', 'trending'] },
      { mode: 'draft', pollIntervalMs: 5, processingWaitMs: 500 },
      { fetchImpl: mockFetch, env }
    );
    assert.equal(pub.status, 'ok');
    assert.equal(pub.postId, 'ytVid999');
    assert.equal(pub.privacyStatus, 'private');
    assert.equal(pub.thumbnailResult.uploaded, true);
    assert.equal(pollCount, 2);

    const pollIdx = trace.findLastIndex(t => t.url.includes('processingDetails'));
    const thumbIdx = trace.findIndex(t => t.url.includes('thumbnails/set'));
    assert.ok(pollIdx < thumbIdx, 'thumbnails.set phải gọi SAU khi processingDetails=succeeded');

    const metrics = await fetchYouTubeMetrics('ytVid999', {}, { fetchImpl: mockFetch, env });
    assert.equal(metrics.source, 'youtube-analytics-api');
    assert.equal(metrics.metrics.views, 1250);
    assert.equal(metrics.metrics.avgViewPct, 62.5);
    assert.equal(metrics.metrics.subscribersGained, 12);
    assert.equal(metrics.topComments.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('facebook & tiktok adapters: Feed + FirstComment, Reels 3-step, TikTok Inbox Draft & Metrics', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videogen-fbtt-test-'));
  try {
    const mp4 = path.join(tmpDir, 'film.mp4');
    fs.writeFileSync(mp4, Buffer.alloc(512, 0x22));

    const fbCalls = [];
    const mockFbFetch = async (url, init) => {
      fbCalls.push({ method: init?.method || 'GET', url });
      if (url.includes('graph-video.facebook.com') && url.endsWith('/videos')) {
        return { ok: true, status: 200, json: async () => ({ id: 'fbVid111', post_id: 'page1_fbVid111' }) };
      }
      if (url.includes('/comments') && init?.method === 'POST') {
        return { ok: true, status: 200, json: async () => ({ id: 'fbCom1' }) };
      }
      if (url.endsWith('/video_reels')) {
        const body = JSON.parse(init.body);
        if (body.upload_phase === 'start') {
          return { ok: true, status: 200, json: async () => ({ video_id: 'fbReel222', upload_url: 'https://rupload.mock/fbReel222' }) };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, post_id: 'page1_fbReel222' }) };
      }
      if (url === 'https://rupload.mock/fbReel222') {
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      }
      if (url.includes('/video_insights')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { name: 'total_video_views', values: [{ value: 3100 }] },
              { name: 'total_video_avg_time_watched', values: [{ value: 38500 }] },
              { name: 'total_video_complete_views_30s', values: [{ value: 1450 }] }
            ]
          })
        };
      }
      if (url.includes('/comments?fields=')) {
        return { ok: true, status: 200, json: async () => ({ data: [{ id: 'fc1', message: 'Lệnh đẹp quá!', like_count: 3, from: { name: 'Huy' } }] }) };
      }
      if (url.includes('fbVid111?fields=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'fbVid111',
            created_time: '2026-11-28T13:00:00+0000',
            length: 70,
            views: 3000,
            likes: { summary: { total_count: 150 } },
            comments: { summary: { total_count: 19 } }
          })
        };
      }
      throw new Error(`Unexpected FB URL: ${url}`);
    };

    const fbEnv = { META_PAGE_ID: 'page1', META_PAGE_ACCESS_TOKEN: 'sys_tok' };
    const fbFeed = await publishFacebookVideo(
      { videoPath: mp4, title: 'Tập 3', caption: 'Caption sạch #trending', firstComment: 'Link: https://t.me/LEARNFROMEVERYTRADE' },
      { mode: 'public', target: 'feed' },
      { fetchImpl: mockFbFetch, env: fbEnv }
    );
    assert.equal(fbFeed.postId, 'fbVid111');
    assert.equal(fbFeed.firstCommentId, 'fbCom1');

    const fbReels = await publishFacebookVideo(
      { videoPath: mp4, title: 'Tập 3', caption: 'Caption sạch #trending' },
      { mode: 'draft', target: 'reels' },
      { fetchImpl: mockFbFetch, env: fbEnv, reelsPrepImpl: p => ({ path: p, generated: false, width: 1080, height: 1920 }) }
    );
    assert.equal(fbReels.postId, 'fbReel222');
    assert.equal(fbReels.target, 'reels');

    const fbMetrics = await fetchFacebookMetrics('fbVid111', {}, { fetchImpl: mockFbFetch, env: fbEnv });
    assert.equal(fbMetrics.metrics.views, 3100);
    assert.equal(fbMetrics.metrics.avgViewDurationSec, 38.5);
    assert.equal(fbMetrics.metrics.completeViews30s, 1450);

    // TikTok Inbox Draft + Display API
    const mockTtFetch = async (url) => {
      if (url.includes('/post/publish/inbox/video/init/')) {
        return { ok: true, status: 200, json: async () => ({ data: { publish_id: 'ttPub777', upload_url: 'https://open-upload.mock/tt777' } }) };
      }
      if (url === 'https://open-upload.mock/tt777') {
        return { ok: true, status: 201, json: async () => ({}) };
      }
      if (url.includes('/video/query/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { videos: [{ id: 'ttVid777', view_count: 8900, like_count: 420, comment_count: 35, share_count: 41, create_time: 1795860000 }] }
          })
        };
      }
      throw new Error(`Unexpected TT URL: ${url}`);
    };
    const ttEnv = { TIKTOK_ACCESS_TOKEN: 'tt_tok' };
    const ttPub = await publishTikTokInboxDraft({ videoPath: mp4, caption: 'Tập 3 #trending' }, {}, { fetchImpl: mockTtFetch, env: ttEnv });
    assert.equal(ttPub.delivery, 'inbox-draft');
    assert.equal(ttPub.postId, 'ttPub777');

    const ttMetrics = await fetchTikTokMetrics('ttVid777', {}, { fetchImpl: mockTtFetch, env: ttEnv });
    assert.equal(ttMetrics.metrics.views, 8900);
    assert.equal(ttMetrics.metrics.shares, 41);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('publishEpisode: khóa duyệt an toàn chặn mode=public nếu thiếu confirmPublic=true', async () => {
  await assert.rejects(
    () => publishEpisode('tap-03-pha-chuoi-thua-sp500-4x5', { platforms: ['youtube'], mode: 'public' }),
    /KHÓA DUYỆT AN TOÀN/
  );
});

test('MCP Stdio Server end-to-end: khởi động thật qua Stdio, liệt kê đủ 8 tools và gọi social_status + social_prepare_publish', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(STUDIO_ROOT, 'src', 'mcp', 'social-studio-mcp.mjs')],
    cwd: STUDIO_ROOT
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });

  await client.connect(transport);
  try {
    const listed = await client.listTools();
    const names = listed.tools.map(t => t.name);
    assert.equal(names.length, 8);
    for (const expected of [
      'social_status',
      'social_prepare_publish',
      'social_publish_episode',
      'social_link_existing_post',
      'social_sync_analytics',
      'social_import_studio_csv',
      'social_analyze_performance',
      'social_suggest_next_episode'
    ]) {
      assert.ok(names.includes(expected), `Thiếu MCP tool: ${expected}`);
    }

    const statusRes = await client.callTool({ name: 'social_status', arguments: {} });
    assert.equal(statusRes.isError, undefined);
    const statusJson = JSON.parse(statusRes.content[0].text);
    assert.equal(statusJson.status, 'ok');
    assert.equal(statusJson.metricoolMcpConfigured, true);

    const prepRes = await client.callTool({
      name: 'social_prepare_publish',
      arguments: { slug: 'tap-03-pha-chuoi-thua-sp500-4x5', strict: true }
    });
    assert.equal(prepRes.isError, undefined);
    const prepJson = JSON.parse(prepRes.content[0].text);
    assert.equal(prepJson.compliance.ok, true);
    assert.equal(prepJson.hashtags.length, 5);
  } finally {
    await client.close();
  }
});
