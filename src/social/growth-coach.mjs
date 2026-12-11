import fs from 'node:fs';
import { DEFAULT_PLAYBOOK_PATH, SUPPORTED_PLATFORMS } from './social-ledger.mjs';
import { saveJsonAtomic } from '../core/cache.mjs';
import { recommendNextEpisode } from '../pipeline/series-100.mjs';

function median(values) {
  const nums = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return 0;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v) {
  return Number.isFinite(v) ? Number(v.toFixed(1)) : 0;
}

/**
 * Lấy snapshot mới nhất (hoặc hợp nhất chỉ số API + Studio CSV mới nhất) cho từng platform của 1 tập
 */
export function getMergedLatestPlatformMetrics(episodeRecord, platform) {
  const snaps = (episodeRecord?.snapshots || [])
    .filter(s => s.platform === platform)
    .sort((a, b) => (Date.parse(a.capturedAt) || 0) - (Date.parse(b.capturedAt) || 0));

  if (snaps.length === 0) return null;

  const merged = {};
  const commentsById = new Map();
  let latestCapturedAt = null;
  let latestAgeHours = null;
  let trafficSources = undefined;

  for (const snap of snaps) {
    latestCapturedAt = snap.capturedAt;
    if (Number.isFinite(snap.ageHours)) latestAgeHours = snap.ageHours;
    if (Array.isArray(snap.trafficSources) && snap.trafficSources.length > 0) {
      trafficSources = snap.trafficSources;
    }
    for (const [k, v] of Object.entries(snap.metrics || {})) {
      if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
        // Với các chỉ số cộng dồn (views, likes, comments, shares), ưu tiên giá trị lớn hơn mới nhất
        if (['views', 'likes', 'comments', 'shares'].includes(k)) {
          merged[k] = Math.max(Number(merged[k] || 0), Number(v));
        } else {
          merged[k] = Number(v);
        }
      }
    }
    for (const c of snap.topComments || []) {
      const key = c.id || `${c.author}:${c.text.slice(0, 40)}`;
      commentsById.set(key, c);
    }
  }

  return {
    platform,
    capturedAt: latestCapturedAt,
    ageHours: latestAgeHours,
    metrics: {
      views: Number(merged.views || 0),
      uniqueViewers: merged.uniqueViewers ?? null,
      likes: Number(merged.likes || 0),
      comments: Number(merged.comments || 0),
      shares: Number(merged.shares || 0),
      watchTimeSec: merged.watchTimeSec ?? null,
      avgViewDurationSec: merged.avgViewDurationSec ?? null,
      avgViewPct: merged.avgViewPct ?? null,
      completeViews30s: merged.completeViews30s ?? null,
      subscribersGained: merged.subscribersGained ?? null,
      impressions: merged.impressions ?? null,
      ctrPct: merged.ctrPct ?? null,
      hook3sHoldPct: merged.hook3sHoldPct ?? null,
      fullWatchPct: merged.fullWatchPct ?? null
    },
    trafficSources,
    topComments: [...commentsById.values()].sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0)).slice(0, 20)
  };
}

/**
 * Chấm điểm hiệu quả (0–100) cho từng tập trên từng nền tảng theo 4 trụ cột:
 * - Hook Power (35%): tỷ lệ xem trung bình / giữ chân 3 giây / tỷ lệ xem qua 30s
 * - Discovery Velocity (25%): lượt xem so với trung vị kênh
 * - Engagement Depth (25%): (comment*4 + share*3 + like) / views
 * - Channel Conversion (15%): subscribers/followers mới trên 1.000 lượt xem
 */
