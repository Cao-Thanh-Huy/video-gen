#!/usr/bin/env python3
"""
Adapter VieNeu-TTS Tiếng Việt chạy Local CPU (ONNX FP32 48kHz — 100% Free & Offline).
Hỗ trợ:
  - Chia nhịp câu tự nhiên kèm khoảng lặng lấy hơi giữa các câu
  - Phân bổ & căn mốc từng từ (Word Timestamps) dựa trên RMS Envelope 10ms + ngắt dấu phẩy
  - Chọn giọng preset Bắc/Trung/Nam hoặc nhại giọng tức thì (--ref-audio mẫu 3-8s)
  - Lưu ý CPU Intel thế hệ 10 (i5-10500): KHÔNG bật precision="int8" (yêu cầu AVX-VNNI)
"""
import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path

TARGET_SR = 48000
VOWELS_RE = re.compile(
    r"[aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵ]+",
    re.IGNORECASE,
)


def split_sentences(script: str):
    lines = [s.strip() for s in re.split(r"\r?\n+", script) if s.strip()]
    sentences = []
    for line in lines:
        if len(line) <= 185:
            sentences.append(line)
        else:
            parts = [p.strip() for p in re.split(r"(?<=[.?!…])\s+", line) if p.strip()]
            sentences.extend(parts)
    return sentences


def parse_sentence_tokens(sentence: str):
    """Tách từ giữ nguyên dấu câu và định dạng *nhấn mạnh* tương thích captions.mjs"""
    # Chuyển *cụm nhiều từ* thành từng từ *cụm* *nhiều* *từ*
    def _expand(m):
        parts = [w for w in m.group(1).strip().split() if w]
        return " ".join(f"*{w}*" for w in parts)

    norm = re.sub(r"\*([^*]+)\*", _expand, sentence.strip())
    tokens = []
    for tok in norm.split():
        starred = bool(re.match(r"^\*.+\*[,.;:?!…]?$", tok))
        core = re.sub(r"^\*|\*(?=[,.;:?!…]*$)", "", tok)
        if not core:
            continue
        has_clause_punct = bool(re.search(r"[,;:–—-]$", core))
        has_end_punct = bool(re.search(r"[.?!…]$", core))
        alpha_core = re.sub(r"[^\w\d]", "", core)
        syllables = max(1, len(VOWELS_RE.findall(alpha_core)) or (1 if alpha_core else 1))
        display = f"*{core}*" if starred else core
        tokens.append({
            "display": display,
            "core": core,
            "starred": starred,
            "syllables": syllables,
            "clause_end": has_clause_punct,
            "end_punct": has_end_punct,
        })
    return tokens


