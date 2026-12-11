---
description: Workspace rules for producing 9:16 3D stop-motion claymation trading Reels for Hành Trình 100 Lệnh MT5.
---

# Video Trading Workspace Rules

When the user asks to create, refactor, or render a vertical `9:16` 3D claymation trading video (or refactor an MT5 episode video), **read and follow `.agents/skills/claymation-reels/SKILL.md` before writing scripts or generating artwork**.

## Non-Negotiable Visual & Audio Standards

1. **Zero UI Slop Over Clay:** Never place neon-bordered glass header badges, top progress bars, flat SVG/HTML charts, or HTML poll cards over 3D claymation footage. The ONLY overlays allowed are:
   - Clean bold white centered `BeVietnamPro` subtitles (`47px`, dark stroke, `bottom: 350px`).
   - One subtle bottom compliance line (`16px`, `opacity: 0.44`, `bottom: 66px`).
2. **All Charts & Choices Must Be Sculpted 3D Clay:**
   - **Candlestick chart shots:** Full-frame macro wooden chalkboard molded in 3D polymer clay — **NO human character in chart shots**. Include symbol + timeframe (e.g. `USDJPY H1`) and exact price/pip levels (max 3–4 crisp clay labels per board).
   - **Equity curve shots:** Full-frame 3D clay chalkboard — **NO human character**. Show ONLY starting capital (e.g. `$1,000`) and current balance (e.g. `$893.32`).
   - **A/B poll shots:** Character holds physical hand-molded 3D clay `A` (green) and `B` (red) tablets.
3. **Full-Frame Edge-to-Edge Clay Dioramas:** Fill 100% of the `9:16` vertical frame with rich warm studio details (wooden bookshelves, brass desk lamp, monitors). Never leave an empty dark top margin for UI headers.
4. **Exact Real MT5 Data & Phonetic Vietnamese TTS:**
   - Never alter real MT5 figures.
   - Always pair `display` text with explicit `spoken` Vietnamese text for `VieNeu-TTS` (`Hải Đăng`) so `R` reads as `"e rờ"` (never `"giờ"`), `1:3` reads as `"một ăn ba"`, `USDJPY` as `"Đô Yên"`, `XAUUSD` as `"Vàng"`, `MT5` as `"Mờ Tê Năm"`, `Copy Trade XM` as `"Cóp pi Trây Ích Em"`.
5. **Mandatory 2-Gate QA:**
   - Visually inspect EVERY generated clay chart image digit-by-digit via `read_file` before staging.
   - Inspect preview stills (`remotion still`) before full render, and inspect the final mastered MP4's full contact sheet + `ffprobe` (`1080x1920`, `yuv420p`, `bt709`, `48kHz`) + `volumedetect` (`max_volume <= -1.0 dB`) before delivering.