export function computeEpisodeScores(socialLedger) {
  const episodes = Array.isArray(socialLedger?.episodes) ? socialLedger.episodes : [];
  const rawRows = [];

  for (const ep of episodes) {
    for (const platform of SUPPORTED_PLATFORMS) {
      const latest = getMergedLatestPlatformMetrics(ep, platform);
      if (!latest) continue;
      rawRows.push({
        slug: ep.slug,
        episodeNo: ep.episodeNo ?? ep.creative?.episodeNo ?? null,
        platform,
        creative: ep.creative || {},
        post: ep.posts?.[platform] || {},
        ...latest
      });
    }
  }

  const medianViewsByPlatform = {};
  for (const plat of SUPPORTED_PLATFORMS) {
    const viewsList = rawRows.filter(r => r.platform === plat).map(r => r.metrics.views);
    medianViewsByPlatform[plat] = Math.max(100, median(viewsList));
  }

  const scoredPlatformRows = rawRows.map(row => {
    const m = row.metrics;
    const views = Math.max(0, m.views);
    const durSec = Number(row.creative?.durationSec || 70);

    // 1. Hook Power (0..100)
    let retentionPct = m.avgViewPct;
    if (retentionPct === null && m.avgViewDurationSec !== null && durSec > 0) {
      retentionPct = clamp((m.avgViewDurationSec / durSec) * 100, 0, 120);
    }
    if (retentionPct === null && m.completeViews30s !== null && views > 0) {
      retentionPct = clamp((m.completeViews30s / views) * 100, 0, 100);
    }
    const hookSignal = m.hook3sHoldPct !== null
      ? (retentionPct !== null ? retentionPct * 0.65 + m.hook3sHoldPct * 0.35 : m.hook3sHoldPct)
      : (retentionPct !== null ? retentionPct : 45); // mặc định trung tính khi nền tảng chưa trả retention
    const hookPowerScore = clamp((hookSignal / 75) * 100, 0, 100);

    // 2. Discovery Velocity (0..100)
    const baseMedian = medianViewsByPlatform[row.platform] || 100;
    const velocityRatio = views / baseMedian;
    const discoveryScore = clamp(velocityRatio * 55, 0, 100);

    // 3. Engagement Depth (0..100) — mục tiêu kênh tài chính tốt: weighted rate >= 12%
    const weightedEng = m.comments * 4 + m.shares * 3 + m.likes;
    const engRatePct = views > 0 ? (weightedEng / views) * 100 : 0;
    const engagementScore = clamp((engRatePct / 12) * 100, 0, 100);

    // 4. Channel Conversion (0..100) — mục tiêu tốt: >= 10 subs / 1.000 views
    const subsPer1k = views > 0 && m.subscribersGained !== null ? (m.subscribersGained / views) * 1000 : null;
    const conversionScore = subsPer1k !== null ? clamp((subsPer1k / 10) * 100, 0, 100) : engagementScore * 0.7;

    const totalScore = round1(
      hookPowerScore * 0.35 +
      discoveryScore * 0.25 +
      engagementScore * 0.25 +
      conversionScore * 0.15
    );

    return {
      slug: row.slug,
      episodeNo: row.episodeNo,
      platform: row.platform,
      publishHourVn: row.post?.publishHourVn ?? null,
      creative: row.creative,
      metrics: m,
      derived: {
        engagementRatePct: round1(engRatePct),
        subsPer1kViews: subsPer1k !== null ? round1(subsPer1k) : null,
        retentionUsedPct: retentionPct !== null ? round1(retentionPct) : null
      },
      scores: {
        total: totalScore,
        hookPower: round1(hookPowerScore),
        discovery: round1(discoveryScore),
        engagement: round1(engagementScore),
        conversion: round1(conversionScore)
      },
      topComments: row.topComments
    };
  });

  // Gom điểm tổng hợp theo từng tập
  const bySlug = new Map();
  for (const r of scoredPlatformRows) {
    if (!bySlug.has(r.slug)) {
      bySlug.set(r.slug, {
        slug: r.slug,
        episodeNo: r.episodeNo,
        title: r.creative?.publishTitle || r.creative?.title || r.slug,
        hookCategory: r.creative?.hookCategory || 'unknown',
        bgmPreset: r.creative?.bgmPreset || '',
        durationSec: r.creative?.durationSec ?? null,
        totalViews: 0,
        totalComments: 0,
        totalLikes: 0,
        totalShares: 0,
        platformScores: {},
        _scoreSum: 0,
        _count: 0
      });
    }
    const agg = bySlug.get(r.slug);
    agg.totalViews += r.metrics.views;
    agg.totalComments += r.metrics.comments;
    agg.totalLikes += r.metrics.likes;
    agg.totalShares += r.metrics.shares;
    agg.platformScores[r.platform] = {
      score: r.scores.total,
      views: r.metrics.views,
      avgViewPct: r.derived.retentionUsedPct,
      engagementRatePct: r.derived.engagementRatePct,
      ctrPct: r.metrics.ctrPct
    };
    agg._scoreSum += r.scores.total;
    agg._count += 1;
  }

  const episodeRankings = [...bySlug.values()]
    .map(({ _scoreSum, _count, ...rest }) => ({
      ...rest,
      compositeScore: _count > 0 ? round1(_scoreSum / _count) : 0
    }))
    .sort((a, b) => b.compositeScore - a.compositeScore || b.totalViews - a.totalViews);

  return {
    scoredPlatformRows,
    episodeRankings,
    medianViewsByPlatform
  };
}

