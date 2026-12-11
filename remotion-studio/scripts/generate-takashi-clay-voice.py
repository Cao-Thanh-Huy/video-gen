#!/usr/bin/env python3
"""
Tạo voiceover tiếng Việt (VieNeu-TTS Hải Đăng — 100% Local & Free) + word-level timestamps
cho video 9:16 3D Claymation: Bí Quyết Quản Trị Vốn Của Takashi Kotegawa.
"""
import importlib.util
import json
import math
import os
import re
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

ROOT_DIR = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "vieneu_adapter", ROOT_DIR / "src" / "pipeline" / "vieneu-tts.py"
)
vieneu_adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vieneu_adapter)

from vieneu import Vieneu

TARGET_SR = 48000
FPS = 30
WIDTH = 1080
HEIGHT = 1920

# 16 cảnh nhanh nhịp Reels/Shorts — mỗi cảnh 3-5 giây, có cả display text (cho phụ đề)
# và spoken override (cho TTS đọc chuẩn, không lỗi "1 giờ 3 phút" như bản gốc).
SHOTS = [
    {
        "id": "s01_takashi_cash",
        "image": "images/takashi-clay/s01_takashi_cash.png",
        "camera": "punch-in",
        "badge": {"eyebrow": "HUYỀN THOẠI TRADING", "main": "10.000$ → 1 TỶ $", "tone": "gold"},
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Một trader tên là Takashi Kotegawa đã biến 10.000 đô thành hơn 1 tỷ đô.",
                "spoken": "Một trây đơ tên là Ta ka si Cô tê ga oa, đã biến mười nghìn đô thành hơn một tỷ đô.",
            }
        ],
    },
    {
        "id": "s02_takashi_noodles",
        "image": "images/takashi-clay/s02_takashi_noodles.png",
        "camera": "dolly-right",
        "badge": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Bí quyết của ông không phải là may mắn, mà là quản lý rủi ro.",
                "spoken": "Bí quyết của ông không phải là may mắn, mà là quản lý rủi ro.",
            }
        ],
    },
    {
        "id": "s03_risk_cockpit",
        "image": "images/takashi-clay/s03_risk_cockpit.png",
        "camera": "zoom-out",
        "badge": {"eyebrow": "NGUYÊN TẮC SỐNG CÒN", "main": "QUẢN LÝ RỦI RO", "tone": "cyan"},
        "pauseAfter": 0.16,
        "lines": [
            {
                "display": "Vậy quản lý rủi ro đúng cách thực sự là như thế nào?",
                "spoken": "Vậy quản lý rủi ro đúng cách thực sự là như thế nào?",
            }
        ],
    },
    {
        "id": "s04_cash_topdown",
        "image": "images/takashi-clay/s04_cash_topdown.png",
        "camera": "slow-zoom-in",
        "badge": {"eyebrow": "GIẢ SỬ TỔNG VỐN", "main": "10.000$", "tone": "gold"},
        "pauseAfter": 0.12,
        "lines": [
            {
                "display": "Giả sử ông bắt đầu với tổng số vốn là 10.000 đô.",
                "spoken": "Giả sử ông bắt đầu với tổng số vốn là mười nghìn đô.",
            }
        ],
    },
    {
        "id": "s05_two_briefcases",
        "image": "images/takashi-clay/s05_two_briefcases.png",
        "camera": "dolly-left",
        "badge": {"eyebrow": "QUY TẮC SỐ 1", "main": "CHỈ DÙNG 50% VỐN", "sub": "5.000$ Trade · 5.000$ Dự phòng", "tone": "cyan"},
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Quy tắc thứ nhất: chỉ dùng 50% số vốn để giao dịch.",
                "spoken": "Quy tắc thứ nhất: chỉ dùng năm mươi phần trăm số vốn để giao dịch.",
            },
            {
                "display": "Tức là 5.000 đô để trade, còn 5.000 đô giữ làm vốn dự phòng.",
                "spoken": "Tức là năm nghìn đô để trây, còn năm nghìn đô giữ làm vốn dự phòng.",
            },
        ],
    },
    {
        "id": "s06_cash_pie_2pct",
        "image": "images/takashi-clay/s06_cash_pie_2pct.png",
        "camera": "punch-in",
        "badge": {"eyebrow": "QUY TẮC SỐ 2", "main": "LỖ TỐI ĐA 2% / NGÀY", "sub": "2% × 5.000$ = 100$", "tone": "amber"},
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Quy tắc thứ hai: mức lỗ tối đa mỗi ngày không vượt quá 2% vốn giao dịch.",
                "spoken": "Quy tắc thứ hai: mức lỗ tối đa mỗi ngày không vượt quá hai phần trăm vốn giao dịch.",
            },
            {
                "display": "2% của 5.000 đô là 100 đô. Vậy mỗi ngày ông chỉ được phép lỗ tối đa 100 đô.",
                "spoken": "Hai phần trăm của năm nghìn đô là một trăm đô. Vậy mỗi ngày ông chỉ được phép lỗ tối đa một trăm đô.",
            },
        ],
    },
    {
        "id": "s07_red_stoploss_button",
        "image": "images/takashi-clay/s07_red_stoploss_button.png",
        "camera": "impact-shake",
        "badge": {"eyebrow": "KHÓA RỦI RO", "main": "STOP-LOSS 10 ĐIỂM", "tone": "red"},
        "pauseAfter": 0.13,
        "lines": [
            {
                "display": "Giờ giả sử ông đặt Stop-Loss cách điểm vào lệnh 10 điểm.",
                "spoken": "Giờ giả sử ông đặt cắt lỗ cách điểm vào lệnh mười điểm.",
            }
        ],
    },
    {
        "id": "s08_coin_stacks_sizing",
        "image": "images/takashi-clay/s08_coin_stacks_sizing.png",
        "camera": "slow-zoom-in",
        "badge": {"eyebrow": "CÔNG THỨC KHỐI LƯỢNG", "main": "100$ ÷ 10 = 10 ĐƠN VỊ", "tone": "cyan"},
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Để tính khối lượng chuẩn, lấy mức lỗ tối đa chia khoảng cách cắt lỗ.",
                "spoken": "Để tính khối lượng chuẩn, lấy mức lỗ tối đa chia khoảng cách cắt lỗ.",
            },
            {
                "display": "100 chia 10 bằng 10 đơn vị giao dịch.",
                "spoken": "Một trăm chia mười bằng mười đơn vị giao dịch.",
            },
        ],
    },
    {
        "id": "s09_multi_monitor_setup",
        "image": "images/takashi-clay/s09_multi_monitor_setup.png",
        "camera": "dolly-right",
        "badge": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Nhờ vậy, dù thị trường đi ngược chiều, thiệt hại vẫn luôn nằm trong tầm kiểm soát.",
                "spoken": "Nhờ vậy, dù thị trường đi ngược chiều, thiệt hại vẫn luôn nằm trong tầm kiểm soát.",
            }
        ],
    },
    {
        "id": "s10_candle_pizza_rr",
        "image": "images/takashi-clay/s10_candle_pizza_rr.png",
        "camera": "punch-in",
        "badge": {"eyebrow": "QUY TẮC SỐ 3", "main": "TỶ LỆ R:R 1 : 3", "sub": "Cắt lỗ 10 điểm · Chốt lời 30 điểm", "tone": "green"},
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Quy tắc thứ ba: luôn giữ tỷ lệ lợi nhuận trên rủi ro là 1:3.",
                "spoken": "Quy tắc thứ ba: luôn giữ tỷ lệ lợi nhuận trên rủi ro là một ăn ba.",
            },
            {
                "display": "Chấp nhận lỗ 10 điểm, thì mục tiêu chốt lời phải là 30 điểm.",
                "spoken": "Chấp nhận lỗ mười điểm, thì mục tiêu chốt lời phải là ba mươi điểm.",
            },
        ],
    },
    {
        "id": "s11_calendar_30days",
        "image": "images/takashi-clay/s11_calendar_30days.png",
        "camera": "zoom-out",
        "badge": {"eyebrow": "BÀI TOÁN 30 NGÀY", "main": "15 THUA · 15 THẮNG", "sub": "Tỷ lệ thắng chỉ 50%", "tone": "cyan"},
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Giờ thử tính nhé: trong 30 ngày giao dịch, ông thắng đúng một nửa và thua một nửa.",
                "spoken": "Giờ thử tính nhé: trong ba mươi ngày giao dịch, ông thắng đúng một nửa và thua một nửa.",
            }
        ],
    },
    {
        "id": "s12_loss_stress",
        "image": "images/takashi-clay/s12_loss_stress.png",
        "camera": "impact-shake",
        "badge": {"eyebrow": "15 NGÀY THUA", "main": "-1.500$", "sub": "15 × (-100$)", "tone": "red"},
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "15 ngày thua, mỗi ngày lỗ 100 đô, tổng cộng mất 1.500 đô.",
                "spoken": "Mười lăm ngày thua, mỗi ngày lỗ một trăm đô, tổng cộng mất một nghìn năm trăm đô.",
            }
        ],
    },
    {
        "id": "s13_win_green_bars",
        "image": "images/takashi-clay/s13_win_green_bars.png",
        "camera": "dolly-left",
        "badge": {"eyebrow": "15 NGÀY THẮNG (1:3)", "main": "+4.500$", "sub": "15 × (+300$)", "tone": "green"},
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Nhưng 15 ngày thắng theo tỷ lệ 1:3, mỗi ngày lời 300 đô, kiếm về tới 4.500 đô.",
                "spoken": "Nhưng mười lăm ngày thắng theo tỷ lệ một ăn ba, mỗi ngày lời ba trăm đô, kiếm về tới bốn nghìn năm trăm đô.",
            }
        ],
    },
    {
        "id": "s14_profit_arrow_growth",
        "image": "images/takashi-clay/s14_profit_arrow_growth.png",
        "camera": "punch-in",
        "badge": {"eyebrow": "LỢI NHUẬN RÒNG", "main": "+3.000$ (+30%)", "sub": "4.500$ − 1.500$ = 3.000$", "tone": "gold"},
        "pauseAfter": 0.16,
        "lines": [
            {
                "display": "Trừ khoản lỗ đi, ông vẫn lãi ròng 3.000 đô — tăng tới 30% tổng vốn ban đầu!",
                "spoken": "Trừ khoản lỗ đi, ông vẫn lãi ròng ba nghìn đô, tăng tới ba mươi phần trăm tổng vốn ban đầu!",
            }
        ],
    },
    {
        "id": "s15_candle_throne",
        "image": "images/takashi-clay/s15_candle_throne.png",
        "camera": "zoom-out",
        "badge": None,
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Đó là lý do quản lý rủi ro luôn quan trọng hơn việc đoán đỉnh đoán đáy.",
                "spoken": "Đó là lý do quản lý rủi ro luôn quan trọng hơn việc đoán đỉnh đoán đáy.",
            }
        ],
    },
    {
        "id": "s16_capital_fortress",
        "image": "images/takashi-clay/s16_capital_fortress.png",
        "camera": "slow-zoom-in",
        "badge": {"eyebrow": "NGUYÊN TẮC VÀNG", "main": "BẢO VỆ VỐN TRƯỚC", "sub": "Lợi nhuận sẽ tự theo sau", "tone": "gold"},
        "pauseAfter": 0.85,
        "lines": [
            {
                "display": "Lợi nhuận có thể lúc lên lúc xuống, nhưng vốn là thứ giúp bạn sống sót.",
                "spoken": "Lợi nhuận có thể lúc lên lúc xuống, nhưng vốn là thứ giúp bạn sống sót.",
            },
            {
                "display": "Hãy bảo vệ vốn trước — lợi nhuận sẽ tự khắc theo sau!",
                "spoken": "Hãy bảo vệ vốn trước, lợi nhuận sẽ tự khắc theo sau!",
            },
        ],
    },
]