def clean_spoken_text(sentence: str) -> str:
    txt = re.sub(r"\*([^*]+)\*", r"\1", sentence)
    txt = re.sub(r"\.{2,}|…", ".", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def compute_rms_envelope(wav, sr: int, hop_sec: float = 0.01):
    import numpy as np

    hop = max(1, int(sr * hop_sec))
    n_frames = max(1, int(np.ceil(len(wav) / hop)))
    rms = np.zeros(n_frames, dtype=np.float32)
    for i in range(n_frames):
        chunk = wav[i * hop : (i + 1) * hop]
        if len(chunk) > 0:
            rms[i] = float(np.sqrt(np.mean(chunk * chunk)))
    return rms, hop_sec


def trim_silence(wav, sr: int):
    import numpy as np

    active = np.where(np.abs(wav) > 0.008)[0]
    if len(active) == 0:
        return wav
    head = max(0, int(active[0]) - int(0.04 * sr))
    tail = min(len(wav), int(active[-1]) + int(0.07 * sr))
    return wav[head:tail]


def find_internal_pauses(rms, hop_sec: float, min_pause_sec: float = 0.065):
    """Tìm các khoảng lặng tự nhiên bên trong câu (phù hợp vị trí dấu phẩy)"""
    thresh = max(0.006, float(rms.max()) * 0.08)
    n = len(rms)
    min_frames = max(2, int(min_pause_sec / hop_sec))
    pauses = []
    i = 0
    # Bỏ qua 12% đầu và 12% cuối câu
    margin = int(n * 0.12)
    i = margin
    limit = n - margin
    while i < limit:
        if rms[i] <= thresh:
            j = i
            while j < limit and rms[j] <= thresh:
                j += 1
            if (j - i) >= min_frames:
                mid_t = ((i + j) * 0.5) * hop_sec
                dur_t = (j - i) * hop_sec
                pauses.append((mid_t, dur_t))
            i = j
        else:
            i += 1
    return pauses


def snap_to_energy_valley(target_t: float, rms, hop_sec: float, window_sec: float = 0.025) -> float:
    idx_center = int(round(target_t / hop_sec))
    rad = max(1, int(round(window_sec / hop_sec)))
    lo = max(0, idx_center - rad)
    hi = min(len(rms) - 1, idx_center + rad)
    if hi <= lo:
        return target_t
    best_idx = lo + int(rms[lo : hi + 1].argmin())
    return best_idx * hop_sec


def align_sentence_words(tokens, wav, sr: int, timeline_offset: float):
    """Phân bổ mốc thời gian từng từ chính xác theo cụm dấu phẩy & thung lũng năng lượng RMS"""
    dur = len(wav) / float(sr)
    if not tokens or dur <= 0:
        return []

    rms, hop_sec = compute_rms_envelope(wav, sr, 0.01)

    # Chia câu thành các vế tại dấu phẩy (, ; : –)
    clauses = []
    cur = []
    for tok in tokens:
        cur.append(tok)
        if tok["clause_end"]:
            clauses.append(cur)
            cur = []
    if cur:
        clauses.append(cur)

    # Khớp ranh giới vế với các khoảng lặng trong âm thanh nếu số khoảng lặng hợp lý
    clause_bounds = [0.0]
    if len(clauses) > 1:
        total_w = sum(
            tok["syllables"] + (0.14 if tok["starred"] else 0.0) + (0.18 if (tok["clause_end"] or tok["end_punct"]) else 0.0)
            for c in clauses for tok in c
        )
        pauses = find_internal_pauses(rms, hop_sec)
        cum_w = 0.0
        for c_idx in range(len(clauses) - 1):
            cum_w += sum(
                tok["syllables"] + (0.14 if tok["starred"] else 0.0) + (0.18 if (tok["clause_end"] or tok["end_punct"]) else 0.0)
                for tok in clauses[c_idx]
            )
            est_t = dur * (cum_w / max(0.1, total_w))
            # Tìm khoảng lặng nằm gần ước lượng tỷ lệ nhất
            cand = min(pauses, key=lambda p: abs(p[0] - est_t), default=None) if pauses else None
            if cand and abs(cand[0] - est_t) < dur * 0.22 and cand[0] > clause_bounds[-1] + 0.15:
                clause_bounds.append(cand[0])
            else:
                clause_bounds.append(max(clause_bounds[-1] + 0.12, snap_to_energy_valley(est_t, rms, hop_sec, 0.04)))
    clause_bounds.append(dur)

    words_out = []
    for c_idx, clause in enumerate(clauses):
        c_start = clause_bounds[c_idx]
        c_end = clause_bounds[c_idx + 1]
        c_dur = max(0.05 * len(clause), c_end - c_start)

        weights = [
            tok["syllables"]
            + (0.14 if tok["starred"] else 0.0)
            + (0.18 if (tok["clause_end"] or tok["end_punct"]) else 0.0)
            for tok in clause
        ]
        w_sum = max(0.1, sum(weights))
        raw_splits = [c_start]
        acc = 0.0
        for w in weights[:-1]:
            acc += w
            est = c_start + c_dur * (acc / w_sum)
            snapped = snap_to_energy_valley(est, rms, hop_sec, 0.025)
            snapped = max(raw_splits[-1] + 0.04, min(c_end - 0.04, snapped))
            raw_splits.append(snapped)
        raw_splits.append(c_end)

        for i, tok in enumerate(clause):
            s_t = timeline_offset + raw_splits[i]
            e_t = timeline_offset + max(raw_splits[i] + 0.04, raw_splits[i + 1])
            words_out.append({
                "word": tok["display"],
                "start": round(s_t, 3),
                "end": round(e_t, 3),
            })

    return words_out


def normalize_presets(raw_presets):
    items = []
    for entry in (raw_presets or []):
        if isinstance(entry, (tuple, list)) and len(entry) >= 2:
            items.append((str(entry[0]), str(entry[1])))
        elif isinstance(entry, dict):
            vid = str(entry.get("id") or entry.get("voice_id") or entry.get("name") or "")
            desc = str(entry.get("description") or entry.get("name") or vid)
            if vid:
                items.append((desc, vid))
        else:
            items.append((str(entry), str(entry)))
    return items


def resolve_voice(tts, requested: str | None):
    presets = normalize_presets(tts.list_preset_voices())
    if not presets:
        return None, None

    req = (requested or "").strip().lower()
    alias_male = {"ke-chuyen", "web5ngay", "nam-tram", "nam-minh", "podcast", "hai-dang", "haidang"}
    alias_female = {"hoai-my", "nu-nhe", "ke-chuyen-nu"}

    chosen_id = None
    if not req or req in alias_male:
        preferred_ids = ("hải đăng", "thiện minh", "thiền tâm đức", "thanh bình", "thái sơn")
        for pref in preferred_ids:
            for desc, vid in presets:
                if pref in vid.lower():
                    chosen_id = vid
                    break
            if chosen_id:
                break
        if not chosen_id:
            female_kw = ("nữ", "nu ", "mai", "lan", "ngoc", "ngọc", "linh", "ly", "huong", "hương", "doan", "đoan", "thao", "thảo", "trinh", "anh", "my", "mỹ", "female", "woman")
            male_kw = ("nam", "minh", "bình", "binh", "tuyên", "tuyen", "sơn", "son", "hiếu", "hieu", "dũng", "dung", "quân", "quan", "hùng", "hung", "tuấn", "tuan", "male")
            for desc, vid in presets:
                combo = f"{desc} {vid}".lower()
                if any(k in combo for k in male_kw) and not any(k in combo for k in female_kw):
                    chosen_id = vid
                    break
    elif req in alias_female:
        preferred_ids = ("ngọc huyền", "ngọc linh", "trúc ly", "thục đoan", "mai anh")
        for pref in preferred_ids:
            for desc, vid in presets:
                if pref in vid.lower():
                    chosen_id = vid
                    break
            if chosen_id:
                break
        if not chosen_id:
            female_kw = ("nữ", "ngọc", "ngoc", "mai", "lan", "linh", "ly", "hương", "huong", "đoan", "thảo", "trinh", "female")
            for desc, vid in presets:
                combo = f"{desc} {vid}".lower()
                if any(k in combo for k in female_kw):
                    chosen_id = vid
                    break
    else:
        for desc, vid in presets:
            if vid.lower() == req:
                chosen_id = vid
                break
        if not chosen_id:
            for desc, vid in presets:
                if req in vid.lower() or req in desc.lower():
                    chosen_id = vid
                    break

    if not chosen_id:
        chosen_id = presets[0][1]

    voice_profile = None
    if hasattr(tts, "get_preset_voice"):
        try:
            voice_profile = tts.get_preset_voice(chosen_id)
        except Exception:
            voice_profile = chosen_id
    return chosen_id, (voice_profile if voice_profile is not None else chosen_id)


def main():
    parser = argparse.ArgumentParser(description="Tổng hợp giọng đọc Tiếng Việt Podcast bằng VieNeu-TTS")
    parser.add_argument("--text", help="Văn bản Tiếng Việt cần đọc")
    parser.add_argument("--script-file", type=Path, help="Đường dẫn file văn bản UTF-8")
    parser.add_argument("--output", type=Path, help="Đường dẫn file WAV đầu ra (48kHz PCM_16)")
    parser.add_argument("--words-output", type=Path, help="Đường dẫn file words.json đầu ra")
    parser.add_argument("--voice", help="Mã giọng hoặc alias (vd: nam-tram, ke-chuyen, NgocHuyen...)")
    parser.add_argument("--ref-audio", type=Path, help="File audio mẫu 3-8 giây nếu muốn Clone Voice")
    parser.add_argument("--ref-text", help="Nội dung chữ của file audio mẫu")
    parser.add_argument("--list-voices", action="store_true", help="Liệt kê danh sách giọng preset khả dụng")
    args = parser.parse_args()

    try:
        import numpy as np
        import soundfile as sf
        import soxr
        from vieneu import Vieneu
    except ImportError as exc:
        print(
            json.dumps({
                "error": f"Thiếu thư viện Python cho VieNeu-TTS ({exc}). Hãy chạy: python -m pip install sea-g2p onnxruntime soundfile soxr kaldi-native-fbank librosa && python -m pip install --no-deps vieneu"
            }, ensure_ascii=False),
            file=sys.stderr,
        )
        sys.exit(1)

    # Khởi tạo mặc định FP32 ONNX CPU (KHÔNG dùng int8 vì CPU i5-10500 thiếu AVX-VNNI)
    tts = Vieneu()
    try:
        if args.list_voices:
            presets = [{"id": vid, "description": desc} for desc, vid in normalize_presets(tts.list_preset_voices())]
            print(json.dumps({"status": "ok", "voices": presets}, ensure_ascii=False, indent=2))
            return

        if not args.output:
            raise ValueError("Thiếu tham số --output")

        script = ""
        if args.script_file and args.script_file.is_file():
            script = args.script_file.read_text(encoding="utf-8")
        elif args.text:
            script = args.text
        if not script.strip():
            raise ValueError("Kịch bản lời thoại trống (--text hoặc --script-file).")

        chosen_id, voice_profile = resolve_voice(tts, args.voice)
        sentences_raw = split_sentences(script)
        wav_chunks = []
        all_words = []
        sentences_meta = []
        timeline_sec = 0.0

        use_clone = bool(args.ref_audio and args.ref_audio.is_file())
        with tempfile.TemporaryDirectory(prefix="vieneu-chunks-") as tmp_dir:
            for idx, raw_sent in enumerate(sentences_raw):
                spoken = clean_spoken_text(raw_sent)
                if not spoken:
                    continue
                tokens = parse_sentence_tokens(raw_sent)

                infer_kwargs = {"text": spoken}
                if use_clone:
                    infer_kwargs["ref_audio"] = str(args.ref_audio)
                    if args.ref_text:
                        infer_kwargs["ref_text"] = args.ref_text
                elif voice_profile is not None:
                    infer_kwargs["voice"] = voice_profile

                audio_data = tts.infer(**infer_kwargs)
                tmp_wav = os.path.join(tmp_dir, f"s_{idx:03d}.wav")
                tts.save(audio_data, tmp_wav)
                wav, sr = sf.read(tmp_wav, dtype="float32")
                if wav.ndim > 1:
                    wav = np.mean(wav, axis=1)
                if sr != TARGET_SR:
                    wav = soxr.resample(wav, sr, TARGET_SR).astype(np.float32)

                wav = trim_silence(wav, TARGET_SR)
                sent_dur = len(wav) / float(TARGET_SR)
                sent_words = align_sentence_words(tokens, wav, TARGET_SR, timeline_sec)
                all_words.extend(sent_words)
                sentences_meta.append({
                    "index": len(sentences_meta),
                    "start": round(timeline_sec, 3),
                    "end": round(timeline_sec + sent_dur, 3),
                })

                wav_chunks.append(wav)
                timeline_sec += sent_dur

                if idx < len(sentences_raw) - 1:
                    pause_sec = 0.48 if re.search(r"[?!…]$", raw_sent.strip()) else 0.38
                    wav_chunks.append(np.zeros(int(pause_sec * TARGET_SR), dtype=np.float32))
                    timeline_sec += pause_sec

        if not wav_chunks:
            raise RuntimeError("VieNeu-TTS không tạo được đoạn âm thanh nào.")

        full_wav = np.concatenate(wav_chunks)
        peak = float(np.max(np.abs(full_wav)))
        if peak > 0.96:
            full_wav = full_wav * (0.94 / peak)

        args.output.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(args.output), full_wav, TARGET_SR, subtype="PCM_16")

        if args.words_output:
            args.words_output.parent.mkdir(parents=True, exist_ok=True)
            args.words_output.write_text(
                json.dumps({
                    "provider": "vieneu-tts",
                    "voiceId": "voice-clone" if use_clone else (chosen_id or "default"),
                    "sampleRate": TARGET_SR,
                    "generatedAt": __import__("datetime").datetime.now().isoformat(),
                    "sentences": sentences_meta,
                    "words": all_words,
                }, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )

        print(json.dumps({
            "status": "ok",
            "provider": "vieneu-tts",
            "voiceId": "voice-clone" if use_clone else (chosen_id or "default"),
            "output": str(args.output.resolve()),
            "wordsCount": len(all_words),
            "sentencesCount": len(sentences_meta),
            "durationSec": round(len(full_wav) / float(TARGET_SR), 3),
        }, ensure_ascii=False))
    finally:
        if hasattr(tts, "close"):
            try:
                tts.close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