const AUDIENCE_TOPIC_RULES = [
  { topic: 'Chiến lược & Điểm vào lệnh', re: /chiến lược|vào lệnh|entry|setup|phương pháp|chỉ báo|indicator|smc|price action|khung\s*(m1|m5|m15|h1)/i },
  { topic: 'Quản trị vốn & Cắt lỗ (SL/R)', re: /quản trị vốn|lot|rủi ro|cắt lỗ|stoploss|\bsl\b|drawdown|cháy tài khoản|vốn\s*1000|vốn nhỏ/i },
  { topic: 'Tâm lý & Chuỗi thua', re: /tâm lý|chuỗi thua|gồng lỗ|gấp thếp|fomo|kỷ luật|áp lực/i },
  { topic: 'Cặp tiền & Tin nóng vĩ mô', re: /vàng|xau|btc|bitcoin|usdjpy|sp500|us500|fed|cpi|nvidia|boj|tin nóng/i },
  { topic: 'Sàn giao dịch & Tài khoản MT5', re: /sàn|broker|xm|spread|swap|credit|mt5|đòn bẩy/i }
];

export function extractAudienceTopics(scoredPlatformRows) {
  const allComments = [];
  const topicCounts = new Map();

  for (const row of scoredPlatformRows) {
    for (const c of row.topComments || []) {
      const text = String(c.text || '').trim();
      if (!text) continue;
      allComments.push({
        slug: row.slug,
        platform: row.platform,
        author: c.author,
        text,
        likes: Number(c.likes || 0),
        isQuestion: /\?|sao\b|như thế nào|làm sao|bao nhiêu|nên không|tại sao|hỏi/i.test(text)
      });
      for (const rule of AUDIENCE_TOPIC_RULES) {
        if (rule.re.test(text)) {
          topicCounts.set(rule.topic, (topicCounts.get(rule.topic) || 0) + 1);
        }
      }
    }
  }

  const hotTopics = [...topicCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([topic, mentions]) => ({ topic, mentions }));

  const topQuestions = allComments
    .filter(c => c.isQuestion)
    .sort((a, b) => b.likes - a.likes)
    .slice(0, 10);

  return {
    totalCommentsAnalyzed: allComments.length,
    hotTopics,
    topQuestions
  };
}

function durationBucket(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return 'unknown';
  if (sec <= 65) return '<=65s';
  if (sec <= 85) return '66-85s';
  return '>85s';
}

/**
 * Tạo cẩm nang tối ưu kênh (data/channel-playbook.json) từ toàn bộ dữ liệu thật trong social-ledger.json
 */
