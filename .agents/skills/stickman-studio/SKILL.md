---
name: stickman-studio
description: "Đạo diễn và sản xuất tự động video chuẩn thương hiệu tài chính 01 / Midnight Capital khung Feed 4:5 (1080x1350) gắn tin nóng thị trường thực tế cho kênh Hành Trình 100 Lệnh Thực Chiến MT5 vốn $1,000 theo góc nhìn trader phân tích kỹ thuật chuyên nghiệp trên Windows (VieNeu-TTS Hải Đăng + Fluency Guard + Midnight Capital Engine đồng nhất 100% + Biểu đồ nến thật MT5 kể cả S5 từ tick + Kiểm duyệt âm thanh & Full-Res + Gửi riêng đúng 3 message tối đa 5 hashtag có #trending sang Telegram)."
---

# MT5 Video Studio — Quy Trình Chuẩn `01 / Midnight Capital` (`4:5`)

## 1. Cấu Hình Kênh & Server Laptop MT5 Đã Khóa
- **Hệ thiết kế chuẩn mặc định đã khóa (`01 / Midnight Capital`):** Toàn bộ tập video (Tập 1..100) dùng cố định `theme: "midnight-capital"` (`src/engine/midnight-capital.mjs`), đồng nhất 100% từ giây `0.00s` đến hết phim — nền Navy đen `#070B13 -> #090E18 -> #120C17`, Champagne Gold `#D6B36A` / `#E8C167`, Ice White `#F3F5F8`, Coral Crimson `#FF4D62`, Mint Emerald `#27D17F`; tiêu đề Split-Serif (`Noto Serif Bold` + `Noto Serif Bold Italic`), UI/phụ đề `Montserrat` (không dùng `BeVietnamPro` vì vỡ dấu trong Skia), số liệu `Consolas`; không trộn cảnh sáng/tối, không hoạt hình, không tiếng bút sột soạt hay còi hú arcade.
- **Khung hình chuẩn duy nhất:** Mặc định chỉ xuất **khung Feed dọc `4:5` (`1080x1350`, `30fps`, `BT.709`, `AAC 48 kHz`, `-14 LUFS`, True Peak `<= -1.0 dBTP`)** để tối ưu hiển thị đa nền tảng (Facebook Page, TikTok, YouTube). Không xuất `16:9`, `1:1` hay `9:16` trừ khi người dùng yêu cầu riêng.
- **Tài nguyên Server (`config/resources.json`):** Khóa `profile: "eco"`, `maxCpuPercent: 25`, `maxRamMB: 1400`, `workers: 1`, `ttsThreads: 1`, `ffmpegThreads: 1`, `lowRam: true`, `priority: "idle"` và luôn render tuần tự từng tập để nhường tài nguyên cho MetaTrader 5 đang chạy live.
- **Lệnh CLI trên Windows PowerShell 5.1:** Nếu shell không có sẵn `node` trong `PATH`, gọi thẳng `& "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs ...` (tránh lỗi PowerShell `Restricted` với `npm.ps1`); Python venv ở `.venv\Scripts\python.exe`. Không nối lệnh bằng `&&` — luôn dùng `; if ($LASTEXITCODE -eq 0) { ... }`.
- **Giọng đọc & Nhạc nền đã khóa:** `Hải Đăng` (`vieneu` Local CPU ONNX FP32 48kHz trong `src/pipeline/vieneu-tts.py`: `temperature=0.68`, `top_k=24`, `top_p=0.92`, `repetition_penalty=1.14`, `silence_p=0.22`, nhịp nghỉ thực `0.34s` câu thường / `0.45s` `!?...` / `0.60s` chuyển cảnh, không trừ đúp khoảng lặng đầu-cuối, kết hợp Fluency Guard + 2-pass linear `loudnorm`). Nhạc nền luôn đặt `bgm.gain: 0.28` có auto-ducking:
  - `B8` (Vivaldi Winter Drama): tập có biến động tin nóng mạnh / giật sóng hai đầu.
  - `B1` (Gymnopédie Stoic): tập nhật ký thường / quản trị kỷ luật.
  - `B7` (Inspired): tập tổng kết tuần / chuỗi thắng.
