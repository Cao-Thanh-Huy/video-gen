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
from datetime import datetime
import gc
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


PAUSE_TAG_RE = re.compile(r"\[(?:ngắt|ngat|pause)\s*:?\s*(\d+(?:[.,]\d+)?)\s*s?\]", re.IGNORECASE)
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.?!…])\s+")


def split_segments_with_pauses(text: str):
    """Tách văn bản theo dòng, dấu câu kết thúc (. ? ! … ...) và thẻ [ngắt Xs]."""
    lines = [s.strip() for s in re.split(r"\r?\n+", text or "") if s.strip()]
    segments = []
    for line in lines:
        parts = PAUSE_TAG_RE.split(line)
        # parts xen kẽ: [text0, pause0, text1, pause1, ...]
        for idx in range(0, len(parts), 2):
            chunk = parts[idx].strip()
            tag_pause = None
            if idx + 1 < len(parts) and parts[idx + 1] is not None:
                try:
                    tag_pause = max(0.15, min(3.0, float(parts[idx + 1].replace(",", "."))))
                except ValueError:
                    tag_pause = None
            if not chunk:
                if tag_pause is not None and segments:
                    prev_txt, prev_p = segments[-1]
                    segments[-1] = (prev_txt, max(prev_p or 0.0, tag_pause))
                continue
            sub_sents = [p.strip() for p in SENTENCE_SPLIT_RE.split(chunk) if p.strip()]
            for s_i, s in enumerate(sub_sents):
                segments.append((s, tag_pause if s_i == len(sub_sents) - 1 else None))
    return segments


VI_DIGITS = ("không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín")

VI_TERMS = (
    (re.compile(r"\bMT5\b", re.IGNORECASE), "mờ tê năm"),
    (re.compile(r"\bMT4\b", re.IGNORECASE), "mờ tê bốn"),
    (re.compile(r"\bBot\b", re.IGNORECASE), "bót"),
    (re.compile(r"\bVPS\b", re.IGNORECASE), "vê pê ét"),
    (re.compile(r"\b(?:BTCUSDT?|Bitcoin)\b", re.IGNORECASE), "Bít coi"),
    (re.compile(r"\bXAUUSD\b", re.IGNORECASE), "Vàng"),
    (re.compile(r"\bUSDJPY\b", re.IGNORECASE), "Đô Yên"),
    (re.compile(r"\bEURUSD\b", re.IGNORECASE), "Ơ Đô"),
    (re.compile(r"\bGBPUSD\b", re.IGNORECASE), "Bảng Đô"),
    (re.compile(r"\bETHUSDT?\b", re.IGNORECASE), "Ê Tê Hát"),
    (re.compile(r"\bpips?\b", re.IGNORECASE), "píp"),
    (re.compile(r"\blots?\b", re.IGNORECASE), "lót"),
    (re.compile(r"\bSL\b", re.IGNORECASE), "ét eo"),
    (re.compile(r"\bTP\b", re.IGNORECASE), "tê pê"),
    (re.compile(r"\bMaxDD\b", re.IGNORECASE), "mắc đê đê"),
    (re.compile(r"\bWinrate\b", re.IGNORECASE), "tỷ lệ thắng"),
    (re.compile(r"\bfollow\b", re.IGNORECASE), "phô lâu"),
    (re.compile(r"\bsubscribe\b", re.IGNORECASE), "đăng ký"),
    (re.compile(r"\bFOMO\b", re.IGNORECASE), "phô mô"),
    (re.compile(r"\bM1\b"), "mờ một"),
    (re.compile(r"\bM5\b"), "mờ năm"),
    (re.compile(r"\bM15\b"), "mờ mười lăm"),
    (re.compile(r"\bM30\b"), "mờ ba mươi"),
    (re.compile(r"\bH1\b"), "hát một"),
    (re.compile(r"\bH4\b"), "hát bốn"),
    (re.compile(r"\bD1\b"), "đê một"),
    (re.compile(r"\bspread\b", re.IGNORECASE), "sờ rét"),
    (re.compile(r"\bdrawdown\b", re.IGNORECASE), "sụt giảm"),
    (re.compile(r"\bbreakout\b", re.IGNORECASE), "phá vỡ"),
    (re.compile(r"\bscalp\b", re.IGNORECASE), "sờ cáp"),
    (re.compile(r"\bstop\s*loss\b", re.IGNORECASE), "cắt lỗ"),
    (re.compile(r"\btake\s*profit\b", re.IGNORECASE), "chốt lời"),
)


