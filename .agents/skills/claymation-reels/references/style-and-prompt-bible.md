# Style Bible, Prompt Templates & Vietnamese Phonetics Reference

## 1. Locked Style & Character Bible

### Global Style Prefix (Every Prompt)
> `Full-frame vertical 9:16 aspect ratio (portrait). 3D stop-motion claymation film still in rich Aardman dark cinematic style — fill the ENTIRE vertical frame edge-to-edge with rich miniature trading studio details (NO empty dark ceiling). Hand-sculpted matte polymer clay with subtle visible thumbprints and tactile matte plasticine textures, warm tungsten brass desk lamp mixed with moody dark slate-teal shadows, shallow depth of field.`

### Locked Hero Trader (Character Continuity)
> `Charismatic young Vietnamese male trader in his late 20s sculpted from matte polymer clay, neat textured dark-brown wavy sculpted hair, expressive thick clay eyebrows, wearing a dark charcoal matte clay hoodie layered under a structured dark navy overshirt jacket.`

Visual anchors saved in repo:
- Hero trader: `remotion-studio/public/images/anchors/hero-trader-anchor.jpg`
- Clay chart board: `remotion-studio/public/images/anchors/clay-chart-anchor.jpg`
- Clay equity board: `remotion-studio/public/images/anchors/clay-equity-anchor.jpg`
- Closing bot + trader: `remotion-studio/public/images/anchors/clay-bot-cta-anchor.jpg`

---

## 2. Copy-Paste Prompt Templates

### Template A — Character / Psychology Scene
```text
Full-frame vertical 9:16 aspect ratio (portrait). 3D stop-motion claymation film still in rich Aardman dark cinematic style — fill the ENTIRE vertical frame edge-to-edge with cozy dimly lit miniature trading study details (wooden bookshelves, warm brass desk lamp, framed text-free charts — NO empty dark ceiling). Hand-sculpted matte polymer clay with subtle visible thumbprints, shallow depth of field.
Subject: Charismatic young Vietnamese male trader in his late 20s sculpted from matte polymer clay, neat textured dark-brown wavy sculpted hair, expressive thick clay eyebrows, wearing a dark charcoal matte clay hoodie under a structured dark navy overshirt jacket. [ACTION, EXPRESSION & PROPS DESCRIBING THE TRADING BEAT].
CRITICAL: Strictly NO text, NO letters, NO numbers, NO watermarks anywhere.
```

### Template B — Full-Screen 3D Clay Candlestick Chart (NO CHARACTER)
```text
Full-frame vertical 9:16 aspect ratio (portrait). 3D stop-motion claymation macro diorama photograph — NO person, NO human character, NO hands in the frame. Fill 95% of the vertical frame with a HUGE, WIDE handcrafted wooden-framed matte dark-slate clay chalkboard sitting on a warm wooden trading desk (soft warm studio lamp and blurred shelves at the outer edges). Hand-sculpted matte polymer clay with visible thumbprints and tactile clay shadows.
Content sculpted physically out of 3D polymer clay directly onto the large dark-slate chalkboard:
- Top-left corner header molded cleanly in crisp off-white 3D clay letters: `<SYMBOL TF>` (e.g. `USDJPY H1`)
- Horizontal raised golden-yellow dashed clay entry line labeled in crisp yellow clay: `<ENTRY_PRICE>`
- Horizontal raised matte-crimson dashed/solid clay stop-loss line labeled in crisp red clay: `<SL_PRICE>`
- [OPTIONAL: Horizontal raised emerald dashed clay exit line `<EXIT_PRICE>` OR single pip/PnL clay tag `-20 PIP` / `+55 PIP` / `+$8.87`]
- [SCULPTED 3D CLAY CANDLESTICKS + PHYSICAL STORY METAPHOR, e.g. gold coin pin, red bear paw slamming wick, emerald candle smashing red brick wall].
CRITICAL SPELLING & ACCURACY: ONLY these exact crisp clay labels appear on the entire board: `<LIST ALL 3-4 EXACT STRINGS>`. Verify EVERY letter, dot, sign, and digit is 100% exact and sharply legible, zero garbled text anywhere.
```

### Template C — Full-Screen 3D Clay Equity Curve (NO CHARACTER, ONLY 2 NUMBERS)
```text
Full-frame vertical 9:16 aspect ratio (portrait). 3D stop-motion claymation macro diorama photograph — NO person, NO human character in the frame (just the huge sculptural clay equity chart board filling 92% of the vertical frame on a warm wooden desk with neat green clay cash stacks, a small brass bull figurine, and a warm miniature tungsten desk lamp along the bottom wooden ledge). Hand-sculpted matte polymer clay with visible thumbprints.
Content sculpted physically out of 3D polymer clay directly onto the large dark-slate chalkboard:
- Near the top, a horizontal raised golden-yellow dashed clay capital line stretching across the board, with a big crisp raised golden clay number molded cleanly right above it: `<CAPITAL>` (e.g. `$1,000`)
- Sculpted out of thick hand-rolled 3D polymer clay starting from the left `<CAPITAL>` line, a [crimson drawdown / emerald growth] clay curve moves across the board [with a tiny red valley flag if recovering], ending in a thick sculpted arrow tip stopping at the accurate vertical height relative to `<CAPITAL>`.
- Right beside the arrow tip sits a big crisp raised [bright-green / crimson] 3D clay number: `<CURRENT_EQUITY>` (e.g. `$893.32`).
CRITICAL SPELLING & ACCURACY: ONLY these exact TWO crisp clay numbers appear on the entire board: `<CAPITAL>` and `<CURRENT_EQUITY>`. Verify EVERY single digit, comma, dot, and dollar sign is 100% accurate and sharply legible, zero other text or numbers anywhere.
```