- **Dữ liệu MT5 thật (XMGlobal có credit):**
  - Vốn hiệu dụng = `balance + credit` (ví dụ `$1,000.02` gốc).
  - Tự đọc `[sl ...]` / `[tp ...]` trong comment khi EA cập nhật SL/TP sau khi vào lệnh.
  - Với lệnh giữ dưới 1 phút (chỉ có 1 nến M1), tự động tổng hợp **nến 5 giây (`S5`) từ tick thật MT5 (`copy_ticks_range`)** để biểu đồ nến kín khung, không trống khoảng trắng.

## 2. Pipeline Sản Xuất 1 Tập Chuẩn (4 Bước)

### Bước 1 — Đồng bộ lệnh thật từ MT5 & Tra tin nóng thực tế
1. Đồng bộ lệnh đã đóng mới vào `data/ledger-100.json`:
   ```powershell
   & "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs mt5-sync
   ```
2. Dùng `search_web` tìm **tin nóng vĩ mô / thị trường tài chính thực tế** khớp ngày mở/đóng các lệnh (cổ phiếu dẫn dắt, Crypto, BOJ/Fed, CPI/NFP, cú quét thanh khoản...).
   - Chỉ dùng sự kiện, con số đã kiểm chứng từ nguồn uy tín; tuyệt đối không bịa số hay đoán giá.
   - Gắn tin nóng làm mạch dẫn xuyên suốt giữa bối cảnh thị trường và quyết định vào/thoát lệnh phân tích kỹ thuật thực tế (tuyệt đối không nhắc "Bot", "EA" hay "giao dịch tự động").
3. **Bước 1.5 — Đọc vòng lặp dữ liệu kênh trước khi viết kịch bản:**
   - Gọi MCP tool `social_suggest_next_episode` (hoặc chạy `& "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs social-suggest`, kết hợp đọc thêm **Metricool MCP** nếu đã đăng nhập để lấy khung giờ vàng & so sánh kênh đối thủ) và đọc `data/channel-playbook.json` (nếu có).
   - Ưu tiên áp dụng nhóm Hook, khung độ dài giữ chân tốt nhất (`60–85s`), BGM phù hợp và câu hỏi CTA rút ra từ bình luận thật của khán giả vào `episode.json` của tập mới.

### Bước 2 — Khởi tạo & Biên tập `episode.json` (Khung Feed `4:5`)
1. Tạo khung dự án từ sổ cái (mặc định `--ratio 4:5`):
   ```powershell
   & "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs mt5-prepare <slug> --template trade-batch --trades <a,b,c> --ratio 4:5
   ```
