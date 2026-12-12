#!/usr/bin/env python3
"""
Chuẩn hóa broadcast MP4 (BT.709 / yuv420p + -14 LUFS + faststart) & xuất Contact Sheet kiểm duyệt.
Chạy đa nền tảng 100% (Windows PowerShell, macOS, Linux) chỉ cần Python + FFmpeg trong PATH.

Cách dùng:
  ../.venv/bin/python scripts/master-and-qa.py out/<slug>.mp4 --cols 5 --rows 3
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def resolve_bin(env_key: str, default_name: str) -> str:
    custom = os.environ.get(env_key, "").strip()
    if custom:
        return custom
    found = shutil.which(default_name)
    if not found:
        raise FileNotFoundError(
            f"Không tìm thấy '{default_name}' trong PATH. Hãy cài FFmpeg hoặc đặt {env_key} trong .env."
        )
    return found


def run_cmd(cmd, capture=False):
    creationflags = 0x00004000 if os.name == "nt" else 0  # BELOW_NORMAL_PRIORITY_CLASS on Windows
    res = subprocess.run(
        cmd,
        check=True,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE if capture else subprocess.DEVNULL,
        text=True,
        creationflags=creationflags,
    )
    return res


def main():
    parser = argparse.ArgumentParser(
        description="Broadcast-master MP4 (BT.709 yuv420p + -14 LUFS) and generate QA contact sheet."
    )
    parser.add_argument("input_mp4", help="Path to rendered MP4 file")
    parser.add_argument("--cols", type=int, default=5, help="Contact sheet columns (default: 5)")
    parser.add_argument("--rows", type=int, default=3, help="Contact sheet rows (default: 3)")
    parser.add_argument(
        "--threads",
        type=int,
        default=1 if os.name == "nt" else 0,
        help="FFmpeg CPU threads (default: 1 on Windows live-MT5 server, 0=auto elsewhere)",
    )
    args = parser.parse_args()

    ffmpeg = resolve_bin("FFMPEG_PATH", "ffmpeg")
    ffprobe = resolve_bin("FFPROBE_PATH", "ffprobe")

    raw = Path(args.input_mp4).resolve()
    if not raw.is_file():
        print(f"ERROR: File not found: {raw}", file=sys.stderr)
        sys.exit(1)

    tmp = raw.with_name(f"{raw.stem}.master.mp4")
    sheet = raw.with_name(f"{raw.stem}-contact-sheet.jpg")
    count = max(1, args.cols * args.rows)
    thread_args = ["-threads", str(args.threads)] if args.threads > 0 else []

    print(f"[1/3] Mastering BT.709 yuv420p + -14 LUFS -> {raw.name} (threads={args.threads or 'auto'})", flush=True)
    try:
        run_cmd([
            ffmpeg, "-y", *thread_args, "-i", str(raw),
            "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
            "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-profile:v", "high", "-level", "4.1",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
            "-af", "loudnorm=I=-14:TP=-1.0:LRA=11",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            "-movflags", "+faststart",
            *thread_args,
            str(tmp),
        ])
        os.replace(tmp, raw)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass

    print(f"[2/3] Generating {args.cols}x{args.rows} contact sheet -> {sheet.name}", flush=True)
    nb_res = run_cmd([
        ffprobe, "-v", "error", "-select_streams", "v:0",
        "-count_packets", "-show_entries", "stream=nb_read_packets",
        "-of", "csv=p=0", str(raw),
    ], capture=True)
    total_frames = max(count, int(nb_res.stdout.strip().splitlines()[0]))
    select_terms = [
        f"eq(n,{(total_frames * (2 * i + 1)) // (2 * count)})"
        for i in range(count)
    ]
    vf = (
        f"select='{'+'.join(select_terms)}',"
        f"scale=360:-1,tile={args.cols}x{args.rows}:padding=8:margin=8:color=0x0b1018"
    )
    run_cmd([
        ffmpeg, "-y", *thread_args, "-i", str(raw),
        "-vf", vf, "-frames:v", "1", "-update", "1",
        str(sheet),
    ])

    print("[3/3] Verification report:", flush=True)
    print(f"  MP4   : {raw} ({raw.stat().st_size / (1024 * 1024):.1f} MB)")
    print(f"  Sheet : {sheet} ({sheet.stat().st_size / 1024:.0f} KB)")

    v_info = run_cmd([
        ffprobe, "-v", "quiet", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,pix_fmt,color_space,color_range,r_frame_rate,duration",
        "-of", "default=nw=1", str(raw),
    ], capture=True)
    a_info = run_cmd([
        ffprobe, "-v", "quiet", "-select_streams", "a:0",
        "-show_entries", "stream=codec_name,sample_rate,channels,bit_rate",
        "-of", "default=nw=1", str(raw),
    ], capture=True)
    print(v_info.stdout.strip())
    print(a_info.stdout.strip())

    vol = subprocess.run(
        [ffmpeg, "-i", str(raw), "-af", "volumedetect", "-f", "null", os.devnull],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    for line in vol.stderr.splitlines():
        if re.search(r"mean_volume|max_volume", line):
            print(line.strip())


if __name__ == "__main__":
    main()