SPECIAL_SYLLABLES = {
    "takashi": 3,
    "kotegawa": 4,
    "trader": 2,
    "trade": 1,
    "stop-loss": 2,
    "1:3": 3,
    "r:r": 4,
    "10.000": 3,
    "5.000": 2,
    "4.500": 4,
    "3.000": 2,
    "1.500": 4,
    "100": 2,
    "50%": 4,
    "30%": 4,
    "2%": 3,
    "30": 2,
    "15": 2,
    "10": 1,
}


def tokenize_display_for_alignment(display_text: str):
    tokens = []
    for raw in display_text.strip().split():
        core = raw.strip()
        if not core:
            continue
        bare = re.sub(r"^[(\[\"“']+|[.,;:?!…)\]\”'\-]+$", "", core).lower()
        has_clause = bool(re.search(r"[,;:–—-]$", core))
        has_end = bool(re.search(r"[.?!…]$", core))
        if bare in SPECIAL_SYLLABLES:
            syl = SPECIAL_SYLLABLES[bare]
        else:
            spoken_core = vieneu_adapter.normalize_vi_spoken(core)
            syl = max(1, len(vieneu_adapter.VOWELS_RE.findall(spoken_core)))
        tokens.append({
            "display": core,
            "core": core,
            "starred": False,
            "syllables": syl,
            "clause_end": has_clause,
            "end_punct": has_end,
        })
    return tokens