2. Chỉnh `projects/<slug>/episode.json` bằng `edit_file` (không dùng chuỗi PowerShell double-quote có `$1`, luôn giữ `"theme": "midnight-capital"`):
   - **Metadata `midnight` cho từng zone:** Gắn `{ kicker, headlineParts: ["Phần trắng đứng ", "phần vàng nghiêng."], subtitle, quote / ctaQuote }` để tiêu đề Split-Serif sắc nét, câu trích dẫn cân đối 2 dòng và chỉ hiện đúng nhịp chốt lệnh / CTA.
   - **Zone 1 (`cold-open`):** Mở thẳng bằng cảnh nến thật kịch tính nhất của tập ngay giây `0.00s` (Zero-Blank Frame 0, khớp chính xác SFX `boom` + `stamp`, giữ đồng nhất nền `midnight-capital`, không spoiler tổng kết cuối).
   - **Các Zone lệnh (`chart-focus`):** Lồng nguyên nhân thị trường thật vào lời thoại, giữ nguyên số liệu thật trong `tradeData`/`badge`, bọc `*cắt lỗ*` hoặc `*chốt lời*` đúng nhịp để `sfx.matchPhrase` khớp tiếng; tuyệt đối không spoil sớm kết quả hay thời gian giữ trước lúc nến chạm chốt.
   - **Zone cuối (`equity-scoreboard`):** Đường cong Equity thật chạy live đồng bộ 100% với số dư ở cột dưới, mở khóa từng dòng lệnh `#001/#002/...` khi đường cong đi qua, hiển thị thanh tiến độ `X / 100` và chỉ trượt hiện câu hỏi CTA vàng đúng nhịp giọng đọc hỏi khán giả.
   - **Thumbnail Poster dọc `9:16` (`1080x1920`, bỏ hẳn mẫu ngang `1280x720`):** Dùng `src/engine/thumbnail.mjs` kết hợp `assets/brand/page-avatar.jpg` và ảnh nền sự kiện tin nóng + biểu đồ kính 3D không chữ (`images/thumb-hero-bg.png` sinh bằng `image-generator`, tuyệt đối KHÔNG vẽ hay gắn Robot 3D). Khi viết prompt `image-generator` bắt buộc chia đúng **5 vùng âm bản** để không đè UI:
     1. Trên trái (`0–35% W, 0–22% H`): nền tối mờ sạch cho logo tròn.
     2. Trên phải (`58–100% W, 8–42% H`): chân dung / chủ thể tin nóng đặt lệch phải (`x >= 700px`) để thẻ `BREAKING NEWS` (`x: 330..696`) không che mắt/mặt.
     3. Trung tâm (`10–90% W, 28–74% H`): nền tối trầm tương phản cao cho cụm chữ 3D.
     4. Dưới trái (`0–62% W, 74–94% H`): bóng tối sạch cho bảng `MT5 Terminal`.
     5. Dưới phải (`62–100% W, 72–94% H`): bảng kính 3D biểu đồ nến kỹ thuật + đường xu hướng vàng phát sáng — **cấm tuyệt đối Robot, Android, chữ, số, logo**.
     - Chuyển ảnh `.jpg` sang `projects/<slug>/images/thumb-hero-bg.png` (`1080x1920`) bằng `@napi-rs/canvas`; cấu hình `episode.thumbnail` với `"overlayRobot": false`, bám sát sự kiện nóng của tập; bảng `MT5 Terminal` góc dưới trái in **100% lệnh thật MT5**; chân trang 3 cột giữ cố định `Phân Tích Kỹ Thuật | Quản Trị Rủi Ro | Học Hỏi Mỗi Giao Dịch`.
   - **Metadata đăng bài (`publishTitle`, `publishSummary`, `telegramChannelUrl`, `hashtags`):**
     - `publishTitle` theo **Mẫu A** (`<= 100` ký tự): `Tập <N> | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: <Sự kiện / Hook chính> (<Kết quả cụm>)`
     - `hashtags`: **tối đa 5 hashtag**, **bắt buộc có `#trending`**, ưu tiên `#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #<ChuDeTap> #trending`.
     - `telegramChannelUrl` (link CTA mặc định — XM Copy Trading): `https://social.tp-redirect.com/s/YleLoAjg` (KHÔNG chèn mã QR vào video; lời thoại kết & dải CTA kêu gọi theo dõi trên kênh và qua Copy Trade XM ở phần mô tả)
     - Tuyệt đối không dùng icon/emoji, không nhắc "Bot" / "tự động" và không để lọt mã `BOT_EXIT`.
3. **Chuẩn lời thoại Hải Đăng tự nhiên (chống giọng máy / giật khựng):**
   - Đọc **mốc giá tròn tự nhiên** trong lời thoại (`vùng 1.810$`, `quanh mốc 63.870$`) thay vì ép TTS đọc chuỗi thập phân 6–10 âm tiết (`1810,68`, `63873,55`), trong khi biểu đồ trên màn hình vẫn hiển thị chính xác từng chữ số thập phân MT5.
   - Giữ tự nhiên các thương hiệu & từ tiếng Anh quen thuộc (`CEO`, `Nvidia`, `Jensen Huang`, `Bitcoin`, `Crypto`, `FOMO`); để `normalize_vi_spoken` xử lý `MT5`, `ETH`, `BTCUSD`, `USDJPY`, `R:R`, `S5/M1/H1` và số tiền (`$1,000`, `4,55$`, `905,44$`). Viết theo ngôi thứ nhất ("mình") với ngôn ngữ phân tích kỹ thuật thực chiến (`vùng cản`, `gãy cấu trúc tăng`, `xung lực suy yếu`, `nhịp phá vỡ`, `động lượng`, `quét thanh khoản`, `chủ động cắt lỗ sớm`).
   - Với vế câu dài (`> 20` âm tiết), tách mệnh đề tự nhiên bằng dấu phẩy `,` và chèn `[ngắt 0.35s..0.45s]` ở điểm nhấn hoặc chuyển ý mạnh. Kiểm tra `HANGING_VN_END_WORDS` trong `midnight-capital.mjs` nếu xuất hiện từ đơn treo cuối dòng karaoke.

