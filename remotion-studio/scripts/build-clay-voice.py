#!/usr/bin/env python3
"""
Bộ tạo voiceover + word-level captions tái sử dụng cho mọi tập Claymation 9:16
(VieNeu-TTS Hải Đăng 48kHz + chuẩn hóa tempo Reels 1.12x + chống cắt đôi từ ghép tiếng Việt).

Cách dùng:
  ../.venv/bin/python scripts/build-clay-voice.py --script src/data/episodes/tap09.script.json
"""
import argparse
import importlib.util
import json
import math
import os
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

ROOT_DIR = Path(__file__).resolve().parents[2]
STUDIO_DIR = Path(__file__).resolve().parents[1]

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

DEFAULT_NO_SPLIT_PAIRS = {
    ("cắt", "lỗ"), ("chốt", "lời"), ("chốt", "non"), ("rủi", "ro"), ("quản", "lý"),
    ("khối", "lượng"), ("tài", "khoản"), ("tỷ", "lệ"), ("lợi", "nhuận"), ("tâm", "lý"),
    ("cảm", "xúc"), ("kế", "hoạch"), ("kỷ", "luật"), ("nguyên", "tắc"), ("thị", "trường"),
    ("giao", "dịch"), ("dự", "phòng"), ("liên", "tiếp"), ("đảo", "chiều"), ("chuỗi", "thua"),
    ("sợ", "hãi"), ("né", "lệnh"), ("gỡ", "gạc"), ("rũ", "ngược"), ("xả", "ngược"),
    ("bật", "mạnh"), ("cắt", "tay"), ("cắt", "đứt"), ("bỏ", "qua"), ("giữ", "nguyên"),
    ("điều", "khiển"), ("bình", "luận"), ("theo", "dõi"), ("copy", "trade"), ("trade", "xm"),
    ("mô", "tả"), ("bên", "dưới"), ("tập", "trước"), ("hôm", "sau"), ("tín", "hiệu"),
    ("cặp", "tiền"), ("áp", "lực"), ("khoảnh", "khắc"), ("phá", "hủy"), ("tự", "tay"),
    ("nguy", "hiểm"), ("lao", "dốc"), ("không", "phanh"), ("duy", "nhất"), ("thử", "thách"),
    ("bất", "ngờ"), ("ngồi", "yên"), ("kết", "quả"), ("chính", "thức"), ("chứng", "minh"),
    ("sống", "sót"), ("bảo", "vệ"), ("lãi", "ròng"), ("tổng", "cộng"), ("ban", "đầu"),
    ("một", "nửa"), ("quan", "trọng"), ("tối", "đa"), ("mỗi", "ngày"), ("đơn", "vị"),
}

UNIT_SECOND_WORDS = {"đô", "pip", "lot", "lệnh", "tiếng", "ngày", "điểm", "lần", "phút"}


def clean_w(w: str) -> str:
    return re.sub(r"^[(\[\"“']+|[.,;:?!…)\]\”'\-]+$", "", w).lower()


def is_no_split_pair(w1: str, w2: str, extra_pairs: set) -> bool:
    c1, c2 = clean_w(w1), clean_w(w2)
    if (c1, c2) in DEFAULT_NO_SPLIT_PAIRS or (c1, c2) in extra_pairs:
        return True
    if re.search(r"\d", c1) and c2 in UNIT_SECOND_WORDS:
        return True
    if c1 in {"số", "thứ", "tập", "lệnh", "dương", "âm", "gấp", "chọn", "hay", "hoặc"} and len(c2) <= 6:
        return True
    return False


def estimate_syllables(word: str, special_map: dict) -> int:
    bare = clean_w(word)
    if bare in special_map:
        return int(special_map[bare])
    spoken = vieneu_adapter.normalize_vi_spoken(bare)
    return max(1, len(vieneu_adapter.VOWELS_RE.findall(spoken)))


def tokenize_display(display_text: str, special_map: dict):
    tokens = []
    for raw in display_text.strip().split():
        core = raw.strip()
        if not core or core == "—":
            continue
        tokens.append({
            "display": core,
            "core": core,
            "starred": False,
            "syllables": estimate_syllables(core, special_map),
            "clause_end": bool(re.search(r"[,;:–—-]$", core)),
            "end_punct": bool(re.search(r"[.?!…]$", core)),
        })
    return tokens


