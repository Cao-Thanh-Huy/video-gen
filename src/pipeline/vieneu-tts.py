#!/usr/bin/env python3
"""
Adapter VieNeu-TTS Tiếng Việt chạy Local CPU (ONNX FP32 48kHz — 100% Free & Offline).
Hỗ trợ:
  - Chuẩn hóa song ngữ tự nhiên Việt-Anh tương thích VieNeu v3 Turbo (sea-g2p)
  - Bộ kiểm duyệt độ mượt tự động (Fluency & Prosody Guard): phát hiện ngắt quãng
    bất thường giữa cụm liền mạch (như MT5, ETH, số thập phân) và tự tổng hợp lại
  - Trim & fade cosine êm mép câu + căn khoảng nghỉ tổng chuẩn xác, không bị khựng cục
  - Phân bổ & căn mốc từng từ (Word Timestamps) dựa trên RMS Envelope 10ms + ngắt dấu phẩy
  - Lưu ý CPU Intel thế hệ 10 (i5-10500): KHÔNG bật precision="int8" (yêu cầu AVX-VNNI)
"""
import argparse
from datetime import datetime
import gc
import hashlib
import inspect
import json
import os
import re
import shutil
import subprocess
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

# Cấu hình lấy mẫu mặc định tối ưu cho giọng kể chuyện / phim tài liệu tài chính tự nhiên, có ngữ điệu lên xuống
PRIMARY_SAMPLING = {
    "temperature": 0.68,
    "top_k": 24,
    "top_p": 0.92,
    "repetition_penalty": 1.14,
}
RETRY_SAMPLING_SCHEDULE = (
    {"temperature": 0.60, "top_k": 20, "top_p": 0.90, "repetition_penalty": 1.12},
    {"temperature": 0.74, "top_k": 26, "top_p": 0.94, "repetition_penalty": 1.15},
    {"temperature": 0.52, "top_k": 16, "top_p": 0.88, "repetition_penalty": 1.10},
)
FLUENCY_ACCEPT_PENALTY = 14.0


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

# Chỉ ghi đè các thuật ngữ tài chính/trading mà sea-g2p đọc sai hoặc cần thống nhất kiểu Việt.
# Các tên riêng/thuật ngữ Anh phổ biến (CEO, Nvidia, Jensen Huang, Bitcoin, Crypto, Fed,
# VPS, FOMO, follow, spread, scalp, bot, pip, lot) để sea-g2p đọc song ngữ tự nhiên.
VI_TERMS = (
    (re.compile(r"\bMT5\b", re.IGNORECASE), "mờ tê năm"),
    (re.compile(r"\bMT4\b", re.IGNORECASE), "mờ tê bốn"),
    (re.compile(r"\bBot\b", re.IGNORECASE), "bot"),
    (re.compile(r"\b(?:BTCUSDT?|BTC)\b", re.IGNORECASE), "Bitcoin"),
    (re.compile(r"\bXAUUSD\b", re.IGNORECASE), "Vàng"),
    (re.compile(r"\bGOLDmicro\b", re.IGNORECASE), "Vàng"),
    (re.compile(r"\bSGold\b", re.IGNORECASE), "Vàng"),
    (re.compile(r"\bDXY\b"), "đê ích y"),
    (re.compile(r"\bNFP\b"), "en ép pê"),
    (re.compile(r"\bXM\b"), "ích em"),
    (re.compile(r"\bcopytrade\b", re.IGNORECASE), "copy trade"),
    (re.compile(r"\bUSDJPY\b", re.IGNORECASE), "Đô Yên"),
    (re.compile(r"\bEURUSD\b", re.IGNORECASE), "Ơ Đô"),
    (re.compile(r"\bGBPUSD\b", re.IGNORECASE), "Bảng Đô"),
    (re.compile(r"\b(?:ETHUSDT?|ETH)\b", re.IGNORECASE), "e tê hát"),
    (re.compile(r"\b(lỗ|lãi|tổng|mức|chuỗi|chặng|âm|dương)\s+R\b"), r"\1 rờ"),
    (re.compile(r"\bUS500Cash\b", re.IGNORECASE), "u ét năm trăm"),
    (re.compile(r"\bUS500\b", re.IGNORECASE), "u ét năm trăm"),
    (re.compile(r"\bS&P\s*500\b", re.IGNORECASE), "ét en pi năm trăm"),
    (re.compile(r"\bCPI\b"), "xê pê i"),
    (re.compile(r"\bBOJ\b"), "Bê Ô Giây"),
    (re.compile(r"\bFOMC\b"), "<en>F O M C</en>"),
    (re.compile(r"\bpips\b", re.IGNORECASE), "pip"),
    (re.compile(r"\blots\b", re.IGNORECASE), "lot"),
    (re.compile(r"\bSL\b"), "ét eo"),
    (re.compile(r"\bTP\b"), "tê pê"),
    (re.compile(r"\bMaxDD\b", re.IGNORECASE), "mắc đê đê"),
    (re.compile(r"\bWinrate\b", re.IGNORECASE), "tỷ lệ thắng"),
    (re.compile(r"\bsubscribe\b", re.IGNORECASE), "đăng ký"),
    (re.compile(r"\bS5\b"), "ét năm"),
    (re.compile(r"\bM1\b"), "mờ một"),
    (re.compile(r"\bM5\b"), "mờ năm"),
    (re.compile(r"\bM15\b"), "mờ mười lăm"),
    (re.compile(r"\bM30\b"), "mờ ba mươi"),
    (re.compile(r"\bH1\b"), "hát một"),
    (re.compile(r"\bH4\b"), "hát bốn"),
    (re.compile(r"\bD1\b"), "đê một"),
    (re.compile(r"\bdrawdown\b", re.IGNORECASE), "sụt giảm"),
    (re.compile(r"\bbreakout\b", re.IGNORECASE), "phá vỡ"),
    (re.compile(r"\bstop\s*loss\b", re.IGNORECASE), "cắt lỗ"),
    (re.compile(r"\btake\s*profit\b", re.IGNORECASE), "chốt lời"),
)

