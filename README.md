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

## Cài Đặt Trên Máy Mới (Pull Về Dùng Ngay)

### Yêu cầu hệ thống
- **Node.js `>= 22`** (dùng `--experimental-strip-types` không cần; bản thuần ESM + `@napi-rs/canvas`)
- **Python `3.10 – 3.12`** (chạy `VieNeu-TTS` và đồng bộ MT5)
- **FFmpeg + FFprobe** — trên Windows cài nhanh bằng 1 lệnh:
  ```powershell
  winget install Gyan.FFmpeg
  ```
  *(Studio tự dò FFmpeg cài qua WinGet hoặc `PATH`, không cần cấu hình tay).*

### 4 bước cài đặt & chạy thử ngay (không cần MT5)

```powershell
# 1. Clone repo & cài thư viện Node.js
git clone https://github.com/Cao-Thanh-Huy/video-gen.git
cd video-gen
npm install

# 2. Tạo môi trường ảo Python & cài VieNeu-TTS (Studio tự nhận .venv, không cần activate mỗi lần chạy)
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt

# (Chỉ cài thêm dòng dưới nếu chạy trên Windows Server đang mở MetaTrader 5 live)
.\.venv\Scripts\pip install MetaTrader5

# 3. Kiểm tra toàn bộ môi trường & chạy unit test (15/15)
npm run doctor
npm test

# 4. Render thử ngay tập mẫu có sẵn (lần đầu sẽ tự tải model giọng Hải Đăng từ HuggingFace ~1 lần duy nhất)
npm run build -- tap-01-lenh-001-003
```

> **Lưu ý cấu hình tài nguyên mặc định:** Repo giữ sẵn [config/resources.json](config/resources.json) ở chế độ `eco` (`25% CPU`, `1 worker`, `priority: idle`) để chạy êm trên laptop server đang chạy bot MT5. Nếu dùng máy cá nhân muốn xuất nhanh hơn, chạy `npm run build -- tap-01-lenh-001-003 --profile turbo` hoặc đặt lại mặc định bằng `npm run resources -- --reset`.

---

### Chuỗi Video Ngang `16:9` — Hành Trình 100 Lệnh Đầu Tiên (MT5 Live Sync)

Xem hướng dẫn cài đặt trên Windows Laptop Server và bộ 5 câu lệnh Antigravity hằng ngày tại [PROMPTS-100-LENH.md](PROMPTS-100-LENH.md).

```powershell
# 1. Đồng bộ lệnh đã đóng mới từ MT5 đang mở (bỏ qua lệnh đang chạy, lưu con trỏ lịch sử)
npm run mt5:sync -- --since 2026-11-13

# 2. Dựng gói tập Phân tích 1-3 lệnh mới + tự vẽ ảnh sóng Entry->Exit & Đường cong vốn
npm run mt5:prepare -- 2026-11-14-lenh-001-002 --template trade-batch --count 2

# Hoặc khởi tạo tập Tin nóng Internet / Kiến thức Trading / Tổng kết tuần (mặc định ngang 16:9, đối xứng 4 cạnh + Follow CTA)
npm run init -- 2026-11-14-tin-nong-vang --template hot-news
npm run init -- 2026-11-15-tam-ly-chuoi-thua --template topic
npm run mt5:prepare -- 2026-11-16-tong-ket-tuan --template weekly-100

# 3. Xuất video hoàn chỉnh (mặc định chạy chế độ eco mát máy nhường CPU cho MT5)
npm run build -- 2026-11-14-lenh-001-002
```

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
| `npm run doctor` | Kiểm tra FFmpeg, Intel QSV, Skia Canvas, VieNeu-TTS, Fonts & tài nguyên kênh |
| `npm run resources [-- --set --profile auto\|eco\|balanced\|turbo]` | Xem tải CPU/RAM hiện tại hoặc lưu cấu hình tài nguyên mặc định (`config/resources.json`) |
| `npm run init -- <slug> [--template daily\|weekly] [--bgm B1..B8] [--ratio 16:9\|9:16]` | Tạo mới `episode.json` và biên dịch sẵn `project.json` |
| `npm run build -- <slug> [--profile auto\|eco\|balanced\|turbo] [--max-cpu N] [--max-ram MB] [--workers N] [--preview] [--force-tts]` | Chạy toàn bộ pipeline End-to-End (tự động điều tiết CPU/RAM theo cấu hình hoặc tải máy thực tế) |
| `npm run compile -- <slug>` | Chỉ biên dịch lại `episode.json` -> `project.json` khi chỉnh tiêu đề/số liệu/nhạc nền |
| `npm run tts -- <slug> [--force] [--profile ...]` | Chỉ chạy tổng hợp giọng đọc + căn mốc thời gian từng từ (`words.json`) |
| `npm run render -- <slug> [--profile ...]` | Render lại video (hỗ trợ render nhiều shot song song theo `workers`, giữ nguyên cache shot) |
| `npm run preview -- <slug> [--seconds 15]` | Render nhanh 15 giây đầu để xem thử |
| `npm run clean -- [slug\|--all]` | Xóa `.cache/` để giải phóng dung lượng sau khi xuất xong |
| `npm test` | Chạy bộ unit test |

