import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_LEDGER_PATH, PROJECTS_DIR } from '../core/config.mjs';
import {
  DEFAULT_PLAYBOOK_PATH,
  DEFAULT_SOCIAL_LEDGER_PATH,
  SUPPORTED_PLATFORMS,
  appendMetricSnapshot,
  listProjectEpisodes,
  loadSocialLedger,
  saveSocialLedger,
  upsertEpisodePost
} from './social-ledger.mjs';
import { buildPlatformPayloads } from './content-adapter.mjs';
import { fetchYouTubeMetrics, getYouTubeConfig, publishYouTubeVideo } from './adapters/youtube.mjs';
import { fetchFacebookMetrics, getFacebookConfig, publishFacebookVideo } from './adapters/facebook.mjs';
import { fetchTikTokMetrics, getTikTokConfig, publishTikTokInboxDraft } from './adapters/tiktok.mjs';
import { generateChannelPlaybook, suggestNextEpisodeBrief } from './growth-coach.mjs';

export function resolveEpisodeDir(slugOrDir, projectsDir = PROJECTS_DIR) {
  if (!slugOrDir) throw new Error('Vui lòng truyền slug tập hoặc đường dẫn thư mục dự án.');
  const direct = path.resolve(slugOrDir);
  if (fs.existsSync(direct)) {
    return fs.statSync(direct).isDirectory() ? direct : path.dirname(direct);
  }
  const inProjects = path.join(projectsDir, slugOrDir);
  if (fs.existsSync(inProjects)) return inProjects;
  throw new Error(`Không tìm thấy thư mục dự án: ${slugOrDir}`);
}

/**
 * Tách ID bài đăng từ URL hoặc giữ nguyên nếu người dùng truyền thẳng ID
 */
export function extractPlatformPostId(platform, rawIdOrUrl) {
  const raw = String(rawIdOrUrl || '').trim();
  if (!raw) return '';
  if (!raw.includes('/') && !raw.includes('?')) return raw;

  try {
    const u = new URL(raw);
    if (platform === 'youtube') {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/) ||
        (u.hostname.includes('youtu.be') ? u.pathname.match(/\/([A-Za-z0-9_-]{6,})/) : null);
      if (m) return m[1];
    }
    if (platform === 'facebook') {
      const m = u.pathname.match(/\/(?:videos|reel|reels|posts)\/(\d+)/) ||
        (u.searchParams.get('v') ? [null, u.searchParams.get('v')] : null);
      if (m) return m[1];
    }
    if (platform === 'tiktok') {
      const m = u.pathname.match(/\/video\/(\d+)/);
      if (m) return m[1];
    }
  } catch { /* not a URL */ }

  return raw;
}

export function getSocialStatus({
  projectsDir = PROJECTS_DIR,
  ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH,
  env = process.env
} = {}) {
  const yt = getYouTubeConfig({}, env);
  const fb = getFacebookConfig({}, env);
  const tt = getTikTokConfig({}, env);

  const mcpCfgPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
  let mcpServersConfigured = [];
  if (fs.existsSync(mcpCfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(mcpCfgPath, 'utf8'));
      mcpServersConfigured = Object.keys(parsed?.mcpServers || {});
    } catch { /* ignore */ }
  }

  const episodes = listProjectEpisodes({ projectsDir, ledgerPath });
  return {
    status: 'ok',
    adapters: {
      youtube: { configured: yt.configured, channelId: yt.channelId || null },
      facebook: { configured: fb.configured, pageId: fb.pageId || null, graphVersion: fb.graphVersion },
      tiktok: { configured: tt.configured, deliveryMode: 'inbox-draft-or-metricool' }
    },
    mcpConfigPath: mcpCfgPath,
    mcpServersConfigured,
    metricoolMcpConfigured: mcpServersConfigured.includes('metricool'),
    socialLedgerPath: ledgerPath,
    episodesCount: episodes.length,
    episodes
  };
}

export function prepareEpisodePublish(slugOrDir, options = {}) {
  const baseDir = resolveEpisodeDir(slugOrDir, options.projectsDir);
  return buildPlatformPayloads(baseDir, {
    channelUrl: options.channelUrl,
    strict: Boolean(options.strict)
  });
}

