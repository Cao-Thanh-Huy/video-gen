---
name: claymation-reels
description: Use when creating, refactoring, or rendering vertical 9:16 3D stop-motion claymation trading videos in Remotion with VieNeu-TTS for Hành Trình 100 Lệnh MT5.
---

# MT5 3D Claymation Reels Production Runbook

Produce cohesive `9:16` (`1080×1920`, `30fps`) stop-motion 3D claymation trading videos using 100% free local tools (`image-generator` + `VieNeu-TTS` + `Remotion` + `FFmpeg`) with zero "AI UI template" clutter.

**Core principle:** Every visual element — characters, candlestick charts, equity curves, and A/B choices — lives physically inside the same handcrafted matte polymer-clay world. Violating the letter of these rules breaks visual immersion.

---

## 1. Visual Output Contract (Zero AI Slop)

Every frame of the final video consists of **exactly three layers**:
1. **Full-bleed 9:16 3D claymation diorama** filling 100% of the vertical frame edge-to-edge (warm bookshelves, brass lamp, wooden desk, monitors — zero empty dark top void).
2. **Clean centered bold white Vietnamese subtitles** (`BeVietnamPro` Bold, `47px`, `#FFFFFF`, `-webkit-text-stroke: 8.5px rgba(8,10,14,0.94)`, `bottom: 350px`, 3–6 words per chunk, never splitting Vietnamese compound words).
3. **Subtle compliance credit** (`16px`, `opacity: 0.44`, `bottom: 66px`): `Hành Trình 100 Lệnh MT5 · Dữ liệu thật — Không phải lời khuyên đầu tư`.

**Strictly Forbidden (NO exceptions):**
- Top floating neon/glass title boxes (`RuleBadge`, header cards, banners)
- Top progress bars
- Flat vector/SVG/HTML candlestick or equity HUD overlays
- HTML poll cards or CTA buttons pasted over clay scenes
- Neon karaoke word-highlighting boxes

### Rationalizations That Break Quality — STOP Immediately

| Excuse | Reality |
|---|---|
| "Adding a top glass badge makes stats clearer" | Looks like AI slop and clashes with clay. Put key numbers physically on the clay chart and in spoken narration/subtitles. |
| "A small SVG chart HUD saves regenerating images" | Unreadable on phones and breaks the stop-motion world. Always sculpt full-frame 3D clay chart boards. |
| "Putting the trader next to the chart adds personality" | Shrinks the chart so candles and prices become illegible. Keep chart shots **100% chart-only**. |
| "I'll skip checking digits on the generated clay chart" | One misprinted price digit invalidates real MT5 data. Always `read_file` every chart image and verify every character. |
| "Default `remotion render` output is ready to post" | Raw output uses `yuvj420p` and quiet audio (`~-21 dB`). Always run `scripts/master-and-qa.py`. |

---

## 2. Scene Architecture & Full-Screen 3D Clay Charts

Use the locked character bible and exact prompt templates in [references/style-and-prompt-bible.md](./references/style-and-prompt-bible.md), matching the 4 archived visual anchors in `remotion-studio/public/images/anchors/`.

| Scene Type | Visual Rule | Text/Numbers Allowed Inside Image |
|---|---|---|
| **Character / Psychology** | Same Vietnamese clay trader (charcoal hoodie + dark navy overshirt), full-frame cozy study | **Zero** text, letters, or numbers (except pure icons like 6 red `X` + 1 gold `?`) |
| **Candlestick Chart** | **Chart ONLY — NO human character**. Giant wooden-framed dark-slate clay chalkboard filling ~90% of `9:16`, identical frame scale across consecutive chart shots | Max **3–4 crisp clay labels**: Symbol+TF (`USDJPY H1`), Entry, SL/Exit, 1 key pip/PnL tag (`-20 PIP`, `+55 PIP`, `+$8.87`) |
| **Equity Curve** | **Chart ONLY — NO human character**. Giant dark-slate clay chalkboard with red drawdown + valley flag + rising emerald arrow, clay cash & brass bull on desk ledge | **ONLY 2 crisp clay numbers**: starting capital (`$1,000`) + current balance (`$893.32`) |
| **Ending / Debate Shot** | Sharp visual contrast prop grounded in real MT5 numbers (e.g. tiny green coin vs heavy cracked gold bar) — avoid generic textbook A/B quizzes | **Zero** text |
| **Closing CTA** | Trader giving friendly thumbs-up next to miniature gold-and-navy clay bot & green monitor + signature line (`"thắng không giấu, thua không xóa"`) | **Zero** text |
| **Minimal 9:16 Thumbnail** | Bespoke 3D clay poster art with clean moody dark top 30% + `scripts/build-clay-thumbnail.py` (`1080×1920`, ONLY 3 elements: art + tiny top pill + 2-line curiosity hook — zero tables/footers) | **Zero** text inside base art (overlay via Pillow `BeVietnamPro-Bold`) |