---

## Quản Lý Tài Nguyên (Setting + Dynamic `auto`)

Mặc định hệ thống chạy ở chế độ **`auto` (Dynamic)**: ngay trước bước đọc giọng (`tts`) và bước vẽ video (`render`), Studio tự đo `% CPU bận` + `RAM trống` của Windows để co giãn số luồng AI, bật/tắt `lowRam` (tiết kiệm ~630 MB RAM), chọn `1–4` worker render song song và đặt độ ưu tiên tiến trình để không làm khựng MT5 hay trình duyệt.

| Chế độ (`--profile`) | Phù hợp khi | Hành vi chính |
|---|---|---|
| `auto` *(mặc định)* | Dùng hằng ngày | Tự co giãn theo tải CPU & RAM trống lúc chạy |
| `eco` | Đang backtest MT5 / RAM trống ít | 2 luồng TTS + `lowRam` (~1.3 GB RAM) + 1 worker + `Idle Priority` |
| `balanced` | Vừa mở biểu đồ / lướt web vừa render | Tối đa 4 luồng TTS + `lowRam` + 2 worker + `BelowNormal Priority` |
| `turbo` | Muốn xuất nhanh nhất có thể | Full nhân vật lý + tối đa 4 worker `h264_qsv` song song |

**Cài đặt mặc định lâu dài hoặc ép trần thủ công:**
```powershell
# Lưu cố định profile eco hoặc trần 35% CPU vào config/resources.json
npm run resources -- --set --profile eco --max-cpu 35

# Đặt lại về mặc định Dynamic (auto)
npm run resources -- --reset

# Ép riêng cho 1 lần chạy
npm run build -- 2026-11-14-phien-my --profile turbo --workers 4
```
*(Hệ thống cũng tự khóa hàng đợi giữa các cửa sổ terminal để 2 lệnh xuất video không chạy đè RAM lên nhau; dùng `--no-lock` nếu muốn tắt.)*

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
│   ├── bgm/trading/           # 8 bản nhạc nền Trading (B1–B8)
│   ├── fonts/                 # 3 Font Tiếng Việt (BeVietnamPro Bold/SemiBold, PlaypenSans)
│   ├── hands/                 # Bàn tay bút dạ H3 (hand-illustrated.png)
│   ├── illustrations/trading/ # 6 tranh minh họa I1 nền trắng
│   ├── sfx/trading/           # 8 hiệu ứng âm thanh TP/SL
│   └── textures/              # Vân giấy bảng trắng (paper.png)
├── config/
│   └── resources.json         # Cấu hình mức tài nguyên mặc định (auto/eco/balanced/turbo)
├── projects/
│   ├── s00-hyperscalp-1-phut/ # Tập mẫu 1 phút dữ liệu S00_HyperScalp_Python
│   └── tap-01-lenh-001-003/   # Tập mẫu 16:9 Hành Trình 100 Lệnh (#001–#003) chạy thử ngay
├── src/
│   ├── cli.mjs                # Điểm vào CLI (doctor, resources, init, build, mt5:sync, mt5:prepare, clean)
│   ├── core/                  # Config, Schema thuần JS (0 extra deps), Resources, Cache SHA-256, QA
│   ├── pipeline/              # episode-compiler.mjs, chart-sketch.mjs, series-100.mjs, mt5-sync.py, vieneu-tts.py
│   └── engine/                # Canvas Renderer, Shot Worker, Sketch Tracer, Hand, Captions, Audio, Encoder
├── tests/                     # Unit tests kiểm tra toàn bộ core & pipeline
└── requirements.txt           # Danh sách gói Python (VieNeu-TTS + hướng dẫn MetaTrader5)
```
