import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  DEFAULT_PLAYBOOK_PATH,
  DEFAULT_SOCIAL_LEDGER_PATH,
  ingestStudioCsv,
  loadSocialLedger
} from '../social/social-ledger.mjs';
import {
  buildNextEpisodeSuggestion,
  getSocialStatus,
  linkExistingEpisodePosts,
  prepareEpisodePublish,
  publishEpisode,
  syncSocialAnalytics
} from '../social/social-service.mjs';
import { formatWeeklyTelegramDigest, generateChannelPlaybook } from '../social/growth-coach.mjs';
import { sendTelegramTextMessage } from '../pipeline/telegram-sender.mjs';

export const SOCIAL_MCP_TOOLS = [
  {
    name: 'social_status',
    description: 'Kiểm tra trạng thái kết nối API (YouTube, Facebook Page, TikTok), cấu hình Metricool MCP và danh sách các tập video VideoGen đã/chưa đăng.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: 'social_prepare_publish',
    description: 'Biên soạn và kiểm duyệt chuẩn thương hiệu AGENTS.md cho bộ nội dung đăng lên YouTube, Facebook Page (caption + firstComment riêng) và TikTok từ 1 tập VideoGen (chỉ xem trước, chưa đăng).',
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description: 'Tên thư mục tập trong projects/ (ví dụ: tap-03-pha-chuoi-thua-sp500-4x5).'
        },
        strict: {
          type: 'boolean',
          description: 'Bật true để ném lỗi nếu vi phạm quy chuẩn AGENTS.md (mặc định false để xem danh sách lỗi).'
        }
      },
      required: ['slug'],
      additionalProperties: false
    }
  },
  {
    name: 'social_publish_episode',
    description: 'Đăng hoặc lên lịch video từ projects/<slug>/output/ lên YouTube, Facebook Page và/hoặc TikTok Inbox Draft. Mặc định an toàn mode="draft" (hoặc "schedule"), bắt buộc truyền confirmPublic=true nếu muốn đăng public ngay.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description: 'Slug tập video cần đăng.'
        },
        platforms: {
          type: 'array',
          items: { type: 'string', enum: ['youtube', 'facebook', 'tiktok'] },
          description: 'Danh sách nền tảng đích (mặc định ["youtube"]).'
        },
        mode: {
          type: 'string',
          enum: ['draft', 'private', 'unlisted', 'schedule', 'public'],
          description: 'Chế độ đăng (mặc định "draft" để duyệt trước khi công khai).'
        },
        scheduleAt: {
          type: 'string',
          description: 'Thời điểm hẹn giờ đăng dạng ISO-8601 (bắt buộc khi mode="schedule", ví dụ "2026-11-29T13:00:00Z").'
        },
        facebookTarget: {
          type: 'string',
          enum: ['feed', 'reels'],
          description: 'Đăng Facebook dạng Feed 4:5 (mặc định "feed") hay Reels 9:16 (tự pad nền Midnight Capital).'
        },
        confirmPublic: {
          type: 'boolean',
          description: 'Khóa an toàn: phải đặt true khi mode="public" để xác nhận người dùng đồng ý đăng công khai ngay.'
        },
        dryRun: {
          type: 'boolean',
          description: 'Đặt true để mô phỏng kiểm tra trước khi gọi API thật.'
        }
      },
      required: ['slug'],
      additionalProperties: false
    }
  },
  {
    name: 'social_link_existing_post',
    description: 'Gắn ID hoặc URL của bài/video đã đăng thủ công trước đó (YouTube, Facebook, TikTok) vào data/social-ledger.json để hệ thống bắt đầu theo dõi thống kê và bình luận.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description: 'Slug tập video trong projects/.'
        },
        youtube: {
          type: 'string',
          description: 'YouTube Video ID hoặc URL (watch?v=... / shorts/... / youtu.be/...).'
        },
        facebook: {
          type: 'string',
          description: 'Facebook Video ID hoặc URL.'
        },
        tiktok: {
          type: 'string',
          description: 'TikTok Video ID hoặc URL.'
        },
        publishedAt: {
          type: 'string',
          description: 'Tùy chọn: thời điểm đăng ISO-8601 (dùng tính khung giờ vàng VN).'
        }
      },
      required: ['slug'],
      additionalProperties: false
    }
  },
  {
    name: 'social_sync_analytics',
    description: 'Tự động kéo số liệu hiệu quả (view, watch-time, retention, like, comment, share, subs) và bình luận mới nhất từ API các nền tảng vào data/social-ledger.json rồi cập nhật data/channel-playbook.json.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description: 'Tùy chọn: chỉ đồng bộ 1 tập cụ thể; bỏ trống để đồng bộ toàn bộ các tập đã gắn link.'
        },
        platforms: {
          type: 'array',
          items: { type: 'string', enum: ['youtube', 'facebook', 'tiktok'] },
          description: 'Tùy chọn: giới hạn nền tảng cần đồng bộ.'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'social_import_studio_csv',
    description: 'Nạp file CSV export từ YouTube Studio, TikTok Studio hoặc Meta Business Suite vào data/social-ledger.json để bổ sung chỉ số nâng cao bị giấu trên API (Impressions, CTR %, 3s Hold %, Full Watch %).',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['youtube', 'facebook', 'tiktok'],
          description: 'Nền tảng nguồn của file CSV.'
        },
        csvPath: {
          type: 'string',
          description: 'Đường dẫn tuyệt đối tới file CSV đã export.'
        },
        slug: {
          type: 'string',
          description: 'Tùy chọn: chỉ định slug tập nếu CSV không có cột Video ID hoặc tiêu đề chứa "Tập <N>".'
        }
      },
      required: ['platform', 'csvPath'],
      additionalProperties: false
    }
  },
  {
    name: 'social_analyze_performance',
    description: 'Chạy AI Growth Coach: chấm điểm 0-100 từng tập trên 3 kênh, tìm nhóm Hook thắng lớn, giờ vàng đăng bài VN, thời lượng tối ưu, phân tích câu hỏi từ bình luận, cảnh báo tập cần tối ưu A/B và cập nhật data/channel-playbook.json.',
    inputSchema: {
      type: 'object',
      properties: {
        sendTelegramDigest: {
          type: 'boolean',
          description: 'Nếu true, gửi luôn bản tóm tắt hiệu suất sạch (không emoji) sang Telegram DM riêng.'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'social_suggest_next_episode',
    description: 'Kết hợp lệnh MT5 mới trong data/ledger-100.json với dữ liệu khán giả thật trong data/channel-playbook.json để đề xuất hướng kịch bản, Hook 3 giây đầu, BGM, độ dài mục tiêu, câu hỏi CTA và khung giờ vàng cho tập tiếp theo.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  }
];

function okJson(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
  };
}

function errText(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: String(message) }]
  };
}