# Các cụm liền mạch tuyệt đối không được ngắt hơi ở giữa
PROTECTED_SPOKEN_PATTERNS = (
    re.compile(r"\bmờ tê năm\b", re.IGNORECASE),
    re.compile(r"\bmờ tê bốn\b", re.IGNORECASE),
    re.compile(r"\be tê hát\b", re.IGNORECASE),
    re.compile(r"\bBê Ô Giây\b", re.IGNORECASE),
    re.compile(r"\bxê pê i\b", re.IGNORECASE),
    re.compile(r"\bđê ích y\b", re.IGNORECASE),
    re.compile(r"\ben ép pê\b", re.IGNORECASE),
    re.compile(r"\bu ét năm trăm\b", re.IGNORECASE),
    re.compile(r"\bét en pi năm trăm\b", re.IGNORECASE),
    re.compile(r"\btê pê\b", re.IGNORECASE),
    re.compile(r"\bét eo\b", re.IGNORECASE),
    re.compile(r"\bmắc đê đê\b", re.IGNORECASE),
    re.compile(r"\b(?:ét năm|mờ một|mờ năm|mờ mười lăm|mờ ba mươi|hát một|hát bốn|đê một)\b", re.IGNORECASE),
    re.compile(r"\b(?:Đô Yên|Ơ Đô|Bảng Đô)\b", re.IGNORECASE),
    re.compile(r"\b(?:cắt lỗ|chốt lời|phần trăm)\b", re.IGNORECASE),
    re.compile(r"\bphẩy\s+(?:\S+\s+){1,3}(?:đô|rờ|phần trăm)\b", re.IGNORECASE),
)

SPECIAL_SYLLABLES = {
    "nvidia": 4,
    "ethereum": 4,
    "bitcoin": 2,
    "crypto": 2,
    "jensen": 2,
    "huang": 1,
    "bot": 1,
    "pip": 1,
    "lot": 1,
    "fed": 1,
    "fomo": 2,
    "follow": 2,
    "spread": 1,
    "scalp": 1,
}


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
    if n < 1_000_000_000:
        m, rem = divmod(n, 1_000_000)
        head = f"{vi_int(m)} triệu"
        if rem == 0:
            return head
        return f"{head} {vi_int(rem)}"
    return str(n)


def vi_frac_str(f_trim: str) -> str:
    """Đọc phần thập phân tự nhiên kiểu Tiếng Việt (85 -> tám lăm, 55 -> năm lăm, 44 -> bốn tư)."""
    if len(f_trim) == 2:
        d0, d1 = int(f_trim[0]), int(f_trim[1])
        if d0 == 0:
            return f"không {VI_DIGITS[d1]}"
        if d1 == 5:
            return f"{VI_DIGITS[d0]} lăm"
        if d0 == 4 and d1 == 4:
            return "bốn tư"
        return f"{VI_DIGITS[d0]} {VI_DIGITS[d1]}"
    return " ".join(VI_DIGITS[int(d)] for d in f_trim)


def _is_thousands_grouped(parts) -> bool:
    if len(parts) < 2:
        return False
    if not (1 <= len(parts[0]) <= 3) or parts[0].startswith("0"):
        return False
    return all(len(p) == 3 and p.isdigit() for p in parts[1:])