def vi_int(n: int) -> str:
    n = max(0, int(n))
    if n < 10:
        return VI_DIGITS[n]
    if n < 100:
        t, o = divmod(n, 10)
        if t == 1:
            return "mười" if o == 0 else f"mười {'lăm' if o == 5 else VI_DIGITS[o]}"
        base = f"{VI_DIGITS[t]} mươi"
        if o == 0:
            return base
        return f"{base} { {1: 'mốt', 4: 'tư', 5: 'lăm'}.get(o, VI_DIGITS[o]) }"
    if n < 1000:
        h, rem = divmod(n, 100)
        head = f"{VI_DIGITS[h]} trăm"
        if rem == 0:
            return head
        return f"{head} lẻ {VI_DIGITS[rem]}" if rem < 10 else f"{head} {vi_int(rem)}"
    if n < 1_000_000:
        k, rem = divmod(n, 1000)
        head = f"{vi_int(k)} nghìn"
        if rem == 0:
            return head
        if rem < 10:
            return f"{head} không trăm lẻ {VI_DIGITS[rem]}"
        if rem < 100:
            return f"{head} không trăm {vi_int(rem)}"
        return f"{head} {vi_int(rem)}"
    return str(n)


def vi_num_str(raw: str) -> str:
    clean = raw.strip()
    if "," in clean:
        w_str, f_str = clean.split(",", 1)
    elif "." in clean:
        parts = clean.split(".")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and len(parts[0]) <= 3):
            return vi_int(int("".join(parts)))
        w_str, f_str = parts[0], parts[1]
    else:
        return vi_int(int(clean))
    w_word = vi_int(int(w_str or "0"))
    f_trim = f_str.rstrip("0")
    if not f_trim:
        return w_word
    return f"{w_word} phẩy {' '.join(VI_DIGITS[int(d)] for d in f_trim)}"