export async function handleSocialToolCall(name, args = {}, deps = {}) {
  try {
    switch (name) {
      case 'social_status':
        return okJson(getSocialStatus(deps.statusOptions || {}));

      case 'social_prepare_publish':
        return okJson(prepareEpisodePublish(args.slug, { strict: Boolean(args.strict), ...deps.prepareOptions }));

      case 'social_publish_episode':
        return okJson(await publishEpisode(args.slug, {
          platforms: args.platforms,
          mode: args.mode || 'draft',
          scheduleAt: args.scheduleAt,
          facebookTarget: args.facebookTarget || 'feed',
          confirmPublic: Boolean(args.confirmPublic),
          dryRun: Boolean(args.dryRun),
          ...deps.publishOptions
        }, deps));

      case 'social_link_existing_post': {
        const links = {};
        if (args.youtube) links.youtube = { url: args.youtube, publishedAt: args.publishedAt };
        if (args.facebook) links.facebook = { url: args.facebook, publishedAt: args.publishedAt };
        if (args.tiktok) links.tiktok = { url: args.tiktok, publishedAt: args.publishedAt };
        return okJson(linkExistingEpisodePosts(args.slug, links, deps.linkOptions || {}));
      }

      case 'social_sync_analytics':
        return okJson(await syncSocialAnalytics({
          slug: args.slug,
          platforms: args.platforms,
          ...deps.syncOptions
        }, deps));

      case 'social_import_studio_csv': {
        const imported = ingestStudioCsv({
          platform: args.platform,
          csvPath: args.csvPath,
          slug: args.slug,
          ...(deps.csvOptions || {})
        });
        const ledger = loadSocialLedger(deps.csvOptions?.ledgerPath || DEFAULT_SOCIAL_LEDGER_PATH);
        const playbook = generateChannelPlaybook(ledger, {
          savePath: deps.csvOptions?.playbookPath || DEFAULT_PLAYBOOK_PATH,
          write: true
        });
        return okJson({ status: 'ok', ...imported, trackedEpisodesCount: playbook.trackedEpisodesCount });
      }

      case 'social_analyze_performance': {
        const ledger = loadSocialLedger(deps.analyzeOptions?.ledgerPath || DEFAULT_SOCIAL_LEDGER_PATH);
        const playbook = generateChannelPlaybook(ledger, {
          savePath: deps.analyzeOptions?.playbookPath || DEFAULT_PLAYBOOK_PATH,
          write: true
        });
        const digestText = formatWeeklyTelegramDigest(playbook);
        let telegramSent = null;
        if (args.sendTelegramDigest) {
          telegramSent = await (deps.sendTelegramText || sendTelegramTextMessage)(digestText);
        }
        return okJson({
          status: 'ok',
          playbook,
          digestPreview: digestText,
          telegramSent
        });
      }

      case 'social_suggest_next_episode':
        return okJson(buildNextEpisodeSuggestion(deps.suggestOptions || {}));

      default:
        return errText(`Tool không tồn tại: ${name}`);
    }
  } catch (err) {
    return errText(err?.message || String(err));
  }
}

export function createSocialStudioMcpServer(deps = {}) {
  const server = new Server(
    {
      name: 'videogen-social-studio',
      version: '1.0.0'
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: SOCIAL_MCP_TOOLS
  }));

  server.setRequestHandler(CallToolRequestSchema, async request => {
    const { name, arguments: args } = request.params;
    return handleSocialToolCall(name, args || {}, deps);
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const server = createSocialStudioMcpServer();
  const transport = new StdioServerTransport();
  server.connect(transport).catch(err => {
    console.error(`[videogen-social-mcp] Lỗi khởi động: ${err?.message || err}`);
    process.exit(1);
  });
}