export function linkExistingEpisodePosts(slugOrDir, links = {}, {
  ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH,
  projectsDir = PROJECTS_DIR
} = {}) {
  const baseDir = resolveEpisodeDir(slugOrDir, projectsDir);
  const slug = path.basename(baseDir);
  const ledger = loadSocialLedger(ledgerPath);
  const linked = [];

  for (const plat of SUPPORTED_PLATFORMS) {
    const raw = links[plat];
    if (!raw) continue;
    const isObj = typeof raw === 'object' && raw !== null;
    const rawVal = isObj ? (raw.postId || raw.url || '') : raw;
    const postId = extractPlatformPostId(plat, rawVal);
    if (!postId) continue;

    const url = isObj && raw.url
      ? raw.url
      : String(rawVal).startsWith('http')
        ? String(rawVal)
        : plat === 'youtube'
          ? `https://www.youtube.com/watch?v=${postId}`
          : plat === 'facebook'
            ? `https://www.facebook.com/videos/${postId}`
            : null;

    upsertEpisodePost(
      ledger,
      slug,
      plat,
      {
        postId,
        url,
        status: isObj && raw.status ? raw.status : 'published',
        publishedAt: isObj && raw.publishedAt ? raw.publishedAt : undefined
      },
      { baseDir }
    );
    linked.push({ platform: plat, postId, url });
  }

  saveSocialLedger(ledger, ledgerPath);
  return { status: 'ok', slug, linked };
}

export async function publishEpisode(slugOrDir, options = {}, deps = {}) {
  const baseDir = resolveEpisodeDir(slugOrDir, options.projectsDir);
  const slug = path.basename(baseDir);
  const mode = String(options.mode || 'draft').toLowerCase();
  const dryRun = Boolean(options.dryRun);
  const confirmPublic = Boolean(options.confirmPublic);
  const ledgerPath = options.ledgerPath || DEFAULT_SOCIAL_LEDGER_PATH;

  if (!['draft', 'private', 'unlisted', 'schedule', 'public'].includes(mode)) {
    throw new Error(`Mode không hợp lệ: "${mode}" (chỉ hỗ trợ: draft | private | unlisted | schedule | public)`);
  }
  if (mode === 'public' && !confirmPublic && !dryRun) {
    throw new Error('KHÓA DUYỆT AN TOÀN: Đăng public trực tiếp yêu cầu truyền `confirmPublic: true` (mặc định nên dùng mode="draft" hoặc "schedule" để kiểm duyệt trước).');
  }
  if (mode === 'schedule' && !options.scheduleAt) {
    throw new Error('Chế độ schedule yêu cầu truyền `scheduleAt` (ISO timestamp, ví dụ 2026-11-29T13:00:00Z).');
  }

  const requestedPlatforms = Array.isArray(options.platforms) && options.platforms.length > 0
    ? options.platforms.map(p => String(p).toLowerCase())
    : ['youtube'];

  for (const p of requestedPlatforms) {
    if (!SUPPORTED_PLATFORMS.includes(p)) {
      throw new Error(`Nền tảng không hỗ trợ: "${p}"`);
    }
  }

  // Kiểm duyệt nghiêm ngặt AGENTS.md trước khi chạm vào bất kỳ API nào
  const payloads = buildPlatformPayloads(baseDir, {
    channelUrl: options.channelUrl,
    strict: true
  });

  if (!payloads.videoExists) {
    throw new Error(`Chưa có file video thành phẩm: ${payloads.videoPath}. Hãy chạy \`node src/cli.mjs build ${slug}\` trước.`);
  }

  const results = {};
  const ledger = loadSocialLedger(ledgerPath);

  for (const plat of requestedPlatforms) {
    try {
      if (plat === 'youtube') {
        const res = await (deps.publishYouTube || publishYouTubeVideo)(
          payloads.youtube,
          { mode, scheduleAt: options.scheduleAt, dryRun },
          { fetchImpl: deps.fetchImpl, env: deps.env }
        );
        results.youtube = res;
        if (!dryRun && res.postId) {
          upsertEpisodePost(ledger, slug, 'youtube', {
            postId: res.postId,
            url: res.url,
            studioUrl: res.studioUrl,
            status: mode === 'public' ? 'published' : mode,
            publishedAt: res.publishAt || res.publishedAt
          }, { baseDir });
        }
      } else if (plat === 'facebook') {
        const res = await (deps.publishFacebook || publishFacebookVideo)(
          payloads.facebook,
          { mode, scheduleAt: options.scheduleAt, target: options.facebookTarget || 'feed', dryRun },
          { fetchImpl: deps.fetchImpl, env: deps.env, reelsPrepImpl: deps.reelsPrepImpl }
        );
        results.facebook = res;
        if (!dryRun && res.postId) {
          upsertEpisodePost(ledger, slug, 'facebook', {
            postId: res.postId,
            feedPostId: res.feedPostId,
            url: res.url,
            target: res.target,
            status: mode === 'public' ? 'published' : mode,
            publishedAt: res.publishedAt,
            firstCommentId: res.firstCommentId
          }, { baseDir });
        }
      } else if (plat === 'tiktok') {
        const res = await (deps.publishTikTok || publishTikTokInboxDraft)(
          payloads.tiktok,
          { dryRun },
          { fetchImpl: deps.fetchImpl, env: deps.env }
        );
        results.tiktok = res;
        if (!dryRun && res.postId) {
          upsertEpisodePost(ledger, slug, 'tiktok', {
            postId: res.postId,
            delivery: res.delivery,
            status: 'inbox-draft',
            publishedAt: res.publishedAt
          }, { baseDir });
        }
      }
    } catch (err) {
      results[plat] = { status: 'error', error: err.message };
    }
  }

  if (!dryRun) {
    saveSocialLedger(ledger, ledgerPath);
  }

  return {
    status: Object.values(results).every(r => r.status !== 'error') ? 'ok' : 'partial',
    slug,
    mode,
    dryRun,
    compliance: payloads.compliance,
    results
  };
}