def vi_num_str(raw: str) -> str:
    clean = raw.strip()
    if "," in clean and "." in clean:
        if clean.rfind(",") > clean.rfind("."):
            # Định dạng VN/EU: 1.810,68
            w_str, f_str = clean.rsplit(",", 1)
            w_str = w_str.replace(".", "")
        else:
            # Định dạng US: 1,000.02
            w_str, f_str = clean.rsplit(".", 1)
            w_str = w_str.replace(",", "")
    elif "," in clean:
        parts = clean.split(",")
        if _is_thousands_grouped(parts):
            return vi_int(int("".join(parts)))
        w_str, f_str = parts[0], parts[1]
    elif "." in clean:
        parts = clean.split(".")
        if _is_thousands_grouped(parts):
            return vi_int(int("".join(parts)))
        w_str, f_str = parts[0], parts[1]
    else:
        return vi_int(int(clean))

    w_word = vi_int(int(w_str or "0"))
    f_trim = f_str.rstrip("0")
    if not f_trim:
        return w_word
    return f"{w_word} phẩy {vi_frac_str(f_trim)}"


NUM_TOKEN_RE = r"\d+(?:[.,]\d+)*"


def normalize_vi_spoken(text: str) -> str:
    txt = PAUSE_TAG_RE.sub(" ", text or "")
    txt = re.sub(r"\*([^*]+)\*", r"\1", txt)
    txt = re.sub(r"\.{2,}|…", ".", txt)
    txt = re.sub(r"\bR:R\b", "rờ trên rờ", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\bRờ\b", "rờ", txt, flags=re.IGNORECASE)

    def _sign(s):
        return "dương " if s == "+" else ("âm " if s == "-" else "")

    txt = re.sub(
        rf"(?<![\wÀ-ỹ])([+-])?({NUM_TOKEN_RE})R\b",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} rờ",
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(
        rf"([+-])?\$({NUM_TOKEN_RE})\b",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} đô",
        txt,
    )
    txt = re.sub(
        rf"(?<![\wÀ-ỹ])([+-])?({NUM_TOKEN_RE})\$",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} đô",
        txt,
    )
    txt = re.sub(
        rf"(?<![\wÀ-ỹ])([+-])?({NUM_TOKEN_RE})%",
        lambda m: f"{_sign(m.group(1))}{vi_num_str(m.group(2))} phần trăm",
        txt,
    )
    txt = re.sub(r"#0*(\d+)\b", lambda m: f"số {vi_int(int(m.group(1)))}", txt)
    txt = re.sub(r"\bsố\s+số\b", "số", txt, flags=re.IGNORECASE)
    for pat, repl in VI_TERMS:
        txt = pat.sub(repl, txt)
    txt = re.sub(rf"\b{NUM_TOKEN_RE}\b", lambda m: vi_num_str(m.group(0)), txt)
    txt = re.sub(r"\b(âm|dương)\s+\1\b", r"\1", txt, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", txt).strip()


def estimate_word_syllables(word: str) -> int:
    clean = re.sub(r"</?en>", "", word or "", flags=re.IGNORECASE)
    clean = re.sub(r"[^0-9A-Za-zÀ-ỹ]", "", clean)
    if not clean:
        return 0
    low = clean.lower()
    if low in SPECIAL_SYLLABLES:
        return SPECIAL_SYLLABLES[low]
    # Chữ viết tắt tiếng Anh đọc từng chữ cái (CEO, VPS, CPI, NFP, NVDA...)
    if clean.isascii() and clean.isupper() and 2 <= len(clean) <= 5:
        return len(clean)
    return max(1, len(VOWELS_RE.findall(clean)))


def estimate_spoken_syllables(spoken_text: str) -> int:
    clean = re.sub(r"</?en>", " ", spoken_text or "", flags=re.IGNORECASE)
    total = sum(estimate_word_syllables(w) for w in clean.split())
    return max(1, total)


def parse_sentence_tokens(sentence: str):
    """Tách từ giữ nguyên dấu câu và định dạng *nhấn mạnh* tương thích captions.mjs"""
    stripped = PAUSE_TAG_RE.sub(" ", sentence.strip())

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
        syllables = estimate_spoken_syllables(spoken_core)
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


def measure_edge_silence_sec(wav, sr: int, thresh_db: float = -45.0):
    """Đo khoảng lặng tự nhiên ở đầu & đuôi câu (giây) trên envelope 10ms."""
    import numpy as np

    if len(wav) == 0:
        return 0.0, 0.0
    hop = max(1, int(sr * 0.01))
    n_win = len(wav) // hop
    if n_win == 0:
        return len(wav) / float(sr), 0.0
    env = np.abs(wav[: n_win * hop]).reshape(n_win, hop).mean(axis=1)
    thr = 10.0 ** (thresh_db / 20.0)
    above = np.flatnonzero(env > thr)
    if above.size == 0:
        return len(wav) / float(sr), 0.0
    lead_sec = (int(above[0]) * hop) / float(sr)
    tail_sec = (len(wav) - (int(above[-1]) + 1) * hop) / float(sr)
    return lead_sec, tail_sec


def trim_and_fade_speech(wav, sr: int, lead_keep_sec: float = 0.035, tail_keep_sec: float = 0.060, fade_sec: float = 0.018):
    """Cắt nhẹ khoảng lặng dư hai đầu theo RMS -45dB và áp fade cosine êm, tránh click/cắt phụ âm cuối."""
    import numpy as np

    wav = np.asarray(wav, dtype=np.float32).reshape(-1)
    if wav.size == 0:
        return wav
    rms, hop_sec = compute_rms_envelope(wav, sr, 0.01)
    peak = float(rms.max()) if rms.size else 0.0
    if peak <= 1e-6:
        return wav
    thr = max(0.0025, peak * 0.012)
    active = np.flatnonzero(rms > thr)
    if active.size == 0:
        return wav
    hop = max(1, int(sr * hop_sec))
    start_sample = max(0, int(active[0]) * hop - int(lead_keep_sec * sr))
    end_sample = min(len(wav), (int(active[-1]) + 1) * hop + int(tail_keep_sec * sr))
    out = np.array(wav[start_sample:end_sample], dtype=np.float32, copy=True)

    fade_n = min(int(fade_sec * sr), out.size // 4)
    if fade_n > 1:
        ramp = (0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, fade_n))).astype(np.float32)
        out[:fade_n] *= ramp
        out[-fade_n:] *= ramp[::-1]
    return out