def chunk_words_into_captions(words, max_words=5, max_chars=26):
    """Nhóm các từ thành từng cụm phụ đề Reels gọn đẹp 3-5 từ, không cắt ngang dấu phẩy/chấm."""
    chunks = []
    cur = []
    cur_len = 0

    def flush():
        nonlocal cur, cur_len
        if not cur:
            return
        chunks.append({
            "text": " ".join(w["word"] for w in cur),
            "startSec": cur[0]["start"],
            "endSec": cur[-1]["end"],
            "startFrame": int(round(cur[0]["start"] * FPS)),
            "endFrame": int(round(cur[-1]["end"] * FPS)),
            "words": cur,
        })
        cur = []
        cur_len = 0

    for w in words:
        word_str = w["word"]
        add_len = len(word_str) + (1 if cur else 0)
        if cur and (len(cur) >= max_words or cur_len + add_len > max_chars):
            flush()
        cur.append(w)
        cur_len += add_len
        if re.search(r"[,.;:?!—]$", word_str) and len(cur) >= 2:
            flush()

    flush()
    # Tránh chunk cuối chỉ có 1 từ ngắn lẻ loi
    if len(chunks) >= 2 and len(chunks[-1]["words"]) == 1 and len(chunks[-2]["words"]) <= 5:
        merged_words = chunks[-2]["words"] + chunks[-1]["words"]
        chunks[-2] = {
            "text": " ".join(w["word"] for w in merged_words),
            "startSec": merged_words[0]["start"],
            "endSec": merged_words[-1]["end"],
            "startFrame": int(round(merged_words[0]["start"] * FPS)),
            "endFrame": int(round(merged_words[-1]["end"] * FPS)),
            "words": merged_words,
        }
        chunks.pop()
    return chunks