export async function syncSocialAnalytics({
  slug,
  platforms = SUPPORTED_PLATFORMS,
  ledgerPath = DEFAULT_SOCIAL_LEDGER_PATH,
  playbookPath = DEFAULT_PLAYBOOK_PATH,
  projectsDir = PROJECTS_DIR
} = {}, deps = {}) {
  const ledger = loadSocialLedger(ledgerPath);
  const targetPlatforms = platforms.map(p => String(p).toLowerCase());
  const targets = slug
    ? ledger.episodes.filter(e => e.slug === slug)
    : ledger.episodes;

  const synced = [];
  const skipped = [];
  const errors = [];

  for (const ep of targets) {
    const baseDir = path.join(projectsDir, ep.slug);
    for (const plat of targetPlatforms) {
      const post = ep.posts?.[plat];
      if (!post?.postId) continue;

      try {
        let fetched;
        if (plat === 'youtube') {
          if (!getYouTubeConfig({}, deps.env).configured && !deps.fetchYouTube) {
            skipped.push({ slug: ep.slug, platform: plat, reason: 'youtube-not-configured' });
            continue;
          }
          fetched = await (deps.fetchYouTube || fetchYouTubeMetrics)(post.postId, {}, { fetchImpl: deps.fetchImpl, env: deps.env });
        } else if (plat === 'facebook') {
          if (!getFacebookConfig({}, deps.env).configured && !deps.fetchFacebook) {
            skipped.push({ slug: ep.slug, platform: plat, reason: 'facebook-not-configured' });
            continue;
          }
          fetched = await (deps.fetchFacebook || fetchFacebookMetrics)(post.postId, {}, { fetchImpl: deps.fetchImpl, env: deps.env });
        } else if (plat === 'tiktok') {
          if (!getTikTokConfig({}, deps.env).configured && !deps.fetchTikTok) {
            skipped.push({ slug: ep.slug, platform: plat, reason: 'tiktok-not-configured' });
            continue;
          }
          fetched = await (deps.fetchTikTok || fetchTikTokMetrics)(post.postId, {}, { fetchImpl: deps.fetchImpl, env: deps.env });
        }

        if (fetched?.publishedAt && !post.publishedAt) {
          upsertEpisodePost(ledger, ep.slug, plat, {
            publishedAt: fetched.publishedAt,
            ...(fetched.url && !post.url ? { url: fetched.url } : {})
          }, { baseDir: fs.existsSync(baseDir) ? baseDir : undefined });
        }

        const snap = appendMetricSnapshot(ledger, ep.slug, {
          platform: plat,
          source: fetched.source,
          metrics: fetched.metrics,
          trafficSources: fetched.trafficSources,
          topComments: fetched.topComments
        }, { baseDir: fs.existsSync(baseDir) ? baseDir : undefined });

        synced.push({
          slug: ep.slug,
          platform: plat,
          source: snap.source,
          views: snap.metrics.views,
          comments: snap.metrics.comments
        });
      } catch (err) {
        errors.push({ slug: ep.slug, platform: plat, error: err.message });
      }
    }
  }

  saveSocialLedger(ledger, ledgerPath);
  const playbook = generateChannelPlaybook(ledger, { savePath: playbookPath, write: true });

  return {
    status: errors.length === 0 ? 'ok' : 'partial',
    syncedCount: synced.length,
    synced,
    skipped,
    errors,
    playbookPath,
    trackedEpisodesCount: playbook.trackedEpisodesCount
  };
}

export function buildNextEpisodeSuggestion({
  mt5LedgerPath = DEFAULT_LEDGER_PATH,
  socialLedgerPath = DEFAULT_SOCIAL_LEDGER_PATH,
  playbookPath = DEFAULT_PLAYBOOK_PATH
} = {}) {
  const mt5Ledger = fs.existsSync(mt5LedgerPath)
    ? JSON.parse(fs.readFileSync(mt5LedgerPath, 'utf8'))
    : null;
  const socialLedger = loadSocialLedger(socialLedgerPath);
  const playbook = generateChannelPlaybook(socialLedger, { savePath: playbookPath, write: true });
  return suggestNextEpisodeBrief({ mt5Ledger, socialLedger, playbook });
}