def trim_silence(wav, sr: int):
    """Giữ alias tương thích ngược, sử dụng trim_and_fade_speech êm hơn."""
    return trim_and_fade_speech(wav, sr)


def _spoken_structure(spoken: str):
    """Phân tích vị trí (0..1) các dấu ngắt vế dự kiến và các cụm liền mạch cần bảo vệ."""
    plain = re.sub(r"</?en>", " ", spoken or "", flags=re.IGNORECASE)
    plain = re.sub(r"\s+", " ", plain).strip()
    if not plain:
        return 1, [], []

    # Lập danh sách (start_char, end_char, word_text, syllables, is_clause_end)
    words = []
    cum = 0
    for m in re.finditer(r"\S+", plain):
        w = m.group(0)
        syl = estimate_word_syllables(w)
        is_clause = bool(re.search(r"[,;:–—]$", w))
        words.append((m.start(), m.end(), w, syl, cum, cum + syl, is_clause))
        cum += syl

    total_syl = max(1, cum)
    expected_pauses = [
        w_end_syl / float(total_syl)
        for (_, _, _, _, _, w_end_syl, is_clause) in words[:-1]
        if is_clause
    ]

    protected_spans = []
    for pat in PROTECTED_SPOKEN_PATTERNS:
        for m in pat.finditer(plain):
            # Tìm khoảng âm tiết tương ứng với cụm bảo vệ
            m_s, m_e = m.start(), m.end()
            hit_words = [w for w in words if w[1] > m_s and w[0] < m_e]
            if len(hit_words) >= 2:
                span_s = hit_words[0][4]
                span_e = hit_words[-1][5]
                # Thu hẹp nhẹ 0.35 âm tiết ở 2 mép để không phạt nhầm dấu phẩy NGAY SAU cụm (vd: "mờ tê năm,")
                inner_s = (span_s + 0.35) / float(total_syl)
                inner_e = (span_e - 0.35) / float(total_syl)
                if inner_e > inner_s:
                    protected_spans.append((inner_s, inner_e, m.group(0)))

    return total_syl, expected_pauses, protected_spans