export function generateChannelPlaybook(socialLedger, { savePath = DEFAULT_PLAYBOOK_PATH, write = true } = {}) {
  const { scoredPlatformRows, episodeRankings, medianViewsByPlatform } = computeEpisodeScores(socialLedger);
  const audienceInsights = extractAudienceTopics(scoredPlatformRows);

  // 1. Xếp hạng nhóm Hook / Chủ đề
  const hookGroups = new Map();
  for (const ep of episodeRankings) {
    const key = ep.hookCategory || 'unknown';
    const g = hookGroups.get(key) || { category: key, episodes: 0, scoreSum: 0, viewsSum: 0 };
    g.episodes += 1;
    g.scoreSum += ep.compositeScore;
    g.viewsSum += ep.totalViews;
    hookGroups.set(key, g);
  }
  const bestHookCategories = [...hookGroups.values()]
    .map(g => ({
      category: g.category,
      episodes: g.episodes,
      avgScore: round1(g.scoreSum / g.episodes),
      avgViews: Math.round(g.viewsSum / g.episodes)
    }))
    .sort((a, b) => b.avgScore - a.avgScore);

  // 2. Xếp hạng khung giờ đăng tốt nhất (UTC+7) theo từng nền tảng
  const bestPublishHoursVn = {};
  for (const plat of SUPPORTED_PLATFORMS) {
    const rows = scoredPlatformRows.filter(r => r.platform === plat && Number.isInteger(r.publishHourVn));
    const hourBuckets = new Map();
    for (const r of rows) {
      const h = r.publishHourVn;
      const b = hourBuckets.get(h) || { hourVn: h, count: 0, scoreSum: 0, viewsSum: 0 };
      b.count += 1;
      b.scoreSum += r.scores.total;
      b.viewsSum += r.metrics.views;
      hourBuckets.set(h, b);
    }
    const ranked = [...hourBuckets.values()]
      .map(b => ({
        hourVn: b.hourVn,
        label: `${String(b.hourVn).padStart(2, '0')}:00 VN`,
        samples: b.count,
        avgScore: round1(b.scoreSum / b.count),
        avgViews: Math.round(b.viewsSum / b.count)
      }))
      .sort((a, b) => b.avgScore - a.avgScore || b.avgViews - a.avgViews);

    bestPublishHoursVn[plat] = ranked.length > 0
      ? ranked.slice(0, 3)
      : [{ hourVn: 20, label: '20:00 VN (mặc định tài chính VN, chưa đủ mẫu)', samples: 0, avgScore: null, avgViews: null }];
  }

  // 3. Phân tích độ dài tối ưu theo tỷ lệ giữ chân
  const durGroups = new Map();
  for (const r of scoredPlatformRows) {
    const b = durationBucket(r.creative?.durationSec);
    if (b === 'unknown') continue;
    const g = durGroups.get(b) || { bucket: b, count: 0, scoreSum: 0, retSum: 0, retCount: 0 };
    g.count += 1;
    g.scoreSum += r.scores.total;
    if (r.derived.retentionUsedPct !== null) {
      g.retSum += r.derived.retentionUsedPct;
      g.retCount += 1;
    }
    durGroups.set(b, g);
  }
  const durationPerformance = [...durGroups.values()]
    .map(g => ({
      bucket: g.bucket,
      samples: g.count,
      avgScore: round1(g.scoreSum / g.count),
      avgRetentionPct: g.retCount > 0 ? round1(g.retSum / g.retCount) : null
    }))
    .sort((a, b) => b.avgScore - a.avgScore);

  // 4. Cảnh báo sớm các video dưới chuẩn để tối ưu A/B Tiêu đề / Thumbnail
  const underperformingAlerts = [];
  for (const r of scoredPlatformRows) {
    const med = medianViewsByPlatform[r.platform] || 100;
    const lowViews = r.metrics.views > 0 && r.metrics.views < med * 0.6;
    const lowRetention = r.derived.retentionUsedPct !== null && r.derived.retentionUsedPct < 38;
    const lowCtr = r.metrics.ctrPct !== null && r.metrics.ctrPct < 3.0;
    if (lowViews || lowRetention || lowCtr) {
      const actions = [];
      if (lowCtr || lowViews) {
        actions.push('Thử đổi Tiêu đề Mẫu A nhấn mạnh con số rủi ro/tin nóng và thay Thumbnail rõ tương phản hơn.');
      }
      if (lowRetention) {
        actions.push('Rút ngắn nhịp mở đầu 3 giây đầu, cắt giảm mô tả nền và đưa thẳng vào nến kịch tính ở tập sau.');
      }
      underperformingAlerts.push({
        slug: r.slug,
        platform: r.platform,
        score: r.scores.total,
        views: r.metrics.views,
        avgViewPct: r.derived.retentionUsedPct,
        ctrPct: r.metrics.ctrPct,
        recommendedActions: actions
      });
    }
  }

  // 5. Tổng quan theo nền tảng
  const platformSummary = {};
  for (const plat of SUPPORTED_PLATFORMS) {
    const rows = scoredPlatformRows.filter(r => r.platform === plat);
    const retVals = rows.map(r => r.derived.retentionUsedPct).filter(v => v !== null);
    platformSummary[plat] = {
      trackedVideos: rows.length,
      totalViews: rows.reduce((s, r) => s + r.metrics.views, 0),
      totalLikes: rows.reduce((s, r) => s + r.metrics.likes, 0),
      totalComments: rows.reduce((s, r) => s + r.metrics.comments, 0),
      totalShares: rows.reduce((s, r) => s + r.metrics.shares, 0),
      avgScore: rows.length > 0 ? round1(rows.reduce((s, r) => s + r.scores.total, 0) / rows.length) : null,
      avgRetentionPct: retVals.length > 0 ? round1(retVals.reduce((a, b) => a + b, 0) / retVals.length) : null
    };
  }

  const topHook = bestHookCategories[0];
  const topDur = durationPerformance[0];
  const nextEpisodeGuidance = [
    topHook
      ? `Nhóm chủ đề hiệu quả nhất hiện tại: "${topHook.category}" (điểm TB ${topHook.avgScore}/100, ${topHook.avgViews} lượt xem/tập).`
      : 'Chưa đủ dữ liệu đa tập — ưu tiên gắn tin nóng thị trường thực tế + xung đột kỷ luật rõ ràng ở 3 giây đầu.',
    topDur
      ? `Khung thời lượng giữ chân tốt nhất: ${topDur.bucket}${topDur.avgRetentionPct !== null ? ` (giữ chân TB ${topDur.avgRetentionPct}%)` : ''}.`
      : 'Giữ độ dài chuẩn 60–80 giây để tối ưu completion rate trên cả 3 kênh.',
    audienceInsights.hotTopics[0]
      ? `Chủ đề khán giả hỏi nhiều nhất trong bình luận: "${audienceInsights.hotTopics[0].topic}" (${audienceInsights.hotTopics[0].mentions} lượt nhắc) — nên cài thành câu CTA cuối tập tiếp theo.`
      : 'Cài câu hỏi CTA chọn phe rõ ràng ở cuối video (ví dụ: giữ kỷ luật cắt lỗ hay gồng tiếp?) để kích thích bình luận.'
  ];

  const playbook = {
    version: 1,
    generatedAt: new Date().toISOString(),
    trackedEpisodesCount: episodeRankings.length,
    platformSummary,
    episodeRankings,
    bestHookCategories,
    bestPublishHoursVn,
    durationPerformance,
    audienceInsights,
    underperformingAlerts,
    nextEpisodeGuidance
  };

  if (write && savePath) {
    saveJsonAtomic(savePath, playbook);
  }
  return playbook;
}