---

## 3. End-to-End Production Workflow (5 Steps)

### Step 1: Write Episode Script JSON
Create `remotion-studio/src/data/episodes/<slug>.script.json` with 12–16 shots (~3–6s each, target final duration `65–88s` at `1.12x` tempo).
- Preserve **100% real MT5 numbers** unchanged.
- Every line MUST define both `"display"` (clean subtitle Vietnamese) and `"spoken"` (explicit Vietnamese phonetics — see phonetic dictionary in [references/style-and-prompt-bible.md](./references/style-and-prompt-bible.md) so `R` always reads `"e rờ"` and `1:3` always reads `"một ăn ba"`).
- Mark chart shots with `"isChart": true` (triggers gentler `1.4px` stop-motion jitter so clay digits remain crisp).

### Step 2: Generate Voiceover + Word-Synced Captions
Run the reusable TTS pipeline from `remotion-studio/`:
```bash
../.venv/bin/python scripts/build-clay-voice.py --script src/data/episodes/<slug>.script.json --tempo 1.12
```
Verify the printed caption list has zero split Vietnamese compound words and total duration sits cleanly in `60–90s`.

### Step 3: Generate & Visually Verify All Clay Scenes
Invoke `image-generator` subagents in parallel batches (5–6 at a time) using the exact templates in [references/style-and-prompt-bible.md](./references/style-and-prompt-bible.md).
- **Mandatory Digit Gate:** Open **every** chart/equity/poll image with `read_file` and verify every single letter, dot, comma, and digit matches real MT5 data. Regenerate any image with typos, unwanted text, empty dark ceilings, or character drift.
- Stage verified `.jpg` files into `remotion-studio/public/images/<slug>/`.

### Step 4: Wire Composition Using `ClaymationReelPlayer`
Register the episode in `remotion-studio/src/Root.tsx` using `<ClaymationReelPlayer timeline={episodeTimeline} />` (from `src/components/ClaymationReelPlayer.tsx`) — zero new UI components needed.
- **Audio mix defaults:** Voice `1.22`, BGM `b8-vivaldi-winter-drama.mp3` at `0.20`, beat-synced SFX (`sl4`, `sl1`, `tp1`, `tp2`, `tp3`, `tp4`, `ui-*`) at `0.22–0.44`.
- **Gate 1 Preview:** Run `npx tsc --noEmit` and render 3 stills (`npx remotion still ...`) covering 1 candlestick chart, 1 equity curve, and 1 character/poll shot. Inspect via `read_file` to confirm subtitles sit below bottom price lines (`160.738`, valley flag) and never overlap faces or clay letters.

### Step 5: Render, Broadcast Master & Final Contact-Sheet QA
```bash
cd remotion-studio
# Windows Server chạy MT5 live (6–7 GB RAM): bắt buộc --concurrency=1 & --threads 1, chạy tuần tự tuyệt đối không song song với TTS/MT5!
npx remotion render src/index.ts <CompositionId> out/<slug>-9x16.mp4 --codec=h264 --crf=18 --concurrency=1
# macOS/Linux:
../.venv/bin/python scripts/master-and-qa.py out/<slug>-9x16.mp4 --cols 5 --rows 3
# Windows PowerShell (tự dùng --threads 1 + BELOW_NORMAL_PRIORITY_CLASS):
..\.venv\Scripts\python.exe scripts\master-and-qa.py out\<slug>-9x16.mp4 --cols 5 --rows 3
```
*(Tuyệt đối KHÔNG chạy song song render/master với chụp MT5 `[VG_Shot]` hay TTS trên server 6–7 GB RAM đang chạy MT5 live; dọn sạch `*-raw.wav` và ảnh tạm ngay sau mỗi bước.)*
- **Gate 2 Verification:** Inspect `out/<slug>-9x16-contact-sheet.jpg` via `read_file` across every single scene, and confirm `ffprobe` + `volumedetect` report: `1080×1920`, `30fps`, `yuv420p`, `bt709`, `tv` range, `aac 48000 Hz stereo`, `max_volume <= -1.0 dB`.

