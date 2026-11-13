---
name: stickman-studio
description: "Đạo diễn và sản xuất tự động video bảng trắng Web5Ngay cho kênh Hành Trình Bot MT5 & Quản Trị Vốn trên Windows (VieNeu-TTS Hải Đăng + Bàn tay H3 + Tranh I1 + Sketchnote L1 + Nhạc/SFX Trading)."
---

# MT5 Whiteboard Video Studio — Quy Trình Đạo Diễn Video Tiếng Việt

## 1. Cấu Hình Kênh Đã Khóa Mặc Định
- **Giọng đọc:** `Hải Đăng` (`vieneu` Local CPU ONNX FP32 48kHz — không dùng int8 trên CPU Intel thế hệ 10).
- **Bàn tay (`H3`):** `illustrated` (`scale: 0.92`, `parkOffscreen: true`, cắt gọn nửa cẳng tay).
- **Tranh minh họa (`I1`):** Nét mực đen `#1E1C1A` trên nền trắng tinh `#FFFFFF` + chấm màu cam/đỏ (`colorReveal: 'brush'`). Kho sẵn có tại `@assets/illustrations/trading/` (`catalog.json`).
- **Bố cục & Phụ đề (`L1`):** Sketchnote chữ S + Camera Zoom-Out toàn cảnh ở vùng cuối; tắt phụ đề đốt đáy (`captions.mode: 'none'`), luôn xuất `.srt` / `.vtt` rời.
- **Chủ đề & Lịch kênh:**
  - **T2 – T6 (`--template daily`):** Tổng hợp **1–3 lệnh thực tế** từ Bot MT5 + 1 bài học phân bổ vốn (`% Risk`, `R:R`) / quản lý cảm xúc Stoic. *Không có lệnh thì nghỉ.*
  - **Cuối tuần (`--template weekly`):** Tổng kết toàn bộ tuần (Win/Loss, `MaxDD Brake`, bài học vận hành), không giao dịch.

## 2. Pipeline End-to-End 3 Bước Với `episode.json`

1. **Khởi tạo tập mới:**
   ```powershell
   npm run init -- <ten-tap-slug> --template daily   # hoặc --template weekly
   ```
   Tạo `projects/<slug>/episode.json` và biên dịch sẵn `project.json`.
2. **Điền dữ liệu lệnh MT5 & lời thoại vào `projects/<slug>/episode.json`:**
   - Lời thoại (`zones[].narration`): viết theo 5 nhịp giữ chân người xem, **phiên âm Tiếng Việt** cho thuật ngữ (`"bót em ti năm"`, `"một Rờ"`, `"chốt lời"`, `"cắt lỗ"`, `"píp"`), dùng `*cụm từ*` để tạo điểm nhấn & cho `sfx.matchPhrase` bắt nhịp chính xác.
   - Hình ảnh (`zones[].image`): trỏ tới `@assets/illustrations/trading/<ten-file>.png` hoặc `images/<anh-rieng>.png` (PNG nền `#FFFFFF` 960x720).
   - Nhạc nền (`bgm.preset`): `B1`..`B8` (`B1` Stoic Piano cho ngày, `B7` Inspired / `B8` Vivaldi cho cuối tuần).
   - SFX (`zones[].sfx`): `tp-kaching`, `tp-chime`, `tp-fanfare`, `tp-bot` / `sl-shield`, `sl-strings`, `sl-trombone`, `sl-alert`.
3. **Chạy 1 lệnh Build End-to-End & kiểm duyệt:**
   ```powershell
   npm run build -- <slug>
   ```
   Lệnh tự động kiểm tra cache audio (`audio/tts-meta.json`), chạy VieNeu-TTS nếu lời thoại thay đổi, biên dịch `episode.json` -> `project.json`, render MP4 (tăng tốc `h264_qsv`), xuất `.srt`/`.vtt`, `-contact-sheet.jpg`, và `output/player.html`.
   - **Bắt buộc** mở kiểm tra `projects/<slug>/output/film-contact-sheet.jpg` trước khi bàn giao để chắc chắn không đè chữ hay lệch khung Zoom-Out.