### Bước 3 — Render & Kiểm Duyệt Âm Thanh + Full-Res Bắt Buộc (Self-QA)
1. Render video (tạm chưa gửi Telegram để kiểm duyệt trước):
   ```powershell
   & "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs build <slug> --no-telegram
   ```
2. Kiểm tra kỹ trước khi giao:
   - **Quét chống lọt từ "Bot" / `BOT_EXIT`:** Rà soát `episode.json`, `project.json` và `output/film.srt` đảm bảo 0 chuỗi `bot|robot|tự động|BOT_EXIT` hiển thị cho người xem (chỉ cho phép metadata nội bộ `overlayRobot: false` và `exitReason: "BOT_EXIT"` đã map giao diện sang `CHỦ ĐỘNG THOÁT` / `Chủ động thoát sớm`).
   - **Kiểm duyệt giọng đọc & master audio:** Đọc `audio/words.json` kiểm tra `fluencyPenalty` từng câu (nếu câu nào `>= 80` thì chỉnh dấu phẩy ngắt nhịp rồi chạy lại `tts --force`), sau đó **nghe trực tiếp** `audio/narration.wav` và `.cache/shots/film-audio.m4a` bằng `read_file` để đảm bảo ngữ điệu tự nhiên, không khựng, không nuốt chữ, không có từ "Bot", nhạc nền `0.28` ducking mượt không bơm nén.
   - **Đo thông số video + `loudnorm` (dùng `FFMPEG_BIN` từ `src/core/config.mjs`, không require `ffmpeg-static`):** Xác nhận `1080x1350` (`4:5`), `30fps`, `bt709`, `48000 Hz`, loudness ~`-14.0 LUFS`, True Peak `<= -1.0 dBTP`.
   - **Kiểm duyệt khung hình Full-Res `1080x1350`:** Trích xuất khung hình `0.00s`, điểm chạm chốt từng lệnh và cảnh Tổng kết từ `output/film.mp4`, mở xem bằng `read_file` cùng `output/film-contact-sheet.jpg` và `output/thumbnail.png`:
     - Zero-Blank Frame 0: giây `0.00s` phải sắc nét 100%, không mờ, không thiếu ký tự `$1` hay lỗi dấu tiếng Việt.
     - Biểu đồ nến kín khung, trục thời gian đều (`0s–40s`, `0m–5m`, `0h–20h`), đồng hồ làm tròn phút chuẩn khớp mô tả, không kéo đường nối giá xiên chéo và không hiện pill xanh `+$0.00` giả ở đầu lệnh.
     - Không spoil sớm trước khi nến đóng (chỉ hiện `ĐANG CHẠY LỆNH` / `ĐANG GIỮ LỆNH`, ẩn câu trích dẫn cho đến đúng nhịp chốt).
     - Phụ đề karaoke giữ trọn cụm từ ghép tiếng Việt theo mệnh đề `project.captions`, gạch vàng không nhấp nháy tắt ở khoảng nghỉ ngắn; cảnh Tổng kết có số dư khớp tuyệt đối với đầu đường cong Equity đang chạy.
     - **Thumbnail dọc `9:16` (`1080x1920`):** Xác nhận đúng kích thước `1080x1920`, không lỗi dấu tiếng Việt, logo tròn góc trên trái + thẻ cọ vàng `TẬP <N>` góc trên phải + thẻ `BREAKING NEWS` (`x: 330, w: 366`) **không che mắt/khuôn mặt nhân vật tin nóng** + chữ vệt cọ vàng/đỏ/3D neon (`THỰC CHIẾN MT5 | VỐN $1,000`) + bảng `MT5 Terminal` đúng 100% lệnh thật + biểu đồ kính 3D góc dưới phải (KHÔNG có Robot 3D) + thanh chân trang 3 cột sắc nét.
   - Đọc `output/film.srt` đảm bảo không cắt đôi từ ghép Tiếng Việt.
   - Khi có chỉnh sửa engine hoặc copy mặc định, chạy đủ bộ test tự động (`& "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" --test tests/visual-upgrade.test.mjs tests/series-100.test.mjs tests/telegram-sender.test.mjs tests/engine.test.mjs`) đảm bảo pass 100%.