### Template D — Physical 3D Clay A/B Poll Tablets
```text
Full-frame vertical 9:16 aspect ratio (portrait). 3D stop-motion claymation film still in rich Aardman dark cinematic style — fill the ENTIRE vertical frame edge-to-edge with cozy dimly lit wooden trading study details (bookshelves, warm vintage lamp, blurred chart monitors — NO empty void). Hand-sculpted matte polymer clay with visible thumbprints.
Subject: Charismatic young Vietnamese male trader in his late 20s sculpted from matte polymer clay, neat dark-brown wavy sculpted hair, engaging curious half-smile with one raised eyebrow looking straight at the camera, wearing a dark charcoal clay hoodie under a structured dark navy overshirt jacket. Framed chest-up holding up TWO chunky handcrafted 3D polymer clay plaques prominently toward the camera: in his right hand (viewer's left) a vibrant matte emerald-green rounded clay tablet embossed with a bold raised 3D white clay letter "A"; in his left hand (viewer's right) a rich matte crimson-red rounded clay tablet embossed with a bold raised 3D white clay letter "B".
CRITICAL: Strictly ONLY the single bold embossed clay letter "A" on the green tablet and "B" on the red tablet — NO other words or numbers anywhere.
```

---

## 3. Episode Script JSON Schema (`build-clay-voice.py`)

```json
{
  "slug": "tap09-clay",
  "bgmFile": "audio/bgm/b8-vivaldi-winter-drama.mp3",
  "bgmVolume": 0.2,
  "complianceFooter": "Hành Trình 100 Lệnh MT5 · Dữ liệu thật — Không phải lời khuyên đầu tư",
  "specialSyllables": { "eurusd": 2, "1,5r": 5, "0,03": 4 },
  "shots": [
    {
      "id": "e01_hook",
      "image": "images/tap09-clay/e01_hook.jpg",
      "camera": "impact-shake",
      "isChart": false,
      "pauseAfter": 0.14,
      "sfx": [{ "offset": 0, "src": "audio/sfx/sl4-mt5-stoploss-alert.mp3", "volume": 0.36, "durationInFrames": 44 }],
      "lines": [
        {
          "display": "Lệnh số 33 đạt dương 1,5R trên EURUSD.",
          "spoken": "Lệnh số ba mươi ba đạt dương một phẩy năm e rờ trên Ơ Đô."
        }
      ]
    }
  ]
}
```

Available camera presets: `punch-in`, `zoom-out`, `slow-zoom-in`, `dolly-left`, `dolly-right`, `impact-shake`.

---

## 4. Mandatory Vietnamese TTS Phonetic Dictionary (`VieNeu-TTS Hải Đăng`)

| Display (Subtitle) | Spoken (TTS) | Common Bug Prevented |
|---|---|---|
| `+1,13R` / `-1,0R` | `dương một phẩy mười ba e rờ` / `âm một e rờ` | Prevents reading `R` as `"giờ"` |
| `1:3` / `1:2` | `một ăn ba` / `một ăn hai` | Prevents reading as `"một giờ ba phút"` |
| `USDJPY` | `Đô Yên` | Natural Vietnamese FX reading |
| `XAUUSD` | `Vàng` | Natural Vietnamese reading |
| `EURUSD` / `GBPUSD` | `Ơ Đô` / `Bảng Đô` | Natural Vietnamese FX reading |
| `BTCUSD` / `Bitcoin` | `Bít coi` | Clear pronunciation |
| `MT5` | `Mờ Tê Năm` | Clear acronym |
| `Copy Trade XM` | `Cóp pi Trây Ích Em` | Clear English loanword |
| `trader` / `trade` | `trây đơ` / `trây` | Clear pronunciation |
| `0,03 lot` | `không phẩy không ba lót` | Clear decimal + unit |
| `20 pip` | `hai mươi píp` | Clear unit |
| `Stop-Loss` / `SL` | `cắt lỗ` (or `ét eo`) | Natural spoken rhythm |
| `$893,32` / `8,87$` | `tám trăm chín mươi ba phẩy ba mươi hai đô` | Natural currency reading |
| `40,6%` | `bốn mươi phẩy sáu phần trăm` | Exact percentage |

---

## 5. Canonical Repository Archive Map

### Keep Permanently (Version-Controlled Core)
- `GEMINI.md` — Always-on workspace rule
- `.agents/skills/claymation-reels/SKILL.md` + `references/style-and-prompt-bible.md`
- `remotion-studio/src/components/ClaymationReelPlayer.tsx` — Reusable zero-slop player
- `remotion-studio/scripts/build-clay-voice.py` — Reusable TTS + tempo + Vietnamese caption builder
- `remotion-studio/scripts/master-and-qa.py` — Cross-platform (Windows + macOS) BT.709 + `-14 LUFS` + contact-sheet QA script
- `remotion-studio/out/tap8-usdjpy-claymation-9x16.mp4` + `tap8-usdjpy-claymation-contact-sheet.jpg` — Golden reference episode
- `remotion-studio/public/images/anchors/` — 4 canonical clay anchor images
- `remotion-studio/public/fonts/`, `public/audio/bgm/`, `public/audio/sfx/` — Local fonts, CC0 BGM, SFX
- `src/pipeline/vieneu-tts.py` & `.venv/` — Local VieNeu-TTS runtime
- Per-episode archive: `src/data/episodes/<slug>.script.json`, `src/data/timeline-<slug>.json`, `public/images/<slug>/`, `out/<slug>-9x16.mp4`

### Safe to Clean Anytime
- `remotion-studio/public/audio/voice/*-raw.wav` (pre-tempo intermediate WAVs)
- Conversation artifact `scratch/` preview PNGs and superseded image versions (`v1`/`v2`)