/**
 * Kết hợp dữ liệu lệnh MT5 mới (ledger-100.json) + dữ liệu khán giả (channel-playbook.json)
 * để đề xuất kịch bản & lịch đăng tối ưu cho tập tiếp theo.
 */
export function suggestNextEpisodeBrief({ mt5Ledger = null, socialLedger = null, playbook = null } = {}) {
  const effectivePlaybook = playbook || generateChannelPlaybook(socialLedger || { episodes: [] }, { write: false });
  const mt5Rec = mt5Ledger ? recommendNextEpisode(mt5Ledger) : null;

  const candidateTrades = mt5Ledger && mt5Rec?.candidateTradeNumbers?.length
    ? (mt5Ledger.trades || []).filter(t => mt5Rec.candidateTradeNumbers.includes(t.tradeNo))
    : [];

  const clusterPnl = candidateTrades.reduce((s, t) => s + Number(t.netProfit || 0), 0);
  const symbols = [...new Set(candidateTrades.map(t => t.symbol).filter(Boolean))];

  const recommendedBgm = clusterPnl < -15
    ? 'B8 (Vivaldi Winter Drama — tăng kịch tính vùng biến động/rủi ro)'
    : clusterPnl > 5
      ? 'B7 (Inspired — nhấn nhịp bật xanh / phá chuỗi thua)'
      : 'B1 (Gymnopédie Stoic — kỷ luật & điềm tĩnh)';

  const targetDuration = effectivePlaybook.durationPerformance?.[0]?.bucket || '66-85s';
  const topQuestion = effectivePlaybook.audienceInsights?.topQuestions?.[0]?.text || null;
  const topTopic = effectivePlaybook.audienceInsights?.hotTopics?.[0]?.topic || null;

  return {
    generatedAt: new Date().toISOString(),
    mt5Recommendation: mt5Rec || {
      recommendedTemplate: 'hot-news',
      reason: 'Không đọc được ledger-100.json — gợi ý dựng video Tin nóng hoặc Chủ đề phân tích kỹ thuật.',
      candidateTradeNumbers: []
    },
    candidateTradesSummary: {
      count: candidateTrades.length,
      symbols,
      clusterPnlUsd: Number(clusterPnl.toFixed(2))
    },
    creativeStrategy: {
      targetDurationBucket: targetDuration,
      recommendedBgm,
      winningHookPattern: effectivePlaybook.bestHookCategories?.[0] || null,
      audienceHotTopic: topTopic,
      featuredViewerQuestion: topQuestion,
      guidance: effectivePlaybook.nextEpisodeGuidance
    },
    recommendedPublishSlotsVn: {
      youtube: effectivePlaybook.bestPublishHoursVn?.youtube?.[0]?.label || '20:00 VN',
      facebook: effectivePlaybook.bestPublishHoursVn?.facebook?.[0]?.label || '20:00 VN',
      tiktok: effectivePlaybook.bestPublishHoursVn?.tiktok?.[0]?.label || '20:00 VN'
    }
  };
}