### Step 6: Minimal 9:16 Clay Thumbnail, Real MT5 History Charts & Private Telegram Delivery
Run strictly sequentially AFTER mastering completes and free RAM `>= 1.5 GB`:
1. **Minimal 9:16 Claymation Thumbnail** (zero clutter — only 1 top episode pill + 2-line curiosity hook):
   ```powershell
   ..\.venv\Scripts\python.exe scripts\build-clay-thumbnail.py --bg public\images\<slug>\thumb_bg.jpg --out out\<slug>-thumbnail.png --tag 'TẬP <N> · <M>/100 LỆNH MT5' --line1 '<HOOK_1>' --line1-color '#34E58C' --line2 '<HOOK_2>' --line2-color '#FF4D62'
   ```
   Inspect the output PNG via `read_file` digit-by-digit (always use single quotes in PowerShell when passing `$` amounts!).
2. **Real Indicator-Free MT5 History Charts** (strictly 1 trade at a time with `3500ms` cooldown via `TelegramNotifier.ex5`):
   ```powershell
   node scripts/capture_mt5_history_charts.mjs <project-slug> --delay 3500
   ```
   Inspect every captured `projects/<project-slug>/output/history-chart-*.png` via `read_file`.
3. **Private 3-Part Telegram DM Delivery** (`videoPath` + `thumbPath` overrides via `src/pipeline/telegram-sender.mjs`, `chat.type === "private"` verified):
   - `[1]` Mastered `9:16` Claymation MP4 + Mẫu A Title & max 5 hashtags (`#trending`)
   - `[2]` Real MT5 History Chart photo or album (`sendMediaGroup`) + short XM Copy Trading pinned-comment caption
   - `[3]` Minimal `9:16` Claymation Thumbnail PNG

---

## 4. Canonical Assets to Preserve & New-Machine Setup

Never delete these reusable project foundations (full map in [references/style-and-prompt-bible.md](./references/style-and-prompt-bible.md)):
- `GEMINI.md` & `.agents/skills/claymation-reels/` (rules, prompt bible, runbook)
- `remotion-studio/public/images/anchors/` (4 reference clay visuals) & `remotion-studio/out/tap8-usdjpy-claymation-9x16.mp4` (golden reference episode)
- `remotion-studio/src/components/ClaymationReelPlayer.tsx` (generic zero-slop 9:16 player)
- `remotion-studio/scripts/build-clay-voice.py`, `scripts/master-and-qa.py` & `scripts/build-clay-thumbnail.py` (100% cross-platform Windows + macOS, `--threads 1` safe)
- `scripts/capture_mt5_history_charts.mjs` & `src/pipeline/telegram-sender.mjs` (1-by-1 real MT5 history chart capture + private 3-part Telegram delivery)
- `remotion-studio/public/fonts/` (`BeVietnamPro`), `public/audio/bgm/`, `public/audio/sfx/`
- `src/pipeline/vieneu-tts.py` & `.venv/` (local CPU VieNeu-TTS engine — zero GPU required)

### Fresh Machine Setup (Windows or macOS, No GPU Needed)
1. Install `Node.js >= 22`, `Python 3.12`, and `FFmpeg` in `PATH`.
2. Root dependencies & Python venv:
   ```bash
   npm install
   python -m venv .venv
   # macOS/Linux: .venv/bin/pip install -r requirements.txt
   # Windows:     .venv\Scripts\pip install -r requirements.txt
   ```
3. Remotion studio dependencies:
   ```bash
   cd remotion-studio && npm install
   ```