def chunk_natural_vietnamese(words, extra_pairs: set):
    clauses, cur = [], []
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
                if len(" ".join(x["word"] for x in cl[idx:cand])) > 30:
                    continue
                if not is_no_split_pair(cl[cand - 1]["word"], cl[cand]["word"], extra_pairs):
                    if best is None or abs(cand - target) < abs(best - target):
                        best = cand
            if best is None:
                best = min(n, idx + 4)
            emit(cl[idx:best])
            idx = best

    return chunks


def main():
    parser = argparse.ArgumentParser(description="Build VieNeu-TTS voice + Reels timeline JSON for a Claymation episode.")
    parser.add_argument("--script", required=True, help="Path to episode script JSON")
    parser.add_argument("--voice", default="Hải Đăng", help="VieNeu voice preset (default: Hải Đăng)")
    parser.add_argument("--tempo", type=float, default=1.12, help="Reels speech tempo multiplier (default: 1.12)")
    parser.add_argument(
        "--threads",
        type=int,
        default=1 if os.name == "nt" else 4,
        help="CPU threads for VieNeu ONNX (default: 1 on Windows eco/MT5 server, 4 elsewhere)",
    )
    parser.add_argument(
        "--keep-raw",
        action="store_true",
        help="Keep intermediate pre-tempo raw WAV (deleted automatically by default to save disk/RAM cache)",
    )
    args = parser.parse_args()

    if os.name == "nt":
        try:
            import ctypes
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            ctypes.windll.kernel32.SetPriorityClass(handle, 0x00004000)  # BELOW_NORMAL_PRIORITY_CLASS
        except Exception:
            pass

    script_path = Path(args.script).resolve()
    spec_data = json.loads(script_path.read_text(encoding="utf-8"))
    slug = spec_data["slug"]
    shots_cfg = spec_data["shots"]
    special_syl = {k.lower(): v for k, v in spec_data.get("specialSyllables", {}).items()}
    extra_pairs = {tuple(p) for p in spec_data.get("noSplitPairs", [])}

    raw_wav = STUDIO_DIR / "public" / "audio" / "voice" / f"{slug}-voice-raw.wav"
    reels_wav = STUDIO_DIR / "public" / "audio" / "voice" / f"{slug}-voice-reels.wav"
    out_json = STUDIO_DIR / "src" / "data" / f"timeline-{slug}.json"
    raw_wav.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    tts = Vieneu(threads=max(1, int(args.threads)))
    chosen_id, voice_profile = vieneu_adapter.resolve_voice(tts, args.voice)
    print(f"[TTS] Voice={chosen_id} | Slug={slug} | Tempo={args.tempo}x | Threads={max(1, int(args.threads))}", flush=True)

    wav_chunks = [np.zeros(int(0.15 * TARGET_SR), dtype=np.float32)]
    cursor = 0.15
    timeline_shots, all_captions = [], []

    with tempfile.TemporaryDirectory(prefix=f"{slug}-tts-") as tmp_dir:
        for s_idx, shot in enumerate(shots_cfg):
            shot_start = 0.0 if s_idx == 0 else cursor
            for l_idx, line_obj in enumerate(shot["lines"]):
                display_text = line_obj["display"]
                spoken_text = line_obj.get("spoken") or vieneu_adapter.normalize_vi_spoken(display_text)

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
                if rms > 1e-5:
                    wav = np.clip(wav * min(2.4, max(0.5, 0.18 / rms)), -0.95, 0.95)

                line_start = cursor
                tokens = tokenize_display(display_text, special_syl)
                aligned = vieneu_adapter.align_sentence_words(tokens, wav, TARGET_SR, line_start)
                all_captions.extend(chunk_natural_vietnamese(aligned, extra_pairs))

                wav_chunks.append(wav)
                cursor += len(wav) / float(TARGET_SR)
                if l_idx < len(shot["lines"]) - 1:
                    wav_chunks.append(np.zeros(int(0.13 * TARGET_SR), dtype=np.float32))
                    cursor += 0.13

            pause_after = float(shot.get("pauseAfter", 0.14))
            wav_chunks.append(np.zeros(int(pause_after * TARGET_SR), dtype=np.float32))
            cursor += pause_after

            timeline_shots.append({
                "id": shot["id"],
                "image": shot["image"],
                "camera": shot.get("camera", "slow-zoom-in"),
                "isChart": bool(shot.get("isChart", False)),
                "objectPosition": shot.get("objectPosition", "center center"),
                "baseScale": float(shot.get("baseScale", 1.04)),
                "midReframe": shot.get("midReframe"),
                "sfx": shot.get("sfx", []),
                "startSec": round(shot_start, 3),
                "endSec": round(cursor, 3),
            })

    full_wav = np.concatenate(wav_chunks)
    peak = float(np.max(np.abs(full_wav)))
    if peak > 0.95:
        full_wav = full_wav * (0.93 / peak)
    sf.write(str(raw_wav), full_wav, TARGET_SR, subtype="PCM_16")

    if hasattr(tts, "close"):
        try:
            tts.close()
        except Exception:
            pass

    # Tempo polish & broadcast voice dynamics via FFmpeg (single-threaded & low priority on Windows)
    af = f"atempo={args.tempo:.3f},highpass=f=75,acompressor=threshold=-18dB:ratio=2.4:attack=8:release=110,alimiter=limit=0.93"
    ff_threads = ["-threads", str(max(1, int(args.threads)))] if os.name == "nt" else []
    ff_flags = 0x00004000 if os.name == "nt" else 0
    subprocess.run(
        ["ffmpeg", "-y", *ff_threads, "-i", str(raw_wav), "-af", af, "-ar", str(TARGET_SR), "-ac", "1", *ff_threads, str(reels_wav)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=ff_flags,
    )
    if not args.keep_raw and raw_wav.exists():
        try:
            raw_wav.unlink()
        except OSError:
            pass

    actual_dur = sf.info(str(reels_wav)).duration
    ratio = actual_dur / max(0.01, cursor)
    total_frames = int(math.ceil(actual_dur * FPS))

    def st(t: float) -> float:
        return round(t * ratio, 3)

    for i, s in enumerate(timeline_shots):
        s["startSec"] = st(s["startSec"])
        s["endSec"] = st(s["endSec"])
        s["durationSec"] = round(s["endSec"] - s["startSec"], 3)
        s["startFrame"] = 0 if i == 0 else timeline_shots[i - 1]["endFrame"]
        s["endFrame"] = total_frames if i == len(timeline_shots) - 1 else int(round(s["endSec"] * FPS))
        s["durationInFrames"] = max(20, s["endFrame"] - s["startFrame"])

    for c in all_captions:
        c["startSec"] = st(c["startSec"])
        c["endSec"] = st(c["endSec"])
        c["startFrame"] = int(round(c["startSec"] * FPS))
        c["endFrame"] = int(round(c["endSec"] * FPS))
        for w in c["words"]:
            w["start"] = st(w["start"])
            w["end"] = st(w["end"])

    for i, c in enumerate(all_captions):
        if i + 1 < len(all_captions) and c["endFrame"] > all_captions[i + 1]["startFrame"]:
            c["endFrame"] = all_captions[i + 1]["startFrame"]
        c["endFrame"] = max(c["startFrame"] + 4, c["endFrame"])

    payload = {
        "slug": slug,
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "voice": chosen_id or args.voice,
        "voiceFile": f"audio/voice/{slug}-voice-reels.wav",
        "bgmFile": spec_data.get("bgmFile", "audio/bgm/b8-vivaldi-winter-drama.mp3"),
        "bgmVolume": float(spec_data.get("bgmVolume", 0.2)),
        "complianceFooter": spec_data.get(
            "complianceFooter",
            "Hành Trình 100 Lệnh MT5 · Dữ liệu thật — Không phải lời khuyên đầu tư",
        ),
        "totalSec": round(actual_dur, 3),
        "totalFrames": total_frames,
        "shots": timeline_shots,
        "captions": all_captions,
    }
    out_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": "ok",
        "timeline": str(out_json),
        "voiceFile": str(reels_wav),
        "totalSec": payload["totalSec"],
        "totalFrames": total_frames,
        "shots": len(timeline_shots),
        "captions": len(all_captions),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