/**
 * Định dạng báo cáo hiệu suất định kỳ gửi Telegram DM riêng (thuần chữ, không emoji, chuẩn AGENTS.md).
 */
export function formatWeeklyTelegramDigest(playbook) {
  const lines = [
    'BAO CAO HIEU QUA KENH - HANH TRINH 100 LENH MT5',
    `Cap nhat: ${String(playbook.generatedAt || '').slice(0, 16).replace('T', ' ')} UTC`,
    `Tong so tap dang theo doi: ${playbook.trackedEpisodesCount || 0}`,
    ''
  ];

  for (const plat of SUPPORTED_PLATFORMS) {
    const p = playbook.platformSummary?.[plat];
    if (!p) continue;
    const retStr = p.avgRetentionPct !== null ? ` | Giu chan TB ${p.avgRetentionPct}%` : '';
    const scoreStr = p.avgScore !== null ? ` | Diem ${p.avgScore}/100` : '';
    lines.push(
      `- ${plat.toUpperCase()}: ${p.trackedVideos} video | ${p.totalViews} view | ${p.totalLikes} like | ${p.totalComments} comment${retStr}${scoreStr}`
    );
  }

  if (Array.isArray(playbook.episodeRankings) && playbook.episodeRankings.length > 0) {
    lines.push('');
    lines.push('Top tap hieu qua nhat:');
    for (const ep of playbook.episodeRankings.slice(0, 3)) {
      lines.push(`- ${ep.slug}: ${ep.compositeScore}/100 (${ep.totalViews} view, ${ep.totalComments} comment)`);
    }
  }

  if (Array.isArray(playbook.nextEpisodeGuidance) && playbook.nextEpisodeGuidance.length > 0) {
    lines.push('');
    lines.push('De xuat toi uu cho tap tiep theo:');
    for (const tip of playbook.nextEpisodeGuidance) {
      lines.push(`- ${tip}`);
    }
  }

  if (Array.isArray(playbook.underperformingAlerts) && playbook.underperformingAlerts.length > 0) {
    lines.push('');
    lines.push('Canh bao can toi uu A/B:');
    for (const a of playbook.underperformingAlerts.slice(0, 3)) {
      lines.push(`- ${a.slug} (${a.platform}): ${a.views} view -> ${a.recommendedActions[0]}`);
    }
  }

  return lines.join('\n').slice(0, 4096);
}
