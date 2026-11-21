---
name: stickman-studio
description: "Đạo diễn và sản xuất tự động video bảng trắng Web5Ngay cho kênh Hành Trình Bot MT5 & Quản Trị Vốn trên Windows (VieNeu-TTS Hải Đăng + Bàn tay H3 + Tranh I1 + Sketchnote L1 + Nhạc/SFX Trading)."
---

# MT5 Whiteboard Video Studio — Quy Trình Đạo Diễn Chuỗi 100 Lệnh (`16:9`)

## 1. Cấu Hình Kênh & Server Laptop Cũ Đã Khóa Mặc Định
- **Khung hình chuỗi 100 lệnh:** Hỗ trợ cả **`16:9` (`1920x1080`)** cho YouTube/Facebook Watch và **`9:16` (`1080x1920`)** chuẩn Safe-Zone cho Facebook Reels / YouTube Shorts / TikTok (`--ratio 16:9|9:16`), tự xuất chuẩn HD `BT.709`, âm thanh `AAC 48 kHz`, `-14 LUFS`, True Peak `<= -1.0 dBFS`.
- **Tài nguyên Laptop Server (`config/resources.json`):** Mặc định khóa `profile: "eco"`, `maxCpuPercent: 25`, `maxRamMB: 1400`, `workers: 1`, `ttsThreads: 1`, `lowRam: true`, `priority: "idle"` để máy chạy mát và ưu tiên tuyệt đối cho Bot MT5 Live.
- **Giọng đọc & Nhạc nền:** `Hải Đăng` (`vieneu` Local CPU ONNX FP32 48kHz — đã chuẩn hóa đọc `R` thành `"e rờ"`, `M5`/`M15`/`H1` tự nhiên). Toàn bộ 8 preset nhạc nền `B1–B8` và `sl2` là **nhạc nguyên bản CC0** (`src/tools/generate-original-bgm.py`) — 0% rủi ro bản quyền Content ID trên YouTube/Facebook.
- **Biểu đồ Nến thật MT5 & Bàn tay (`H3`):** Giữ nguyên sóng OHLC thật từ MT5 (`inTradeWave` / `wave`, `waveTimeframe`, `inTradeCandleCount`, mặc định tự chọn TF theo thời gian giữ lệnh hoặc `--timeframe M5|M15|H1` để gọn `<= 20` nến), thanh R-Meter tính đúng khoảng cách SL/TP thật, nền trắng `#FFFFFF` nét mực `#1E1C1A` + `colorReveal: 'brush'`.
- **Phụ đề:** Hỗ trợ phụ đề Karaoke đốt cứng (ngắt đúng mệnh đề không cắt đôi từ ghép Tiếng Việt, chừa Safe-Zone 20% đáy cho `9:16`) kèm xuất `.srt` / `.vtt` rời (nếu dùng phụ đề đốt cứng thì không bật đè `.srt` khi đăng YouTube/FB).

## 2. Nhịp Sản Xuất Xen Kẽ (~65–80 Video Cho 100 Lệnh)
1. **Đồng bộ & kiểm tra sổ cái MT5:**
   ```powershell
   npm run mt5:sync -- [--timeframe auto|M1|M5|M15|M30|H1|H4]
   ```
   - Chỉ lấy **lệnh đã đóng** xuất hiện sau con trỏ `cursor` trong `data/ledger-100.json` (bỏ qua lệnh đang chạy).
   - Tự tính `Net Profit`, `R-Multiple`, `Slippage`, `MAE/MFE` và lưu sóng nến `Entry -> Exit`.
   - Đọc trường `recommendation` để biết hôm nay nên dựng loại video nào:
     - **`trade-batch` (`2–3 video/tuần`, `1–3 lệnh/video`):** Khi có lệnh đóng mới chưa lên sóng.
     - **`hot-news` hoặc `topic` (`1–2 video/tuần`):** Ngày chưa đủ lệnh đóng mới — làm xen kẽ để giữ nhịp kênh.
     - **`weekly-100` (`1 video cuối tuần`):** Tổng hợp tuần + đường cong vốn `X/100 lệnh`.