def normalize_vi_spoken(text: str) -> str:
    txt = PAUSE_TAG_RE.sub(" ", text or "")
    txt = re.sub(r"\*([^*]+)\*", r"\1", txt)
    txt = re.sub(r"\.{2,}|…", ".", txt)
    txt = re.sub(r"\bR:R\b", "e rờ trên e rờ", txt, flags=re.IGNORECASE)
    txt = re.sub(r"(?<!e\s)\bRờ\b", "e rờ", txt, flags=re.IGNORECASE)

    def _sign(s):
        return "dương " if s == "+" else ("âm " if s == "-" else "")

    txt = re.sub(
        r"(?<![\wÀ-ỹ])([+-])?(\d+(?:[.,]\d+)?)R\b",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} e rờ",
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(
        r"([+-])?\$(\d+(?:[.,]\d+)?)\b",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} đô",
        txt,
    )
    txt = re.sub(
        r"(?<![\wÀ-ỹ])([+-])?(\d+(?:[.,]\d+)?)\$",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} đô",
        txt,
    )
    txt = re.sub(
        r"(?<![\wÀ-ỹ])([+-])?(\d+(?:[.,]\d+)?)%",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} phần trăm",
        txt,
    )
    txt = re.sub(r"#0*(\d+)\b", lambda m: f"số {vi_int(int(m.group(1)))}", txt)
    txt = re.sub(r"\bsố\s+số\b", "số", txt, flags=re.IGNORECASE)
    for pat, repl in VI_TERMS:
        txt = pat.sub(repl, txt)
    txt = re.sub(r"\b\d+(?:[.,]\d+)?\b", lambda m: vi_num_str(m.group(0)), txt)
    txt = re.sub(r"\b(âm|dương)\s+\1\b", r"\1", txt, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", txt).strip()


def parse_sentence_tokens(sentence: str):
    """Tách từ giữ nguyên dấu câu và định dạng *nhấn mạnh* tương thích captions.mjs"""
    stripped = PAUSE_TAG_RE.sub(" ", sentence.strip())
    # Chuyển *cụm nhiều từ* thành từng từ *cụm* *nhiều* *từ*
    def _expand(m):
        parts = [w for w in m.group(1).strip().split() if w]
        return " ".join(f"*{w}*" for w in parts)

    norm = re.sub(r"\*([^*]+)\*", _expand, stripped)
    tokens = []
    for tok in norm.split():
        starred = bool(re.match(r"^\*.+\*[,.;:?!…]?$", tok))
        core = re.sub(r"^\*|\*(?=[,.;:?!…]*$)", "", tok)
        if not core:
            continue
        has_clause_punct = bool(re.search(r"[,;:–—-]$", core))
        has_end_punct = bool(re.search(r"[.?!…]$", core))
        spoken_core = normalize_vi_spoken(core)
        syllables = max(1, len(VOWELS_RE.findall(spoken_core)))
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
    return normalize_vi_spoken(sentence)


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
    head = max(0, int(active[0]) - int(0.065 * sr))
    tail = min(len(wav), int(active[-1]) + int(0.085 * sr))
    return wav[head:tail]


def find_internal_pauses(rms, hop_sec: float, min_pause_sec: float = 0.065):
    """Tìm các khoảng lặng tự nhiên bên trong câu (phù hợp vị trí dấu phẩy)"""
    thresh = max(0.006, float(rms.max()) * 0.08)
    n = len(rms)
    min_frames = max(2, int(min_pause_sec / hop_sec))
    pauses = []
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
    def tok_w(tok):
        return tok["syllables"] + (0.14 if tok["starred"] else 0.0) + (0.18 if (tok["clause_end"] or tok["end_punct"]) else 0.0)

    clause_bounds = [0.0]
    if len(clauses) > 1:
        total_w = sum(tok_w(tok) for c in clauses for tok in c)
        pauses = find_internal_pauses(rms, hop_sec)
        cum_w = 0.0
        for c_idx in range(len(clauses) - 1):
            cum_w += sum(tok_w(tok) for tok in clauses[c_idx])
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

        weights = [tok_w(tok) for tok in clause]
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


def resolve_voice(tts, requested: str | None):
    presets = list(tts.list_preset_voices() or [])
    if not presets:
        return None, None

    req = (requested or "hải đăng").strip().lower()
    chosen_id = next((vid for _, vid in presets if vid.lower() == req), None)
    if not chosen_id:
        chosen_id = next((vid for desc, vid in presets if req in vid.lower() or req in desc.lower()), presets[0][1])

    voice_profile = chosen_id
    if hasattr(tts, "get_preset_voice"):
        try:
            voice_profile = tts.get_preset_voice(chosen_id) or chosen_id
        except Exception:
            voice_profile = chosen_id
    return chosen_id, voice_profile


def apply_os_priority(level: str) -> None:
    if not level or level == "normal":
        return
    try:
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.windll.kernel32
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            k32.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            k32.SetPriorityClass(k32.GetCurrentProcess(), 0x40 if level == "idle" else 0x4000)
        elif hasattr(os, "nice"):
            os.nice(15 if level == "idle" else 8)
    except Exception:
        pass


def main():
    parser = argparse.ArgumentParser(description="Tổng hợp giọng đọc Tiếng Việt Podcast bằng VieNeu-TTS")
    parser.add_argument("--zones-file", type=Path, help="JSON phân vùng zones để chèn nhịp nghỉ giữa các zone")
    parser.add_argument("--output", type=Path, help="Đường dẫn file WAV đầu ra (48kHz PCM_16)")
    parser.add_argument("--words-output", type=Path, help="Đường dẫn file words.json đầu ra")
    parser.add_argument("--voice", help="Mã giọng hoặc alias (vd: nam-tram, ke-chuyen, NgocHuyen...)")
    parser.add_argument("--ref-audio", type=Path, help="File audio mẫu 3-8 giây nếu muốn Clone Voice")
    parser.add_argument("--ref-text", help="Nội dung chữ của file audio mẫu")
    parser.add_argument("--list-voices", action="store_true", help="Liệt kê danh sách giọng preset khả dụng")
    parser.add_argument("--threads", type=int, default=0, help="Số luồng CPU ONNX intra-op (0 = mặc định)")
    parser.add_argument("--low-ram", action="store_true", help="Tắt ONNX cpu_mem_arena & mem_pattern để giảm ~630MB RAM đỉnh")
    parser.add_argument("--priority", choices=["idle", "below-normal", "normal"], default="normal", help="Độ ưu tiên tiến trình OS")
    args = parser.parse_args()

    apply_os_priority(args.priority)

    req_threads = max(0, int(args.threads or 0))
    if req_threads > 0:
        os.environ["OMP_NUM_THREADS"] = str(req_threads)
        os.environ["MKL_NUM_THREADS"] = str(req_threads)

    try:
        if args.low_ram:
            import onnxruntime as ort
            _orig_session_options = ort.SessionOptions
            def _low_mem_session_options(*a, **kw):
                so = _orig_session_options(*a, **kw)
                so.enable_cpu_mem_arena = False
                so.enable_mem_pattern = False
                return so
            ort.SessionOptions = _low_mem_session_options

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
    tts = Vieneu(threads=req_threads)
    if args.low_ram:
        gc.collect()
    try:
        if args.list_voices:
            presets = [{"id": vid, "description": desc} for desc, vid in (tts.list_preset_voices() or [])]
            print(json.dumps({"status": "ok", "voices": presets}, ensure_ascii=False, indent=2))
            return

        if not args.output:
            raise ValueError("Thiếu tham số --output")

        if not (args.zones_file and args.zones_file.is_file()):
            raise ValueError("Thiếu file kịch bản hợp lệ (--zones-file).")

        segments_plan = []
        zones_payload = json.loads(args.zones_file.read_text(encoding="utf-8"))
        for z_idx, z_item in enumerate(zones_payload):
            z_lines = z_item.get("lines") if isinstance(z_item, dict) else z_item
            joined = "\n".join(str(x).strip() for x in (z_lines or []) if str(x).strip())
            for seg_text, seg_pause in split_segments_with_pauses(joined):
                segments_plan.append({
                    "text": seg_text,
                    "explicit_pause": seg_pause,
                    "zone_index": int(z_item.get("index", z_idx)) if isinstance(z_item, dict) else z_idx,
                })

        if not segments_plan:
            raise ValueError("Kịch bản lời thoại trống (--zones-file).")

        import inspect
        try:
            infer_sig = inspect.signature(tts.infer).parameters
            supports_silence_p = "silence_p" in infer_sig
        except Exception:
            supports_silence_p = False

        chosen_id, voice_profile = resolve_voice(tts, args.voice)
        wav_chunks = []
        all_words = []
        sentences_meta = []
        timeline_sec = 0.0

        use_clone = bool(args.ref_audio and args.ref_audio.is_file())
        with tempfile.TemporaryDirectory(prefix="vieneu-chunks-") as tmp_dir:
            for idx, item in enumerate(segments_plan):
                raw_sent = item["text"]
                spoken = clean_spoken_text(raw_sent)
                if not spoken:
                    continue
                tokens = parse_sentence_tokens(raw_sent)

                infer_kwargs = {"text": spoken}
                if supports_silence_p:
                    infer_kwargs["silence_p"] = 0.25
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
                meta_entry = {
                    "index": len(sentences_meta),
                    "start": round(timeline_sec, 3),
                    "end": round(timeline_sec + sent_dur, 3),
                }
                if item["zone_index"] is not None:
                    meta_entry["zoneIndex"] = item["zone_index"]
                sentences_meta.append(meta_entry)

                wav_chunks.append(wav)
                timeline_sec += sent_dur

                if idx < len(segments_plan) - 1:
                    next_zone = segments_plan[idx + 1]["zone_index"]
                    cur_zone = item["zone_index"]
                    is_zone_change = (cur_zone is not None and next_zone is not None and next_zone != cur_zone)
                    stripped_tail = raw_sent.strip()
                    if item["explicit_pause"] is not None:
                        pause_sec = item["explicit_pause"]
                    elif is_zone_change:
                        pause_sec = 0.68
                    elif re.search(r"(?:\.\.\.|[?!…])$", stripped_tail):
                        pause_sec = 0.42
                    else:
                        pause_sec = 0.32
                    wav_chunks.append(np.zeros(int(pause_sec * TARGET_SR), dtype=np.float32))
                    timeline_sec += pause_sec

        if not wav_chunks:
            raise RuntimeError("VieNeu-TTS không tạo được đoạn âm thanh nào.")

        if args.low_ram:
            gc.collect()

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
                    "generatedAt": datetime.now().isoformat(),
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
            "threads": req_threads,
            "lowRam": bool(args.low_ram),
            "priority": args.priority,
        }, ensure_ascii=False))
    finally:
        if hasattr(tts, "close"):
            try:
                tts.close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