### Bước 4 — Chụp Ảnh MT5 History Chart Thật & Gửi Riêng 3 Cụm Message Sang Telegram
- Trước khi gửi Telegram, luôn gọi cầu nối chụp ảnh gốc không chỉ báo trực tiếp từ MT5 (`ChartScreenShot 1366x768`) cho **toàn bộ các lệnh thuộc tập** (1 ảnh nếu 1 lệnh, nhiều ảnh nếu tập có nhiều lệnh):
  ```powershell
  & "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" scripts/capture_mt5_history_charts.mjs <slug>; if ($LASTEXITCODE -eq 0) { & "C:\Users\os\AppData\Local\Programs\nodejs\node.exe" src/cli.mjs telegram <slug> }
  ```
- Hệ thống khóa bảo mật 2 lớp (chỉ nhận `TELEGRAM_CHAT_ID` cá nhân số nguyên dương và gọi `getChat` xác nhận `chat.type === "private"`, ưu tiên IPv4 `ipv4first`), gửi sạch không emoji (tối ưu đăng chéo Facebook Page, YouTube và TikTok):
  1. **Message 1:** Video `film.mp4` (`4:5`) với caption gồm dòng 1 là **Tiêu đề đăng (Mẫu A)** sạch (`<= 100` ký tự cho YouTube Title), cách 1 dòng trống kèm **tối đa 5 hashtag trọng tâm (bắt buộc có `#trending`)** — dán trọn vẹn làm caption Facebook Page / TikTok.
  2. **Message 2:** **Ảnh chụp gốc MT5 History Chart không chỉ báo (`output/history-chart-<NNN>.png` — 1 ảnh hoặc tự gom album `sendMediaGroup` nếu tập có nhiều lệnh)** kèm **caption bình luận ghim siêu ngắn** (1 dòng kết quả + link XM Copy Trading `https://social.tp-redirect.com/s/YleLoAjg` + 1 dòng miễn trừ trách nhiệm, không viết mô tả dài dòng) để tải ảnh và dán thẳng bình luận ghim dưới bài đăng.
  3. **Message 3:** Ảnh **Thumbnail dọc `9:16` (`1080x1920`)** `thumbnail.png` (không caption thừa).

### Bước 5 — Phân Phối Đa Kênh & Đồng Bộ Thống Kê qua MCP (Tùy chọn sau kiểm duyệt)
- **Đăng/Lên lịch an toàn (Approval Gate):** Gọi MCP tool `social_prepare_publish` để kiểm duyệt sạch chuẩn `AGENTS.md`, sau đó gọi `social_publish_episode` với `mode: "draft"` hoặc `"schedule"` (hoặc chạy CLI `social-publish <slug> --platforms youtube --mode draft`) để đẩy video lên kênh ở trạng thái nháp/hẹn giờ chờ duyệt 1 chạm. Tuyệt đối không đăng `public` nếu chưa có xác nhận `confirmPublic: true`.
- **Gắn tập đã đăng thủ công:** Gọi `social_link_existing_post` (hoặc `social-link <slug> --youtube <url> --facebook <url> --tiktok <url>`) để đưa các tập cũ vào `data/social-ledger.json`.
- **Kéo thống kê & rút bài học AI:** Định kỳ gọi `social_sync_analytics` + `social_analyze_performance` (và bổ sung `social_import_studio_csv` nếu có CSV từ YouTube/TikTok/Meta Studio) để cập nhật `data/channel-playbook.json` và gửi báo cáo tuần sạch không emoji về Telegram DM riêng.
