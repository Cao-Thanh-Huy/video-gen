#!/usr/bin/env python3
"""
Tạo voiceover đa giọng bằng VieNeu-TTS (100% Free & Local) + tự động xuất timeline.json khớp từng frame cho Remotion.
"""
import json
import math
import os
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

# Thêm thư mục pipeline gốc để tái sử dụng bộ chuẩn hóa thuật ngữ trading Tiếng Việt
ROOT_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT_DIR / "src" / "pipeline"))

import importlib.util
spec = importlib.util.spec_from_file_location("vieneu_adapter", ROOT_DIR / "src" / "pipeline" / "vieneu-tts.py")
vieneu_adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vieneu_adapter)

from vieneu import Vieneu

TARGET_SR = 48000
FPS = 30

SHOTS = [
    {
        "id": "scene01_cafe_wide",
        "voice": "Hải Đăng",
        "pauseAfter": 0.25,
        "lines": [
            "Hôm nọ có đứa bạn bảo nó vừa cháy tài khoản.",
            "Tôi an ủi nó rằng: mất rồi thì thôi, nghỉ ngơi cho khỏe."
        ],
    },
    {
        "id": "scene02_cafe_menu",
        "voice": "Hải Đăng",
        "pauseAfter": 0.25,
        "lines": [
            "Đừng nhìn biểu đồ nữa làm gì cho mệt.",
            "Xong tôi hỏi: thế rốt cuộc tại sao lại cháy?"
        ],
    },
    {
        "id": "scene03_cafe_overshoulder",
        "voice": "Hải Đăng",
        "pauseAfter": 0.22,
        "lines": [
            "Nó bảo chuyện dài lắm, vào đúng một lệnh vàng thôi.",
            "Nhưng mà gồng tận bốn tiếng, không thèm đặt cắt lỗ."
        ],
    },
    {
        "id": "scene04_cafe_drinks",
        "voice": "Hải Đăng",
        "pauseAfter": 0.22,
        "lines": [
            "Tôi gọi ngay thêm nước.",
            "Khuyên người ta giữ kỷ luật, chứ gặp kèo ngon thì mình cũng ngứa tay."
        ],
    },
    {
        "id": "scene05_topdown_slide",
        "voice": "Hải Đăng",
        "pauseAfter": 0.28,
        "lines": [
            "Người mới vừa gồng lỗ xong, thị trường vừa giật nhẹ, tay lại muốn bấm vào lệnh."
        ],
    },
    {
        "id": "scene06_spotlight_stage",
        "voice": "Hải Đăng",
        "pauseAfter": 0.22,
        "lines": [
            "Mà dân giao dịch mình cũng có một câu thần chú cực mạnh.",
            "Không phải chỉ báo thần thánh, cũng chẳng phải đoán đỉnh đáy, mà là..."
        ],
    },
    {
        "id": "scene07_bedroom_phone",
        "voice": "Trúc Ly",
        "pauseAfter": 0.22,
        "lines": [
            "Ê! Vàng phá đỉnh rồi, mọi người vào lệnh chưa?!"
        ],
    },
    {
        "id": "scene08_radar_network",
        "voice": "Hải Đăng",
        "pauseAfter": 0.20,
        "lines": [
            "Đúng một câu thôi, mà triệu hồi được cả những ông thề bỏ nghề từ ba tháng trước!"
        ],
    },
    {
        "id": "scene09_montage_office",
        "voice": "Hải Đăng",
        "pauseAfter": 0.14,
        "lines": [
            "Ông đang làm thì dừng gõ phím."
        ],
    },
    {
        "id": "scene10_montage_bedroom",
        "voice": "Hải Đăng",
        "pauseAfter": 0.14,
        "lines": [
            "Bà đang ngủ thì bật dậy ngay."
        ],
    },
    {
        "id": "scene11_montage_dining",
        "voice": "Hải Đăng",
        "pauseAfter": 0.16,
        "lines": [
            "Ông đang ăn cơm thì bảo: đợi tao nhai xong đã!"
        ],
    },
    {
        "id": "scene12_split_screen",
        "voice": "Hải Đăng",
        "pauseAfter": 0.18,
        "lines": [
            "Cả ba đồng loạt nhắn tin, còn có ông cẩn thận bảo..."
        ],
    },
    {
        "id": "scene13_headphone_bot",
        "voice": "Adam bựa",
        "pauseAfter": 0.26,
        "lines": [
            "Khoan! Để tao kiểm tra con Bot MT5 đã chạy đúng quản trị vốn chưa!"
        ],
    },
    {
        "id": "scene14_office_punchline",
        "voice": "Hải Đăng",
        "pauseAfter": 1.15,
        "lines": [
            "Đấy, ai bảo nhà giao dịch thiếu kỷ luật.",
            "Chẳng qua là chưa có hệ thống chạy tự động thôi!"
        ],
    },
]


def main():
    studio_dir = Path(__file__).resolve().parents[1]
    out_wav = studio_dir / "public" / "audio" / "voice" / "episode-voice.wav"
    out_json = studio_dir / "src" / "data" / "timeline.json"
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
    # 0.25s lead-in so first frame breathes cleanly
    lead_in = 0.25
    wav_chunks.append(np.zeros(int(lead_in * TARGET_SR), dtype=np.float32))
    cursor = lead_in

    timeline_shots = []

    with tempfile.TemporaryDirectory(prefix="remotion-voice-") as tmp_dir:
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
                # Normalize each line RMS softly so all 3 voices sit evenly in the mix
                rms = float(np.sqrt(np.mean(wav ** 2) + 1e-12))
                target_rms = 0.16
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

                # Short inter-sentence breath inside same shot
                if l_idx < len(shot["lines"]) - 1:
                    breath = 0.24
                    wav_chunks.append(np.zeros(int(breath * TARGET_SR), dtype=np.float32))
                    cursor += breath

            pause_after = float(shot.get("pauseAfter", 0.22))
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

    # Make consecutive frames seamless without 1-frame gaps
    total_frames = int(math.ceil(cursor * FPS))
    for i, item in enumerate(timeline_shots):
        if i == 0:
            item["startFrame"] = 0
        else:
            item["startFrame"] = timeline_shots[i - 1]["endFrame"]
        if i == len(timeline_shots) - 1:
            item["endFrame"] = total_frames
        item["durationInFrames"] = max(15, item["endFrame"] - item["startFrame"])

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
    print(json.dumps({"status": "ok", "totalSec": payload["totalSec"], "totalFrames": total_frames, "shots": len(timeline_shots)}, ensure_ascii=False))

    if hasattr(tts, "close"):
        try:
            tts.close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