def main():
    studio_dir = Path(__file__).resolve().parents[1]
    out_wav = studio_dir / "public" / "audio" / "voice" / "takashi-clay-voice.wav"
    out_json = studio_dir / "src" / "data" / "timeline-takashi-clay.json"
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    tts = Vieneu(threads=4)
    chosen_id, voice_profile = vieneu_adapter.resolve_voice(tts, "Hải Đăng")
    print(f"[TTS] Using voice: {chosen_id}", flush=True)

    wav_chunks = []
    lead_in = 0.16
    wav_chunks.append(np.zeros(int(lead_in * TARGET_SR), dtype=np.float32))
    cursor = lead_in

    timeline_shots = []
    all_captions = []

    with tempfile.TemporaryDirectory(prefix="takashi-clay-voice-") as tmp_dir:
        for s_idx, shot in enumerate(SHOTS):
            shot_start = 0.0 if s_idx == 0 else cursor
            shot_words = []

            for l_idx, line_obj in enumerate(shot["lines"]):
                display_text = line_obj["display"]
                spoken_text = line_obj["spoken"]

                infer_kwargs = {"text": spoken_text}
                if voice_profile is not None:
                    infer_kwargs["voice"] = voice_profile

                audio_data = tts.infer(**infer_kwargs)
                tmp_wav = os.path.join(tmp_dir, f"s{s_idx:02d}_l{l_idx:02d}.wav")
                tts.save(audio_data, tmp_wav)

                wav, sr = sf.read(tmp_wav, dtype="float32")
                if wav.ndim > 1:
                    wav = np.mean(wav, axis=1)
                if sr != TARGET_SR:
                    wav = soxr.resample(wav, sr, TARGET_SR).astype(np.float32)

                wav = vieneu_adapter.trim_silence(wav, TARGET_SR)
                rms = float(np.sqrt(np.mean(wav ** 2) + 1e-12))
                target_rms = 0.18
                if rms > 1e-5:
                    gain = min(2.4, max(0.5, target_rms / rms))
                    wav = np.clip(wav * gain, -0.95, 0.95)

                line_start = cursor
                line_dur = len(wav) / float(TARGET_SR)
                tokens = tokenize_display_for_alignment(display_text)
                aligned = vieneu_adapter.align_sentence_words(tokens, wav, TARGET_SR, line_start)
                line_captions = chunk_words_into_captions(aligned)
                all_captions.extend(line_captions)
                shot_words.extend(aligned)

                wav_chunks.append(wav)
                cursor += line_dur

                if l_idx < len(shot["lines"]) - 1:
                    breath = 0.14
                    wav_chunks.append(np.zeros(int(breath * TARGET_SR), dtype=np.float32))
                    cursor += breath

            pause_after = float(shot.get("pauseAfter", 0.14))
            wav_chunks.append(np.zeros(int(pause_after * TARGET_SR), dtype=np.float32))
            cursor += pause_after

            shot_end = cursor
            timeline_shots.append({
                "id": shot["id"],
                "image": shot["image"],
                "camera": shot["camera"],
                "badge": shot["badge"],
                "startSec": round(shot_start, 3),
                "endSec": round(shot_end, 3),
                "durationSec": round(shot_end - shot_start, 3),
                "startFrame": int(round(shot_start * FPS)),
                "endFrame": int(round(shot_end * FPS)),
            })
            print(f"  [{s_idx+1:02d}/{len(SHOTS)}] {shot['id']} -> {shot_end - shot_start:.2f}s", flush=True)

    total_frames = int(math.ceil(cursor * FPS))
    for i, item in enumerate(timeline_shots):
        item["startFrame"] = 0 if i == 0 else timeline_shots[i - 1]["endFrame"]
        if i == len(timeline_shots) - 1:
            item["endFrame"] = total_frames
        item["durationInFrames"] = max(20, item["endFrame"] - item["startFrame"])

    # Đảm bảo caption liên tục mượt không chồng lấn frame
    for i in range(len(all_captions)):
        c = all_captions[i]
        if i + 1 < len(all_captions):
            nxt = all_captions[i + 1]
            if c["endFrame"] > nxt["startFrame"]:
                c["endFrame"] = nxt["startFrame"]
        c["endFrame"] = max(c["startFrame"] + 4, c["endFrame"])

    full_wav = np.concatenate(wav_chunks)
    peak = float(np.max(np.abs(full_wav)))
    if peak > 0.95:
        full_wav = full_wav * (0.93 / peak)
    sf.write(str(out_wav), full_wav, TARGET_SR, subtype="PCM_16")

    payload = {
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "voice": chosen_id or "Hải Đăng",
        "totalSec": round(cursor, 3),
        "totalFrames": total_frames,
        "shots": timeline_shots,
        "captions": all_captions,
    }
    out_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": "ok",
        "totalSec": payload["totalSec"],
        "totalFrames": total_frames,
        "shots": len(timeline_shots),
        "captions": len(all_captions),
    }, ensure_ascii=False))

    if hasattr(tts, "close"):
        try:
            tts.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
