#!/usr/bin/env python3
"""
Tạo voiceover tiếng Việt (VieNeu-TTS Hải Đăng — 100% Free & Local) + word-level timestamps
cho bản refactor 9:16 3D Claymation của Tập 8 · Hành Trình 100 Lệnh MT5 (Lệnh #32 USDJPY).
Giữ nguyên 100% số liệu thật MT5 và sửa triệt để lỗi đọc "+1,13R" -> "dương một phẩy mười ba e rờ".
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

SHOTS = [
    {
        "id": "e01_heavy_sl_55",
        "image": "images/tap8-clay/e01_heavy_sl_55.jpg",
        "camera": "impact-shake",
        "badge": {
            "eyebrow": "TẬP 8 · HÀNH TRÌNH 100 LỆNH MT5",
            "main": "VỪA CẮT LỖ -55,07$",
            "sub": "Tài khoản lùi về $884",
            "tone": "red",
        },
        "hud": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Vừa dính cú cắt lỗ nặng 55 đô ở tập trước.",
                "spoken": "Vừa dính cú cắt lỗ nặng năm mươi lăm đô ở tập trước.",
            }
        ],
    },
    {
        "id": "e02_six_red_streak",
        "image": "images/tap8-clay/e02_six_red_streak.jpg",
        "camera": "punch-in",
        "badge": {
            "eyebrow": "ÁP LỰC TÂM LÝ · LỆNH #32",
            "main": "6 LỆNH ĐỎ USDJPY LIÊN TIẾP",
            "sub": "Có dám vào lệnh thứ 7?",
            "tone": "amber",
        },
        "hud": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Sáng hôm sau, tín hiệu mới lại rơi đúng cặp USDJPY mình vừa thua 6 lệnh liên tiếp!",
                "spoken": "Sáng hôm sau, tín hiệu mới lại rơi đúng cặp Đô Yên mà mình vừa thua sáu lệnh liên tiếp!",
            }
        ],
    },
    {
        "id": "e03_95_percent_crash",
        "image": "images/tap8-clay/e03_95_percent_crash.jpg",
        "camera": "zoom-out",
        "badge": {
            "eyebrow": "KHOẢNH KHẮC NHẠY CẢM NHẤT",
            "main": "95% TRADER TỰ PHÁ TÀI KHOẢN",
            "tone": "red",
        },
        "hud": None,
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Ở khoảnh khắc áp lực nhất đó, điều gì khiến 95% trader tự tay phá hủy tài khoản?",
                "spoken": "Ở khoảnh khắc áp lực nhất đó, điều gì khiến chín mươi lăm phần trăm trây đơ tự tay phá hủy tài khoản?",
            }
        ],
    },
    {
        "id": "e04_two_traps_brain",
        "image": "images/tap8-clay/e04_two_traps_brain.jpg",
        "camera": "slow-zoom-in",
        "badge": {
            "eyebrow": "SAU CÚ CẮT LỖ NẶNG",
            "main": "2 CÁI BẪY TÂM LÝ CHỜ SẴN",
            "tone": "amber",
        },
        "hud": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Sau một lệnh thua nặng, bộ não luôn đẩy bạn vào hai cái bẫy tâm lý quen thuộc.",
                "spoken": "Sau một lệnh thua nặng, bộ não luôn đẩy bạn vào hai cái bẫy tâm lý quen thuộc.",
            }
        ],
    },
    {
        "id": "e05_trap1_fear_skip",
        "image": "images/tap8-clay/e05_trap1_fear_skip.jpg",
        "camera": "dolly-right",
        "badge": {
            "eyebrow": "BẪY SỐ 1 · NÉ LỆNH",
            "main": "SỢ HÃI BỎ LỠ NHỊP ĐẢO CHIỀU",
            "sub": "Thấy 6 lệnh đỏ → vội bỏ qua lệnh thắng",
            "tone": "red",
        },
        "hud": None,
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Thứ nhất là sợ hãi né lệnh: thấy cặp tiền vừa thua 6 lệnh nên vội bỏ qua.",
                "spoken": "Thứ nhất là sợ hãi né lệnh: thấy cặp tiền vừa thua sáu lệnh nên vội bỏ qua.",
            },
            {
                "display": "Rồi vô tình đánh mất đúng lệnh thắng giúp đảo chiều chuỗi thua.",
                "spoken": "Rồi vô tình đánh mất đúng lệnh thắng giúp đảo chiều chuỗi thua.",
            },
        ],
    },
    {
        "id": "e06_trap2_revenge_allin",
        "image": "images/tap8-clay/e06_trap2_revenge_allin.jpg",
        "camera": "impact-shake",
        "badge": {
            "eyebrow": "BẪY SỐ 2 · GỠ GẠC",
            "main": "TĂNG LOT GẤP 3–5 LẦN",
            "sub": "Sai thêm 1 nhịp là vỡ trận!",
            "tone": "red",
        },
        "hud": None,
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Thứ hai nguy hiểm hơn là tâm lý gỡ gạc: muốn tăng gấp ba, gấp năm khối lượng để ăn lại ngay 55 đô.",
                "spoken": "Thứ hai nguy hiểm hơn là tâm lý gỡ gạc: muốn tăng gấp ba, gấp năm khối lượng để ăn lại ngay năm mươi lăm đô.",
            },
            {
                "display": "Nhưng chỉ cần sai thêm một nhịp là tài khoản lao dốc không phanh!",
                "spoken": "Nhưng chỉ cần sai thêm một nhịp là tài khoản lao dốc không phanh!",
            },
        ],
    },
    {
        "id": "e07_stoic_discipline_small_lot",
        "image": "images/tap8-clay/e07_stoic_discipline_small_lot.jpg",
        "camera": "zoom-out",
        "badge": {
            "eyebrow": "LỐI THOÁT DUY NHẤT",
            "main": "GIỮ CHUẨN 0,03 LOT (< 1%)",
            "sub": "1 lệnh = ngẫu nhiên · 100 lệnh = kỷ luật",
            "tone": "green",
        },
        "hud": None,
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Cách duy nhất đi hết 100 lệnh là tách cảm xúc khỏi lệnh cũ, giữ nguyên khối lượng nhỏ đúng kế hoạch.",
                "spoken": "Cách duy nhất đi hết một trăm lệnh là tách cảm xúc khỏi lệnh cũ, giữ nguyên khối lượng nhỏ đúng kế hoạch.",
            }
        ],
    },
    {
        "id": "e08_entry_32_buy",
        "image": "images/tap8-clay/e08_entry_32_buy.jpg",
        "camera": "dolly-left",
        "badge": {
            "eyebrow": "LỆNH #32 · USDJPY H1",
            "main": "BUY 161.160 · 0,03 LOT",
            "sub": "SL 160.738 · Rủi ro chưa tới 1% vốn",
            "tone": "cyan",
        },
        "hud": "trade_entry",
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Đó là cách mình vào lệnh số 32: mua USDJPY quanh vùng 161,16 với đúng 0,03 lot, rủi ro dưới 1% vốn.",
                "spoken": "Đó là cách mình vào lệnh số ba mươi hai: mua Đô Yên quanh vùng một trăm sáu mươi mốt phẩy mười sáu với đúng không phẩy không ba lót, rủi ro dưới một phần trăm vốn.",
            }
        ],
    },
    {
        "id": "e09_shakeout_minus20",
        "image": "images/tap8-clay/e09_shakeout_minus20.jpg",
        "camera": "impact-shake",
        "badge": {
            "eyebrow": "THỬ THÁCH TIẾNG THỨ 6",
            "main": "RŨ NGƯỢC -20 PIP!",
            "sub": "Cám dỗ bấm cắt lỗ bằng tay",
            "tone": "red",
        },
        "hud": "trade_sweep",
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Thị trường thử thách ngay tiếng thứ 6, bất ngờ rũ ngược hơn 20 pip, cực dễ khiến ai yếu tâm lý bấm cắt tay.",
                "spoken": "Thị trường thử thách ngay tiếng thứ sáu, bất ngờ rũ ngược hơn hai mươi píp, cực dễ khiến ai yếu tâm lý bấm cắt tay.",
            }
        ],
    },
    {
        "id": "e10_spike_pullback_diamond_hands",
        "image": "images/tap8-clay/e10_spike_pullback_diamond_hands.jpg",
        "camera": "dolly-right",
        "badge": {
            "eyebrow": "KIÊN ĐỊNH NGUYÊN TẮC",
            "main": "BẬT +55 PIP → XẢ NỬA LÃI",
            "sub": "Ngồi yên · Không chốt non",
            "tone": "amber",
        },
        "hud": "trade_pullback",
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Đến khi giá bật mạnh hơn 55 pip rồi xả ngược mất nửa phần lãi, mình vẫn ngồi yên giữ nguyên tắc không chốt non.",
                "spoken": "Đến khi giá bật mạnh hơn năm mươi lăm píp rồi xả ngược mất nửa phần lãi, mình vẫn ngồi yên giữ nguyên tắc không chốt non.",
            }
        ],
    },
    {
        "id": "e11_break_streak_tp",
        "image": "images/tap8-clay/e11_break_streak_tp.jpg",
        "camera": "punch-in",
        "badge": {
            "eyebrow": "SAU GẦN 12 TIẾNG · EXIT 161.638",
            "main": "CHỐT LỜI +8,87$ (+1,13R)",
            "sub": "Phá đứt chuỗi 6 lệnh đỏ USDJPY!",
            "tone": "green",
        },
        "hud": "trade_exit",
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Kết quả sau gần 12 tiếng: chốt lời gọn 8,87 đô, đạt dương 1,13R và chính thức cắt đứt chuỗi 6 lệnh thua trên USDJPY!",
                "spoken": "Kết quả sau gần mười hai tiếng: chốt lời gọn tám phẩy tám mươi bảy đô, đạt dương một phẩy mười ba e rờ và chính thức cắt đứt chuỗi sáu lệnh thua trên Đô Yên!",
            }
        ],
    },
    {
        "id": "e12_equity_recovery_32",
        "image": "images/tap8-clay/e12_equity_recovery_32.jpg",
        "camera": "slow-zoom-in",
        "badge": {
            "eyebrow": "CẬP NHẬT TẬP 8 · 32 / 100 LỆNH",
            "main": "$893,32 · THẮNG 40,6%",
            "sub": "Bật lên từ đáy $835 (vốn gốc $1.000)",
            "tone": "gold",
        },
        "hud": "equity_curve",
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "Khép lại tập 8 ở mốc 32 trên 100 lệnh: tài khoản hồi lên 893,32 đô và tỷ lệ thắng vượt lại mốc 40,6%.",
                "spoken": "Khép lại tập tám ở mốc ba mươi hai trên một trăm lệnh: tài khoản hồi lên tám trăm chín mươi ba phẩy ba mươi hai đô và tỷ lệ thắng vượt lại mốc bốn mươi phẩy sáu phần trăm.",
            }
        ],
    },
    {
        "id": "e13_emotion_vs_system",
        "image": "images/tap8-clay/e13_emotion_vs_system.jpg",
        "camera": "zoom-out",
        "badge": {
            "eyebrow": "BÀI HỌC QUAN TRỌNG NHẤT",
            "main": "CẢM XÚC KHÔNG ĐIỀU KHIỂN LOT",
            "tone": "cyan",
        },
        "hud": None,
        "pauseAfter": 0.15,
        "lines": [
            {
                "display": "8,87 đô không lớn bằng cú cắt lỗ 55 đô trước đó, nhưng nó chứng minh một điều lớn hơn nhiều:",
                "spoken": "Tám phẩy tám mươi bảy đô không lớn bằng cú cắt lỗ năm mươi lăm đô trước đó, nhưng nó chứng minh một điều lớn hơn nhiều:",
            },
            {
                "display": "Mình không để cảm xúc điều khiển khối lượng lệnh!",
                "spoken": "Mình không để cảm xúc điều khiển khối lượng lệnh!",
            },
        ],
    },
    {
        "id": "e14_choice_a_or_b",
        "image": "images/tap8-clay/e14_choice_a_or_b.jpg",
        "camera": "punch-in",
        "badge": {
            "eyebrow": "CÂU HỎI CHO BẠN",
            "main": "BẠN CHỌN A HAY B?",
            "sub": "Sau SL -55$ & 6 lệnh đỏ cùng một cặp tiền",
            "tone": "gold",
        },
        "hud": "poll_ab",
        "pauseAfter": 0.14,
        "lines": [
            {
                "display": "Nếu là bạn, gặp lại đúng cặp vừa thua 6 lệnh liên tiếp, bạn chọn A: giữ lot nhỏ vào đúng kế hoạch, hay B: bỏ qua chờ nguôi cảm xúc?",
                "spoken": "Nếu là bạn, gặp lại đúng cặp vừa thua sáu lệnh liên tiếp, bạn chọn A: giữ lót nhỏ vào đúng kế hoạch, hay B: bỏ qua chờ nguôi cảm xúc?",
            }
        ],
    },
    {
        "id": "e15_cta_follow_copytrade",
        "image": "images/tap8-clay/e15_cta_follow_copytrade.jpg",
        "camera": "slow-zoom-in",
        "badge": {
            "eyebrow": "HÀNH TRÌNH 100 LỆNH MT5",
            "main": "BÌNH LUẬN A HOẶC B NGAY!",
            "sub": "Follow kênh · Copy Trade XM ở phần mô tả",
            "tone": "gold",
        },
        "hud": "poll_cta",
        "pauseAfter": 0.72,
        "lines": [
            {
                "display": "Bình luận A hoặc B bên dưới, theo dõi kênh và qua Copy Trade XM ở phần mô tả nhé!",
                "spoken": "Bình luận A hoặc B bên dưới, theo dõi kênh và qua Cóp pi Trây Ích Em ở phần mô tả nhé!",
            }
        ],
    },
]

SPECIAL_SYLLABLES = {
    "trader": 2,
    "usdjpy": 2,
    "mt5": 3,
    "copy": 2,
    "trade": 1,
    "xm": 2,
    "lot": 1,
    "pip": 1,
    "55": 3,
    "95%": 5,
    "100": 2,
    "32": 3,
    "161,16": 6,
    "0,03": 4,
    "1%": 3,
    "20": 2,
    "12": 2,
    "8,87": 4,
    "1,13r": 6,
    "893,32": 8,
    "40,6%": 6,
}

NO_SPLIT_PAIRS = {
    ("cắt", "lỗ"), ("tập", "trước"), ("hôm", "sau"), ("tín", "hiệu"),
    ("liên", "tiếp"), ("khoảnh", "khắc"), ("áp", "lực"), ("tự", "tay"),
    ("phá", "hủy"), ("tài", "khoản"), ("bộ", "não"), ("tâm", "lý"),
    ("quen", "thuộc"), ("sợ", "hãi"), ("né", "lệnh"), ("cặp", "tiền"),
    ("bỏ", "qua"), ("vô", "tình"), ("đánh", "mất"), ("đảo", "chiều"),
    ("chuỗi", "thua"), ("nguy", "hiểm"), ("gỡ", "gạc"), ("khối", "lượng"),
    ("lao", "dốc"), ("không", "phanh"), ("duy", "nhất"), ("cảm", "xúc"),
    ("giữ", "nguyên"), ("kế", "hoạch"), ("rủi", "ro"), ("thị", "trường"),
    ("thử", "thách"), ("bất", "ngờ"), ("rũ", "ngược"), ("cắt", "tay"),
    ("bật", "mạnh"), ("xả", "ngược"), ("ngồi", "yên"), ("nguyên", "tắc"),
    ("chốt", "non"), ("kết", "quả"), ("chốt", "lời"), ("chính", "thức"),
    ("cắt", "đứt"), ("khép", "lại"), ("tỷ", "lệ"), ("chứng", "minh"),
    ("điều", "khiển"), ("bình", "luận"), ("bên", "dưới"), ("theo", "dõi"),
    ("copy", "trade"), ("trade", "xm"), ("mô", "tả"), ("55", "đô"),
    ("8,87", "đô"), ("893,32", "đô"), ("20", "pip"), ("55", "pip"),
    ("0,03", "lot"), ("100", "lệnh"), ("6", "lệnh"), ("12", "tiếng"),
    ("lệnh", "số"), ("số", "32"), ("thứ", "nhất"), ("thứ", "hai"),
    ("thứ", "6"), ("gấp", "ba"), ("gấp", "năm"), ("dương", "1,13r"),
    ("chọn", "a"), ("hay", "b"), ("a", "hoặc"), ("hoặc", "b"),
}


def clean_w(w: str) -> str:
    return re.sub(r"^[(\[\"“']+|[.,;:?!…)\]\”'\-]+$", "", w).lower()


def tokenize_display_for_alignment(display_text: str):
    tokens = []
    for raw in display_text.strip().split():
        core = raw.strip()
        if not core:
            continue
        bare = clean_w(core)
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


def chunk_natural_vietnamese(words):
    """Nhóm cụm phụ đề tự nhiên 3-6 từ, tuyệt đối không cắt đôi từ ghép tiếng Việt."""
    clauses = []
    cur = []
    for w in words:
        cur.append(w)
        if re.search(r"[,;:?!.]$", w["word"]):
            clauses.append(cur)
            cur = []
    if cur:
        clauses.append(cur)

    chunks = []

    def emit(ws):
        if not ws:
            return
        chunks.append({
            "text": " ".join(x["word"] for x in ws),
            "startSec": ws[0]["start"],
            "endSec": ws[-1]["end"],
            "startFrame": int(round(ws[0]["start"] * FPS)),
            "endFrame": int(round(ws[-1]["end"] * FPS)),
            "words": ws,
        })

    for cl in clauses:
        n = len(cl)
        if n <= 6 and len(" ".join(x["word"] for x in cl)) <= 32:
            emit(cl)
            continue
        idx = 0
        while idx < n:
            rem = n - idx
            if rem <= 6 and len(" ".join(x["word"] for x in cl[idx:])) <= 32:
                emit(cl[idx:])
                break
            target = min(n - 2, idx + (4 if rem <= 9 else 5))
            best = None
            for cand in range(min(n - 2, idx + 6), idx + 2, -1):
                s = " ".join(x["word"] for x in cl[idx:cand])
                if len(s) > 30:
                    continue
                pair = (clean_w(cl[cand - 1]["word"]), clean_w(cl[cand]["word"]))
                if pair not in NO_SPLIT_PAIRS:
                    if best is None or abs(cand - target) < abs(best - target):
                        best = cand
            if best is None:
                best = min(n, idx + 4)
            emit(cl[idx:best])
            idx = best

    return chunks


def main():
    studio_dir = Path(__file__).resolve().parents[1]
    out_wav = studio_dir / "public" / "audio" / "voice" / "tap8-clay-voice.wav"
    out_json = studio_dir / "src" / "data" / "timeline-tap8-clay.json"
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    tts = Vieneu(threads=4)
    chosen_id, voice_profile = vieneu_adapter.resolve_voice(tts, "Hải Đăng")
    print(f"[TTS] Using voice: {chosen_id}", flush=True)

    wav_chunks = []
    lead_in = 0.15
    wav_chunks.append(np.zeros(int(lead_in * TARGET_SR), dtype=np.float32))
    cursor = lead_in

    timeline_shots = []
    all_captions = []

    with tempfile.TemporaryDirectory(prefix="tap8-clay-voice-") as tmp_dir:
        for s_idx, shot in enumerate(SHOTS):
            shot_start = 0.0 if s_idx == 0 else cursor

            for l_idx, line_obj in enumerate(shot["lines"]):
                display_text = line_obj["display"]
                spoken_text = line_obj["spoken"]

                infer_kwargs = {"text": spoken_text}
                if voice_profile is not None:
                    infer_kwargs["voice"] = voice_profile

                audio_data = tts.infer(**infer_kwargs)
                tmp_wav = os.path.join(tmp_dir, f"e{s_idx:02d}_l{l_idx:02d}.wav")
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
                all_captions.extend(chunk_natural_vietnamese(aligned))

                wav_chunks.append(wav)
                cursor += line_dur

                if l_idx < len(shot["lines"]) - 1:
                    breath = 0.13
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
                "hud": shot["hud"],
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

    for i, c in enumerate(all_captions):
        if i + 1 < len(all_captions) and c["endFrame"] > all_captions[i + 1]["startFrame"]:
            c["endFrame"] = all_captions[i + 1]["startFrame"]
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
        "voiceFile": "audio/voice/tap8-clay-voice.wav",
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