def score_tts_fluency(wav, sr: int, spoken: str):
    """
    Chấm điểm độ mượt (càng thấp càng tốt; 0 = hoàn hảo).
    Phát hiện:
      - Ngắt hơi giữa cụm liền mạch (MT5 'mờ tê - năm', ETH, số thập phân + đơn vị)
      - Khoảng khựng dài (>=0.18s) ở nơi không có dấu phẩy
      - Nhịp đọc đứt đoạn nhiều khoảng khựng nhỏ
      - Tốc độ đọc bất thường (nuốt từ cuối hoặc kéo dài/ảo giác)
    """
    import numpy as np

    total_syl, expected_pauses, protected_spans = _spoken_structure(spoken)
    rms, hop_sec = compute_rms_envelope(wav, sr, 0.01)
    peak = float(rms.max()) if rms.size else 0.0
    if peak <= 1e-5 or len(rms) < 12:
        return {
            "penalty": 999.0,
            "protectedBreaks": 0,
            "unexpectedLongPauses": 0,
            "mediumStutters": 0,
            "minorGaps": 0,
            "maxUnexpectedPauseSec": 0.0,
            "speechDurSec": 0.0,
            "secPerSyl": 0.0,
            "pauses": [],
        }

    # Xác định thân câu có tiếng nói
    body_thr = max(0.003, peak * 0.015)
    active = np.flatnonzero(rms > body_thr)
    if active.size == 0:
        return {
            "penalty": 999.0,
            "protectedBreaks": 0,
            "unexpectedLongPauses": 0,
            "mediumStutters": 0,
            "minorGaps": 0,
            "maxUnexpectedPauseSec": 0.0,
            "speechDurSec": 0.0,
            "secPerSyl": 0.0,
            "pauses": [],
        }

    a = int(active[0])
    b = int(active[-1]) + 1
    body_frames = max(1, b - a)
    speech_dur = body_frames * hop_sec

    pause_thr = max(0.0045, peak * 0.06)
    internal_pauses = []
    i = a + 3
    limit = b - 3
    while i < limit:
        if rms[i] <= pause_thr:
            j = i
            while j < limit and rms[j] <= pause_thr:
                j += 1
            if (j - i) >= 8:  # >= 80ms
                mid_f = (i + j) * 0.5
                frac = (mid_f - a) / float(body_frames)
                dur_s = (j - i) * hop_sec
                internal_pauses.append((frac, dur_s))
            i = j
        else:
            i += 1

    # Khớp khoảng lặng tự nhiên với các vị trí dấu phẩy dự kiến (1-1 greedy gần nhất)
    matched_pause_indices = set()
    matched_comma_durs = 0.0
    for exp_frac in expected_pauses:
        best_idx = None
        best_dist = 0.16
        for p_idx, (p_frac, p_dur) in enumerate(internal_pauses):
            if p_idx in matched_pause_indices or p_dur < 0.12:
                continue
            dist = abs(p_frac - exp_frac)
            if dist < best_dist:
                best_dist = dist
                best_idx = p_idx
        if best_idx is not None:
            matched_pause_indices.add(best_idx)
            matched_comma_durs += internal_pauses[best_idx][1]

    penalty = 0.0
    protected_breaks = 0
    unexpected_long = 0
    medium_stutters = 0
    minor_gaps = 0
    max_unexpected_pause = 0.0

    for p_idx, (p_frac, p_dur) in enumerate(internal_pauses):
        if p_idx in matched_pause_indices:
            if p_dur > 0.68:
                penalty += 15.0
            continue

        in_protected = any(s_f <= p_frac <= e_f for (s_f, e_f, _) in protected_spans)
        if in_protected and p_dur >= 0.11:
            protected_breaks += 1
            penalty += 100.0 + p_dur * 50.0
            max_unexpected_pause = max(max_unexpected_pause, p_dur)
        elif p_dur >= 0.18:
            unexpected_long += 1
            penalty += 45.0 + p_dur * 30.0
            max_unexpected_pause = max(max_unexpected_pause, p_dur)
        elif p_dur >= 0.12:
            medium_stutters += 1
            penalty += 16.0
            max_unexpected_pause = max(max_unexpected_pause, p_dur)
        else:
            minor_gaps += 1

    allowed_minor = max(2, total_syl // 9)
    if minor_gaps > allowed_minor:
        penalty += (minor_gaps - allowed_minor) * 6.0

    pure_speech = max(0.05, speech_dur - matched_comma_durs)
    sec_per_syl = pure_speech / float(total_syl)
    if total_syl >= 6:
        if sec_per_syl < 0.135:
            penalty += 60.0
        elif sec_per_syl > 0.270:
            penalty += 45.0

    return {
        "penalty": round(penalty, 2),
        "protectedBreaks": protected_breaks,
        "unexpectedLongPauses": unexpected_long,
        "mediumStutters": medium_stutters,
        "minorGaps": minor_gaps,
        "maxUnexpectedPauseSec": round(max_unexpected_pause, 3),
        "speechDurSec": round(speech_dur, 3),
        "secPerSyl": round(sec_per_syl, 3),
        "pauses": [(round(f, 3), round(d, 3)) for (f, d) in internal_pauses],
    }


def _seed_for_sentence(spoken: str, attempt: int) -> int:
    digest = hashlib.sha256(f"v7-fluent|{attempt}|{spoken}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") & 0x7FFFFFFF


def _audio_data_to_wav(tts, audio_data, tmp_dir: str, tag: str):
    import numpy as np
    import soundfile as sf
    import soxr

    if isinstance(audio_data, np.ndarray):
        wav = np.asarray(audio_data, dtype=np.float32)
        sr = int(getattr(tts, "sample_rate", TARGET_SR) or TARGET_SR)
    else:
        tmp_wav = os.path.join(tmp_dir, f"{tag}.wav")
        tts.save(audio_data, tmp_wav)
        wav, sr = sf.read(tmp_wav, dtype="float32")
    if wav.ndim > 1:
        wav = np.mean(wav, axis=1)
    if sr != TARGET_SR:
        wav = soxr.resample(wav, sr, TARGET_SR).astype(np.float32)
    return wav.astype(np.float32, copy=False)


def synthesize_fluent_sentence(
    tts,
    spoken: str,
    *,
    infer_sig_params,
    use_clone: bool,
    ref_audio,
    ref_text,
    voice_profile,
    tmp_dir: str,
    sent_idx: int,
    max_retries: int = 3,
):
    """Tổng hợp 1 câu kèm Fluency Guard: tự chạy lại nếu phát hiện ngắt quãng/khựng bất thường."""
    import numpy as np

    supports_sampling = all(k in infer_sig_params for k in ("temperature", "top_k", "top_p", "repetition_penalty"))
    supports_silence_p = "silence_p" in infer_sig_params

    schedule = [PRIMARY_SAMPLING] + list(RETRY_SAMPLING_SCHEDULE[: max(0, int(max_retries))])
    best_wav = None
    best_eval = None
    attempts_used = 0

    for attempt_i, sampling_cfg in enumerate(schedule):
        attempts_used = attempt_i + 1
        np.random.seed(_seed_for_sentence(spoken, attempt_i))

        infer_kwargs = {"text": spoken}
        if supports_silence_p:
            infer_kwargs["silence_p"] = 0.22
        if supports_sampling:
            infer_kwargs.update(sampling_cfg)
        if use_clone:
            infer_kwargs["ref_audio"] = str(ref_audio)
            if ref_text:
                infer_kwargs["ref_text"] = ref_text
        elif voice_profile is not None:
            infer_kwargs["voice"] = voice_profile

        audio_data = tts.infer(**infer_kwargs)
        raw_wav = _audio_data_to_wav(tts, audio_data, tmp_dir, f"s_{sent_idx:03d}_a{attempt_i}")
        wav = trim_and_fade_speech(raw_wav, TARGET_SR)
        ev = score_tts_fluency(wav, TARGET_SR, spoken)

        if best_eval is None or (
            ev["penalty"],
            ev["protectedBreaks"],
            ev["unexpectedLongPauses"],
            ev["maxUnexpectedPauseSec"],
        ) < (
            best_eval["penalty"],
            best_eval["protectedBreaks"],
            best_eval["unexpectedLongPauses"],
            best_eval["maxUnexpectedPauseSec"],
        ):
            best_wav = wav
            best_eval = ev

        if ev["penalty"] <= FLUENCY_ACCEPT_PENALTY and ev["protectedBreaks"] == 0 and ev["unexpectedLongPauses"] == 0:
            break

    return best_wav, best_eval, attempts_used


def find_internal_pauses(rms, hop_sec: float, min_pause_sec: float = 0.065):
    """Tìm các khoảng lặng tự nhiên bên trong câu (phù hợp vị trí dấu phẩy)"""
    thresh = max(0.006, float(rms.max()) * 0.08)
    n = len(rms)
    min_frames = max(2, int(min_pause_sec / hop_sec))
    pauses = []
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

    clauses = []
    cur = []
    for tok in tokens:
        cur.append(tok)
        if tok["clause_end"]:
            clauses.append(cur)
            cur = []
    if cur:
        clauses.append(cur)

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


def find_ffmpeg_bin() -> str | None:
    env_ff = os.environ.get("FFMPEG_PATH")
    if env_ff and Path(env_ff).is_file():
        return env_ff
    found = shutil.which("ffmpeg")
    if found:
        return found
    if sys.platform == "win32":
        local_app = os.environ.get("LOCALAPPDATA") or ""
        candidates = [
            Path(local_app) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe",
            Path("C:/ffmpeg/bin/ffmpeg.exe"),
            Path("C:/Program Files/ffmpeg/bin/ffmpeg.exe"),
        ]
        for c in candidates:
            if c.is_file():
                return str(c)
        pkg_root = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
        if pkg_root.is_dir():
            for hit in pkg_root.rglob("ffmpeg.exe"):
                if hit.is_file():
                    return str(hit)
    return None


def main():
    parser = argparse.ArgumentParser(description="Tổng hợp giọng đọc Tiếng Việt Podcast bằng VieNeu-TTS")
    parser.add_argument("--zones-file", type=Path, help="JSON phân vùng zones để chèn nhịp nghỉ giữa các zone")
    parser.add_argument("--output", type=Path, help="Đường dẫn file WAV đầu ra (48kHz PCM_16)")
    parser.add_argument("--words-output", type=Path, help="Đường dẫn file words.json đầu ra")
    parser.add_argument("--voice", help="Mã giọng hoặc alias (vd: Hải Đăng, Minh Đức, Ngọc Huyền...)")
    parser.add_argument("--ref-audio", type=Path, help="File audio mẫu 3-8 giây nếu muốn Clone Voice")
    parser.add_argument("--ref-text", help="Nội dung chữ của file audio mẫu")
    parser.add_argument("--list-voices", action="store_true", help="Liệt kê danh sách giọng preset khả dụng")
    parser.add_argument("--threads", type=int, default=0, help="Số luồng CPU ONNX intra-op (0 = mặc định)")
    parser.add_argument("--low-ram", action="store_true", help="Tắt ONNX cpu_mem_arena & mem_pattern để giảm ~630MB RAM đỉnh")
    parser.add_argument("--priority", choices=["idle", "below-normal", "normal"], default="normal", help="Độ ưu tiên tiến trình OS")
    parser.add_argument("--fluency-retries", type=int, default=3, help="Số lần tự tổng hợp lại tối đa khi phát hiện khựng/ngắt quãng (0 = tắt)")
    parser.add_argument("--speed", type=float, default=1.0, help="Tốc độ nhịp kể chuyện giữ nguyên cao độ qua FFmpeg atempo (mặc định 1.0x tự nhiên nguyên bản)")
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
        import soxr  # noqa: F401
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

        try:
            infer_sig_params = inspect.signature(tts.infer).parameters
        except Exception:
            infer_sig_params = {}

        chosen_id, voice_profile = resolve_voice(tts, args.voice)
        use_clone = bool(args.ref_audio and args.ref_audio.is_file())

        synthesized = []
        total_retries = 0
        max_unexpected_pause = 0.0

        with tempfile.TemporaryDirectory(prefix="vieneu-chunks-") as tmp_dir:
            for idx, item in enumerate(segments_plan):
                raw_sent = item["text"]
                spoken = clean_spoken_text(raw_sent)
                if not spoken:
                    continue
                tokens = parse_sentence_tokens(raw_sent)
                wav, ev, attempts_used = synthesize_fluent_sentence(
                    tts,
                    spoken,
                    infer_sig_params=infer_sig_params,
                    use_clone=use_clone,
                    ref_audio=args.ref_audio,
                    ref_text=args.ref_text,
                    voice_profile=voice_profile,
                    tmp_dir=tmp_dir,
                    sent_idx=idx,
                    max_retries=args.fluency_retries,
                )
                total_retries += max(0, attempts_used - 1)
                max_unexpected_pause = max(max_unexpected_pause, float(ev.get("maxUnexpectedPauseSec", 0.0)))
                lead_sil, tail_sil = measure_edge_silence_sec(wav, TARGET_SR)
                synthesized.append({
                    "item": item,
                    "raw_sent": raw_sent,
                    "spoken": spoken,
                    "tokens": tokens,
                    "wav": wav,
                    "eval": ev,
                    "attempts": attempts_used,
                    "lead_sil": lead_sil,
                    "tail_sil": tail_sil,
                })

        if not synthesized:
            raise RuntimeError("VieNeu-TTS không tạo được đoạn âm thanh nào.")

        # Ghép audio với khoảng nghỉ TỔNG (đã trừ phần lặng tự nhiên ở mép câu để không bị khựng)
        wav_chunks = []
        all_words = []
        sentences_meta = []
        timeline_sec = 0.0

        for idx, rec in enumerate(synthesized):
            wav = rec["wav"]
            item = rec["item"]
            sent_dur = len(wav) / float(TARGET_SR)
            sent_words = align_sentence_words(rec["tokens"], wav, TARGET_SR, timeline_sec)
            all_words.extend(sent_words)

            meta_entry = {
                "index": len(sentences_meta),
                "start": round(timeline_sec, 3),
                "end": round(timeline_sec + sent_dur, 3),
                "fluencyPenalty": rec["eval"]["penalty"],
                "attempts": rec["attempts"],
            }
            if item["zone_index"] is not None:
                meta_entry["zoneIndex"] = item["zone_index"]
            sentences_meta.append(meta_entry)

            wav_chunks.append(wav)
            timeline_sec += sent_dur

            if idx < len(synthesized) - 1:
                nxt = synthesized[idx + 1]
                next_zone = nxt["item"]["zone_index"]
                cur_zone = item["zone_index"]
                is_zone_change = (cur_zone is not None and next_zone is not None and next_zone != cur_zone)
                stripped_tail = rec["raw_sent"].strip()
                if item["explicit_pause"] is not None:
                    target_gap = item["explicit_pause"]
                elif is_zone_change:
                    target_gap = 0.60
                elif re.search(r"(?:\.\.\.|[?!…])$", stripped_tail):
                    target_gap = 0.45
                else:
                    target_gap = 0.34

                # Giữ khoảng nghỉ tổng tự nhiên chuẩn phát thanh viên (0.34s câu thường / 0.45s !?... / 0.60s chuyển cảnh)
                natural_edge = min(0.06, rec["tail_sil"] * 0.45) + min(0.05, nxt["lead_sil"] * 0.45)
                min_pad = max(0.18, target_gap * 0.72) if item["explicit_pause"] is not None else 0.22
                pad_sec = max(min_pad, target_gap - natural_edge)
                pad_samples = int(round(pad_sec * TARGET_SR))
                wav_chunks.append(np.zeros(pad_samples, dtype=np.float32))
                timeline_sec += pad_samples / float(TARGET_SR)

        if args.low_ram:
            gc.collect()

        full_wav = np.concatenate(wav_chunks)
        peak = float(np.max(np.abs(full_wav)))
        if peak > 0.96:
            full_wav = full_wav * (0.94 / peak)

        args.output.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(args.output), full_wav, TARGET_SR, subtype="PCM_16")
        final_dur_sec = len(full_wav) / float(TARGET_SR)

        # Tăng nhịp kể chuyện gọn sắc giữ nguyên cao độ (WSOLA atempo) + căn tỷ lệ timestamp chính xác tuyệt đối
        req_speed = max(0.85, min(1.30, float(args.speed or 1.0)))
        applied_speed = 1.0
        if abs(req_speed - 1.0) >= 0.01:
            ff_bin = find_ffmpeg_bin()
            if ff_bin:
                tmp_fast = args.output.with_suffix(".tempo.wav")
                ff_cmd = [
                    ff_bin, "-v", "error", "-y",
                    "-i", str(args.output),
                    "-af", f"atempo={req_speed:.4f}",
                    "-ar", str(TARGET_SR), "-ac", "1",
                    "-c:a", "pcm_s16le",
                    str(tmp_fast),
                ]
                res = subprocess.run(ff_cmd, capture_output=True, text=True)
                if res.returncode == 0 and tmp_fast.is_file() and tmp_fast.stat().st_size > 1024:
                    fast_info = sf.info(str(tmp_fast))
                    new_dur = float(fast_info.duration)
                    if new_dur > 0.2 and final_dur_sec > 0.2:
                        scale = new_dur / final_dur_sec
                        for s_m in sentences_meta:
                            s_m["start"] = round(s_m["start"] * scale, 3)
                            s_m["end"] = round(s_m["end"] * scale, 3)
                        for w_m in all_words:
                            w_m["start"] = round(w_m["start"] * scale, 3)
                            w_m["end"] = round(w_m["end"] * scale, 3)
                        tmp_fast.replace(args.output)
                        final_dur_sec = new_dur
                        applied_speed = req_speed
                if tmp_fast.exists():
                    try:
                        tmp_fast.unlink()
                    except Exception:
                        pass

        if args.words_output:
            args.words_output.parent.mkdir(parents=True, exist_ok=True)
            args.words_output.write_text(
                json.dumps({
                    "provider": "vieneu-tts",
                    "voiceId": "voice-clone" if use_clone else (chosen_id or "default"),
                    "sampleRate": TARGET_SR,
                    "speed": applied_speed,
                    "generatedAt": datetime.now().isoformat(),
                    "fluency": {
                        "totalRetries": total_retries,
                        "maxUnexpectedPauseSec": round(max_unexpected_pause, 3),
                    },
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
            "durationSec": round(final_dur_sec, 3),
            "speed": applied_speed,
            "fluencyRetries": total_retries,
            "maxUnexpectedPauseSec": round(max_unexpected_pause, 3),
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
