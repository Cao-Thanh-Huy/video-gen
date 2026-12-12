#!/usr/bin/env python3
r"""
Trình dựng ảnh bìa (Thumbnail 9:16 1080x1920) tối giản, đồng bộ 100% với video 3D Claymation.
Chỉ gồm đúng 3 yếu tố sạch: nền đất sét 3D full-bleed + 1 nhãn tập nhỏ + 1 câu hook 2 dòng cực nổi.

Cách dùng:
  ..\.venv\Scripts\python.exe scripts\build-clay-thumbnail.py \
      --bg public\images\tap07-clay\thumb_bg.jpg \
      --out out\tap7-fomc-claymation-thumbnail.png \
      --tag "TẬP 7 · 31/100 LỆNH MT5" \
      --line1 "DƯƠNG +1.97R" --line1-color "#34E58C" \
      --line2 "VẪN LỖ -$42.85?" --line2-color "#FF4D62"
"""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

STUDIO_DIR = Path(__file__).resolve().parents[1]
FONT_BOLD = STUDIO_DIR / "public" / "fonts" / "BeVietnamPro-Bold.ttf"
FONT_SEMI = STUDIO_DIR / "public" / "fonts" / "BeVietnamPro-SemiBold.ttf"

WIDTH = 1080
HEIGHT = 1920


def hex_to_rgba(hex_color: str, alpha: int = 255):
    c = hex_color.strip().lstrip("#")
    return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), alpha)


def fit_font(font_path: Path, text: str, max_width: int, start_size: int, min_size: int = 60):
    dummy = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    size = start_size
    while size >= min_size:
        font = ImageFont.truetype(str(font_path), size)
        bbox = dummy.textbbox((0, 0), text, font=font, stroke_width=10)
        if (bbox[2] - bbox[0]) <= max_width:
            return font
        size -= 4
    return ImageFont.truetype(str(font_path), min_size)


def draw_centered_title_line(canvas: Image.Image, text: str, y_center: int, font: ImageFont.FreeTypeFont, fill_hex: str):
    # Soft cinema drop shadow layer
    shadow_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer)
    bbox = sd.textbbox((0, 0), text, font=font, stroke_width=10)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = (WIDTH - tw) // 2 - bbox[0]
    y = y_center - th // 2 - bbox[1]

    sd.text(
        (x, y + 10),
        text,
        font=font,
        fill=(0, 0, 0, 220),
        stroke_width=14,
        stroke_fill=(0, 0, 0, 220),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=14))
    canvas.alpha_composite(shadow_layer)

    # Crisp foreground text with tight dark outline
    fg = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    fd.text(
        (x, y),
        text,
        font=font,
        fill=hex_to_rgba(fill_hex, 255),
        stroke_width=10,
        stroke_fill=(8, 11, 18, 245),
    )
    canvas.alpha_composite(fg)


def main():
    parser = argparse.ArgumentParser(description="Build ultra-clean 9:16 3D Claymation thumbnail.")
    parser.add_argument("--bg", required=True, help="Path to 9:16 clay poster background image")
    parser.add_argument("--out", required=True, help="Output PNG path")
    parser.add_argument("--tag", required=True, help="Short top episode tag (e.g. 'TẬP 7 · 31/100 LỆNH MT5')")
    parser.add_argument("--line1", required=True, help="Top punchline")
    parser.add_argument("--line1-color", default="#34E58C", help="Hex color for line 1")
    parser.add_argument("--line2", required=True, help="Bottom punchline")
    parser.add_argument("--line2-color", default="#FF4D62", help="Hex color for line 2")
    args = parser.parse_args()

    bg = Image.open(args.bg).convert("RGBA")
    canvas = ImageOps.fit(bg, (WIDTH, HEIGHT), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))

    # Smooth top & subtle bottom cinema scrim (zero harsh boxes)
    scrim = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    px = scrim.load()
    for y in range(680):
        t = 1.0 - (y / 680.0)
        a = int(218 * (t ** 1.55))
        for x in range(WIDTH):
            px[x, y] = (7, 10, 16, a)
    for y in range(HEIGHT - 220, HEIGHT):
        t = (y - (HEIGHT - 220)) / 220.0
        a = int(120 * (t ** 1.6))
        for x in range(WIDTH):
            px[x, y] = (7, 10, 16, a)
    canvas.alpha_composite(scrim)

    # Minimal gold episode pill at top
    tag_font = ImageFont.truetype(str(FONT_SEMI), 30)
    tag_layer = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    td = ImageDraw.Draw(tag_layer)
    tb = td.textbbox((0, 0), args.tag, font=tag_font)
    tw, th = tb[2] - tb[0], tb[3] - tb[1]
    pad_x, pad_y = 32, 16
    rx1 = (WIDTH - tw) // 2 - pad_x
    ry1 = 104
    rx2 = rx1 + tw + pad_x * 2
    ry2 = ry1 + th + pad_y * 2
    td.rounded_rectangle(
        [rx1, ry1, rx2, ry2],
        radius=(ry2 - ry1) // 2,
        fill=(10, 14, 22, 175),
        outline=(232, 193, 103, 210),
        width=3,
    )
    tx = (WIDTH - tw) // 2 - tb[0]
    ty = ry1 + pad_y - tb[1]
    td.text((tx, ty), args.tag, font=tag_font, fill=(242, 212, 134, 255))
    canvas.alpha_composite(tag_layer)

    # Giant 2-line curiosity hook (ultra-legible even on tiny mobile covers)
    f1 = fit_font(FONT_BOLD, args.line1, max_width=950, start_size=122)
    f2 = fit_font(FONT_BOLD, args.line2, max_width=950, start_size=122)
    draw_centered_title_line(canvas, args.line1, y_center=272, font=f1, fill_hex=args.line1_color)
    draw_centered_title_line(canvas, args.line2, y_center=414, font=f2, fill_hex=args.line2_color)

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)
    print(f"OK: {out_path} ({out_path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