## 3. Pipeline 3 Bước Tạo Video Thực Chiến

### A. Video Phân Tích Cụm Lệnh / Tổng Kết Tuần (`trade-batch` / `weekly-100`)
1. Chạy `npm run mt5:sync` để lấy lệnh đóng mới vào `data/ledger-100.json`.
2. Chạy `npm run mt5:prepare -- <slug> --template trade-batch --count 2` (hoặc `--template weekly-100`). Lệnh này tự vẽ `images/trade-wave-XXX.png`, `images/equity-100.png`, xuất `mt5-context.json` (có sẵn gợi ý phiên âm `speechHints`) và tạo `episode.json` + `project.json`.
3. Đạo diễn biên tập lại `projects/<slug>/episode.json` dựa trên `mt5-context.json`:
   - Giữ lời thoại súc tích, có chiều sâu phân tích cho video **45–60s (~160–215 chữ toàn tập)**, tận dụng thẻ `[ngắt 0.45s]` hoặc dấu `...` để lấy hơi nhấn nhịp giữa các ý quan trọng.
   - **Viết Tiếng Việt sạch trong `narration`** (`Bot MT5`, `-1,05R`, `+2,48R`, `29,5 pip`, `14,86$`, `#100`) để `.srt`/`.vtt` hiển thị chuẩn đẹp — `vieneu-tts.py` (`normalize_vi_spoken`) sẽ tự đọc thành `"e rờ"`, `"em ti năm"`, số/ký hiệu cho `Hải Đăng`. Bọc `*cụm từ*` quanh điểm cao trào (`*cắt lỗ*`, `*chốt lời*`) để `sfx.matchPhrase` khớp tiếng. Tránh ký tự `→` (`U+2192`) trong card/callout/notes (dùng `—`, `–` hoặc `·`).
   - Không sửa số liệu thật trong `card`/`badge`/`callout`/`notes`.
4. Chạy `npm run build -- <slug>` để xuất MP4, SRT/VTT, Contact Sheet và tự đánh dấu `featuredIn` trong `data/ledger-100.json`.

### B. Video Tin Nóng Internet (`hot-news`) Hoặc Kiến Thức Hệ Thống (`topic`)
1. Dùng `search_web` tìm tin tức vĩ mô / thị trường tài chính nóng trong **24–48 giờ qua** (Vàng, BTC, USD, Fed/CPI/NFP, cú quét thanh khoản, biến động spread...).
2. **Tiêu chuẩn kiểm chứng tin nóng bắt buộc:**
   - Chỉ dùng số liệu, ngày giờ, sự kiện đã kiểm chứng từ nguồn tin tài chính uy tín; **tuyệt đối không** bịa số hoặc đoán giá kiểu "kèo chắc thắng".
   - Giữ giọng văn Stoic của kênh: *Đám đông FOMO/hoảng loạn thế nào vs. Hệ thống Bot & Quản trị vốn 1%/lệnh phòng thủ ra sao*, luôn móc nối về hành trình kiểm chứng 100 lệnh trên MT5.
3. Chạy `npm run init -- <slug> --template hot-news` (hoặc `--template topic`), chỉnh `projects/<slug>/episode.json` (4 vùng `16:9`), rồi chạy `npm run build -- <slug>`.

## 4. Kiểm Duyệt Bắt Buộc Trước Khi Bàn Giao
- Luôn kiểm tra `projects/<slug>/output/film-contact-sheet.jpg` (hoặc `preview-contact-sheet.jpg`) để bảo đảm chữ & cột thông số cân tâm dọc, đối xứng hai lề, biểu đồ nến OHLC `trade-wave-XXX.png` và đường cong vốn `equity-100.png` nét rõ không bệt màu, không đè chữ, và màn hình cuối hiển thị thẻ Follow CTA sạch sẽ.
