# MT5 Whiteboard Video Studio

Studio tự động dựng video hoạt hình **Bảng Trắng Vẽ Tay (Web5Ngay style)** dành riêng cho kênh **Hành Trình Bot MT5 · Phân Bổ Vốn · Quản Lý Cảm Xúc**, tối ưu cho Windows + CPU Intel (`h264_qsv` / `libx264`).

## Bộ chuẩn đã khóa cho kênh

| Thành phần | Lựa chọn mặc định |
|---|---|
| **Giọng đọc** | `Hải Đăng` — Nam Miền Bắc (`VieNeu-TTS` Local CPU 48kHz, miễn phí 100%) |
| **Bàn tay** | `H3` — Tay vẽ minh họa 2.5D cắt gọn nửa cẳng tay (`illustrated`, `scale: 0.92`) |
| **Tranh minh họa** | `I1` — Nét bút dạ `#1E1C1A` trên nền trắng `#FFFFFF`, tô màu điểm nhấn `brush` |
| **Bố cục & Phụ đề** | `L1` — Sketchnote chữ S đa vùng + Camera Zoom-Out toàn cảnh; tắt chữ đáy, xuất `.srt`/`.vtt` rời |
| **Âm thanh** | Tự động mix Podcast Mastering + Auto-Ducking BGM + Preset Chốt lời / Cắt lỗ |

---

## Quy trình làm 1 video mới (3 bước)

```powershell
# 0. Kiểm tra môi trường (chỉ cần chạy lần đầu hoặc sau khi cài máy mới)
npm run doctor

# 1. Khởi tạo tập mới (Video Ngày T2-T6 dùng daily, Tổng Kết Tuần dùng weekly)
npm run init -- 2026-11-14-phien-my --template daily
# Hoặc tổng kết tuần (mặc định nhạc B7, 6 vùng):
npm run init -- 2026-11-15-tong-ket-tuan --template weekly

# 2. Mở file projects/<slug>/episode.json để sửa số liệu lệnh MT5, lời thoại và chọn tranh/SFX

# 3. Chạy 1 lệnh xuất trọn gói (TTS -> Biên dịch 6 vùng -> Render MP4 + SRT + Player HTML)
npm run build -- 2026-11-14-phien-my
```

Thành phẩm nằm gọn trong `projects/<slug>/output/`:
- `film.mp4` — Video Full HD 1080p 30fps
- `player.html` — Trang HTML mở xem thử ngay kèm phụ đề & Contact Sheet
- `film.srt`, `film.vtt` — File phụ đề Tiếng Việt rời (upload YouTube / TikTok / CapCut)
- `film-contact-sheet.jpg` — Bảng ảnh kiểm tra nhanh bố cục toàn bộ các vùng

---

## Danh sách lệnh CLI

| Lệnh | Công dụng |
|---|---|
| `npm run doctor` | Kiểm tra FFmpeg, Intel QSV, Skia Canvas, Sharp, VieNeu-TTS, Fonts & tài nguyên kênh |
| `npm run init -- <slug> [--template daily\|weekly] [--bgm B1..B8] [--ratio 16:9\|9:16]` | Tạo mới `episode.json` và biên dịch sẵn `project.json` |
| `npm run build -- <slug> [--preview] [--force-tts]` | Chạy toàn bộ pipeline End-to-End (tự giữ cache audio nếu lời thoại chưa đổi) |
| `npm run compile -- <slug>` | Chỉ biên dịch lại `episode.json` -> `project.json` khi chỉnh tiêu đề/số liệu/nhạc nền |
| `npm run tts -- <slug> [--force]` | Chỉ chạy tổng hợp giọng đọc + căn mốc thời gian từng từ (`words.json`) |
| `npm run render -- <slug>` | Render lại video (tái sử dụng cache các shot chưa thay đổi) |
| `npm run preview -- <slug> [--seconds 15]` | Render nhanh 15 giây đầu để xem thử |
| `npm run clean -- [slug\|--all]` | Xóa `.cache/` để giải phóng dung lượng sau khi xuất xong |
| `npm test` | Chạy bộ unit test |

---

## Cấu trúc nhanh file `episode.json`

Mỗi tập chỉ cần chỉnh 1 file `projects/<slug>/episode.json`:

```json
{
  "title": "Nhật Ký Bot MT5 Ngày 14/11",
  "template": "daily",
  "ratio": "16:9",
  "zoomOutAtEnd": true,
  "bgm": { "preset": "B1", "gain": 0.5 },
  "zones": [
    {
      "heading": "LỆNH 1 · XAUUSD BUY H1",
      "accent": "red",
      "image": "@assets/illustrations/trading/sl-scissors-cut.png",
      "arrowToBadge": true,
      "narration": [
        "Đầu phiên bot chạm *cắt lỗ* cứng âm một Rờ, đóng gọn không gồng."
      ],
      "subhead": "Entry 2615 -> SL 2605",
      "badge": { "text": "-1.0R · CẮT LỖ", "color": "red", "style": "circle" },
      "notes": ["SL cố định 1.25 ATR"],
      "sfx": { "kind": "sl-shield", "matchPhrase": "cắt lỗ" }
    }
  ]
}
```

> **Mẹo đọc chuẩn Tiếng Việt (`narration`):** Phiên âm từ viết tắt/tiếng Anh sang cách đọc tiếng Việt (vd `"bót em ti năm"`, `"một Rờ"`, `"ba píp"`, `"Bít coi"`, `"Ê Tê Hát"`). Chữ hiển thị trên bảng trắng (`heading`, `badge`, `card`, `notes`) giữ nguyên chuẩn `MT5`, `-1R`, `+3R`, `USDJPY`. Bọc `*cụm từ*` quanh điểm cao trào để `sfx.matchPhrase` bắt tiếng ting/khiên chắn đúng nhịp nói.

---

## Kho Tài Nguyên Sẵn Có (`@assets/...`)

- **Nhạc nền Trading (`bgm.preset`):**
  - `B1` Erik Satie Gymnopédie No.1 *(Stoic / Kỷ luật — mặc định Video Ngày)*
  - `B2` Late Night Radio *(Lo-fi đêm khuya)*
  - `B3` Cipher *(Algo Bot công nghệ)*
  - `B4` Chill Wave *(Synthwave xu hướng)*
  - `B5` Clean Soul *(Triết lý phân bổ vốn)*
  - `B6` Cool Vibes *(Smooth Jazz bình tĩnh)*
  - `B7` Inspired *(Sáng sủa — mặc định Tổng Kết Tuần)*
  - `B8` Vivaldi Winter *(Kịch tính bão giá)*
- **Hiệu ứng âm thanh Trading (`zones[].sfx.kind`):**
  - Chốt lời (TP): `tp-kaching`, `tp-chime`, `tp-fanfare`, `tp-bot`
  - Cắt lỗ (SL): `sl-shield`, `sl-strings`, `sl-trombone`, `sl-alert`
- **Tranh minh họa `I1` sẵn có (`@assets/illustrations/trading/`):**
  - `bot-mt5-desk.png` · `sl-scissors-cut.png` · `tp-breakout-chest.png` · `wick-sweep-lens.png` · `maxdd-risk-shield.png` · `vps-single-chart.png`

---

## Cấu trúc thư mục

```text
stickman-custom/
├── assets/
│   ├── bgm/trading/           # 8 bản nhạc nền Trading (B1–B8) + catalog.json
│   ├── fonts/                 # Font Tiếng Việt OFL (Playpen Sans, Be Vietnam Pro, Anton...)
│   ├── hands/                 # Bàn tay bút dạ H3 (hand-illustrated.png)
│   ├── illustrations/trading/ # 6 tranh minh họa I1 nền trắng + catalog.json
│   ├── sfx/trading/           # 8 hiệu ứng âm thanh TP/SL + catalog.json
│   └── textures/              # Vân giấy bảng trắng (paper.png)
├── projects/
│   └── s00-hyperscalp-1-phut/ # Tập mẫu 1 phút thực chiến từ dữ liệu S00_HyperScalp_Python
├── docs/screenshots/          # Ảnh khung hình mẫu chuẩn kênh
├── src/
│   ├── cli.mjs                # Điểm vào CLI (doctor, init, build, compile, tts, render, clean)
│   ├── core/                  # Config, Zod Schema (Episode & Project), Cache SHA-256, QA
│   ├── pipeline/              # episode-compiler.mjs (biên dịch episode.json -> bảng trắng chữ S)
│   ├── engine/                # Canvas Renderer, Sketch Tracer, Hand, Captions, Audio, Encoder
│   └── providers/             # VieNeu-TTS (Local CPU), Edge TTS, Gemini TTS, Whisper Align, Image
└── tests/                     # Unit tests kiểm tra toàn bộ core & pipeline
```
