#!/usr/bin/env python3
"""
Tạo voiceover 3 giọng cho video chuẩn Trading: Bò (Bull) vs Gấu (Bear) bằng VieNeu-TTS (100% Free & Local).
Xuất file WAV 48kHz + timeline-bull-bear.json khớp từng frame cho Remotion.
"""
import importlib.util
import json
import math
import os
import sys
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

SHOTS = [
    {
        "id": "bb01_intro_faceoff",
        "voice": "Hải Đăng",
        "pauseAfter": 0.28,
        "lines": [
            "Trên biểu đồ, mọi cây nến đều là cuộc chiến không khoan nhượng giữa hai thế lực: Bò đại diện phe Mua, và Gấu đại diện phe Bán."
        ],
    },
    {
        "id": "bb02_resistance_setup",
        "voice": "Hải Đăng",
        "pauseAfter": 0.24,
        "lines": [
            "Hãy xem kịch bản kinh điển trên biểu đồ Vàng: giá đẩy ba cây nến xanh liên tiếp, tiến sát vùng kháng cự quan trọng."
        ],
    },
    {
        "id": "bb03_bull_fomo",
        "voice": "Thái Sơn",
        "pauseAfter": 0.22,
        "lines": [
            "Phá đỉnh rồi! Chần chừ là lỡ tàu mất, vào ngay lệnh mua khối lượng lớn thôi!"
        ],
    },
    {
        "id": "bb04_bear_sweep",
        "voice": "Adam bựa",
        "pauseAfter": 0.26,
        "lines": [
            "Cảm ơn thanh khoản nhé anh bạn! Chính lúc phe Mua hưng phấn nhất, là lúc phe Bán xả hàng!"
        ],
    },
    {
        "id": "bb05_drawdown_pain",
        "voice": "Hải Đăng",
        "pauseAfter": 0.28,
        "lines": [
            "Bò dính ngay bẫy phá vỡ giả.",
            "Không đặt cắt lỗ, tài khoản âm sâu, tâm lý hoảng loạn chỉ biết cầu mong giá hồi lại."
        ],
    },
    {
        "id": "bb06_three_shields",
        "voice": "Hải Đăng",
        "pauseAfter": 0.26,
        "lines": [
            "Thực tế, trader thua không phải vì Gấu quá mạnh.",
            "Mà vì thiếu ba lớp giáp: chờ đóng nến xác nhận, rủi ro tối đa một phần trăm, và khóa chặt cắt lỗ."
        ],
    },
    {
        "id": "bb07_disciplined_wait",
        "voice": "Hải Đăng",
        "pauseAfter": 0.24,
        "lines": [
            "Bây giờ hãy xem phiên bản Bò kỷ luật: bỏ qua cú phá vỡ giả, kiên nhẫn chờ giá hồi về vùng hỗ trợ và có nến rút chân xác nhận."
        ],
    },
    {
        "id": "bb08_rr_execution",
        "voice": "Thái Sơn",
        "pauseAfter": 0.28,
        "lines": [
            "Khóa cắt lỗ dưới đáy, chốt lời tỷ lệ một ăn ba. Đúng kế hoạch rồi thì để hệ thống tự chạy!"
        ],
    },
    {
        "id": "bb09_equity_curve",
        "voice": "Hải Đăng",
        "pauseAfter": 0.28,
        "lines": [
            "Sự khác biệt nằm ở đường cong vốn: đánh theo cảm xúc thì thắng nhỏ thua to, còn giữ đúng kỷ luật một phần trăm, đường cong vốn sẽ tăng trưởng bền vững."
        ],
    },
    {
        "id": "bb10_outro_climax",
        "voice": "Hải Đăng",
        "pauseAfter": 1.25,
        "lines": [
            "Trong giao dịch, đừng cố thắng từng cây nến.",
            "Hãy để kỷ luật và quản trị vốn giúp bạn thắng cả đường dài!"
        ],
    },
]


def main():
    studio_dir = Path(__file__).resolve().parents[1]
    out_wav = studio_dir / "public" / "audio" / "voice" / "bull-bear-voice.wav"
    out_json = studio_dir / "src" / "data" / "timeline-bull-bear.json"
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    tts = Vieneu(threads=4)
    voice_cache = {}

    def get_voice(name: str):
        if name not in voice_cache:
            chosen_id, profile = vieneu_adapter.resolve_voice(tts, name)
            voice_cache[name] = (chosen_id, profile)
        return voice_cache[name]

    wav_chunks = []
    lead_in = 0.25
    wav_chunks.append(np.zeros(int(lead_in * TARGET_SR), dtype=np.float32))
    cursor = lead_in

    timeline_shots = []

    with tempfile.TemporaryDirectory(prefix="bull-bear-voice-") as tmp_dir:
        for s_idx, shot in enumerate(SHOTS):
            chosen_id, voice_profile = get_voice(shot["voice"])
            shot_start = 0.0 if s_idx == 0 else cursor
            line_timings = []

            for l_idx, raw_line in enumerate(shot["lines"]):
                spoken = vieneu_adapter.clean_spoken_text(raw_line)
                infer_kwargs = {"text": spoken}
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
                target_rms = 0.165
                if rms > 1e-5:
                    gain = min(2.4, max(0.5, target_rms / rms))
                    wav = np.clip(wav * gain, -0.95, 0.95)

                line_start = cursor
                line_dur = len(wav) / float(TARGET_SR)
                wav_chunks.append(wav)
                cursor += line_dur
                line_timings.append({
                    "text": raw_line,
                    "startSec": round(line_start, 3),
                    "endSec": round(cursor, 3),
                    "startFrame": int(round(line_start * FPS)),
                    "endFrame": int(round(cursor * FPS)),
                })

                if l_idx < len(shot["lines"]) - 1:
                    breath = 0.24
                    wav_chunks.append(np.zeros(int(breath * TARGET_SR), dtype=np.float32))
                    cursor += breath

            pause_after = float(shot.get("pauseAfter", 0.24))
            wav_chunks.append(np.zeros(int(pause_after * TARGET_SR), dtype=np.float32))
            cursor += pause_after

            shot_end = cursor
            timeline_shots.append({
                "id": shot["id"],
                "voice": chosen_id or shot["voice"],
                "startSec": round(shot_start, 3),
                "endSec": round(shot_end, 3),
                "durationSec": round(shot_end - shot_start, 3),
                "startFrame": int(round(shot_start * FPS)),
                "endFrame": int(round(shot_end * FPS)),
                "lines": line_timings,
            })

    total_frames = int(math.ceil(cursor * FPS))
    for i, item in enumerate(timeline_shots):
        item["startFrame"] = 0 if i == 0 else timeline_shots[i - 1]["endFrame"]
        if i == len(timeline_shots) - 1:
            item["endFrame"] = total_frames
        item["durationInFrames"] = max(20, item["endFrame"] - item["startFrame"])

    full_wav = np.concatenate(wav_chunks)
    peak = float(np.max(np.abs(full_wav)))
    if peak > 0.95:
        full_wav = full_wav * (0.93 / peak)
    sf.write(str(out_wav), full_wav, TARGET_SR, subtype="PCM_16")

    payload = {
        "fps": FPS,
        "width": 1920,
        "height": 1080,
        "totalSec": round(cursor, 3),
        "totalFrames": total_frames,
        "shots": timeline_shots,
    }
    out_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": "ok",
        "totalSec": payload["totalSec"],
        "totalFrames": total_frames,
        "shots": len(timeline_shots),
    }, ensure_ascii=False))

    if hasattr(tts, "close"):
        try:
            tts.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
