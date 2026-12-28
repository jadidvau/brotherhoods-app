#!/usr/bin/env python3
"""
Replaces default Capacitor placeholder icons & splash screens with the
Brotherhood'S emblem asset across all Android density buckets.
"""
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw

SOURCE_CANDIDATES = [
    Path("src/assets/images/brotherhoods_emblem_1798442556834.jpg"),
    Path("public/pwa-512x512.png"),
]

RES_DIR = Path("android/app/src/main/res")

LEGACY_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

ADAPTIVE_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}


def pick_source() -> Path:
    for candidate in SOURCE_CANDIDATES:
        if candidate.exists():
            return candidate
    print("ERROR: Could not find Brotherhood'S logo/emblem asset.", file=sys.stderr)
    sys.exit(1)


def make_round_icon(img: Image.Image, size: int) -> Image.Image:
    # Supersample mask for crisp anti-aliased circle edges
    scale = 4
    base = img.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size * scale, size * scale), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size * scale - 1, size * scale - 1), fill=255)
    mask = mask.resize((size, size), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    return out


def make_adaptive_foreground(img: Image.Image, size: int, bg_rgb: tuple[int, int, int]) -> Image.Image:
    # Keep emblem comfortably inside the 66dp/108dp adaptive icon safe zone
    canvas = Image.new("RGBA", (size, size), (bg_rgb[0], bg_rgb[1], bg_rgb[2], 255))
    inner = int(round(size * 0.72))
    resized = img.convert("RGBA").resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.paste(resized, (offset, offset), resized)
    return canvas


def main() -> None:
    if not RES_DIR.exists():
        print(f"ERROR: {RES_DIR} not found.", file=sys.stderr)
        sys.exit(1)

    src_path = pick_source()
    print(f"Generating Android icons & splashes from: {src_path}")
    src = Image.open(src_path).convert("RGBA")

    # Sample top-left corner pixel so adaptive background & splashes match seamlessly
    corner = src.getpixel((4, 4))
    bg_rgb = (corner[0], corner[1], corner[2])
    bg_hex = f"#{bg_rgb[0]:02X}{bg_rgb[1]:02X}{bg_rgb[2]:02X}"
    print(f"Sampled emblem background color: {bg_hex}")

    # Legacy launcher icons (square + round)
    for folder, size in LEGACY_SIZES.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        square = src.resize((size, size), Image.Resampling.LANCZOS)
        square.save(d / "ic_launcher.png", "PNG")
        make_round_icon(src, size).save(d / "ic_launcher_round.png", "PNG")

    # Adaptive foreground layers
    for folder, size in ADAPTIVE_SIZES.items():
        d = RES_DIR / folder
        d.mkdir(parents=True, exist_ok=True)
        make_adaptive_foreground(src, size, bg_rgb).save(
            d / "ic_launcher_foreground.png", "PNG"
        )

    # Adaptive background color XML
    values_dir = RES_DIR / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    bg_xml = values_dir / "ic_launcher_background.xml"
    bg_xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{bg_hex}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    # Replace every existing splash.png with a centered emblem on the matching emerald background
    splash_count = 0
    for splash_path in RES_DIR.rglob("splash.png"):
        try:
            with Image.open(splash_path) as existing:
                w, h = existing.size
            canvas = Image.new("RGB", (w, h), bg_rgb)
            logo_size = max(64, int(round(min(w, h) * 0.42)))
            emblem = src.convert("RGBA").resize((logo_size, logo_size), Image.Resampling.LANCZOS)
            canvas.paste(emblem, ((w - logo_size) // 2, (h - logo_size) // 2), emblem)
            canvas.save(splash_path, "PNG")
            splash_count += 1
        except Exception as exc:
            print(f"WARN: skipped {splash_path}: {exc}")

    print(f"Done. Generated all mipmap launcher icons and updated {splash_count} splash screens.")


if __name__ == "__main__":
    main()
