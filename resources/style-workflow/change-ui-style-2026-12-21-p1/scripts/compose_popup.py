#!/usr/bin/env python3
"""Legacy-only popup compositor; the default skill workflow uses direct full-canvas edits."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageChops


def parse_pair(value: str) -> tuple[int, int]:
    try:
        x, y = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("position must use x,y integers") from exc
    if x < 0 or y < 0:
        raise argparse.ArgumentTypeError("position requires x/y >= 0")
    return x, y


def parse_color(value: str) -> tuple[int, int, int]:
    try:
        red, green, blue = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("chroma key must use r,g,b integers") from exc
    if not all(0 <= channel <= 255 for channel in (red, green, blue)):
        raise argparse.ArgumentTypeError("chroma key channels must be between 0 and 255")
    return red, green, blue


def parse_region(value: str) -> tuple[int, int, int, int]:
    try:
        x, y, width, height = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("clear region must use x,y,width,height integers") from exc
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        raise argparse.ArgumentTypeError("clear region requires x/y >= 0 and width/height > 0")
    return x, y, width, height


def remove_chroma_key(
    layer: Image.Image,
    key: tuple[int, int, int],
    tolerance: int,
    feather: int,
) -> Image.Image:
    rgba = layer.convert("RGBA")
    rgb = rgba.convert("RGB")
    key_image = Image.new("RGB", rgba.size, key)
    difference = ImageChops.difference(rgb, key_image)
    red, green, blue = difference.split()
    maximum = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    upper = tolerance + feather
    if feather == 0:
        alpha_from_key = maximum.point(lambda value: 0 if value <= tolerance else 255)
    else:
        table = [
            0 if value <= tolerance else 255 if value >= upper else round((value - tolerance) * 255 / feather)
            for value in range(256)
        ]
        alpha_from_key = maximum.point(table)
    original_alpha = rgba.getchannel("A")
    rgba.putalpha(ImageChops.multiply(original_alpha, alpha_from_key))
    return rgba


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, type=Path, help="accepted full-screen base")
    parser.add_argument("--layer", required=True, type=Path, help="popup-only transparent or chroma-key layer")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--position", default=(0, 0), type=parse_pair)
    parser.add_argument("--dim", default=0.45, type=float, help="black overlay opacity from 0 to 1")
    parser.add_argument(
        "--clear-region",
        action="append",
        type=parse_region,
        default=[],
        help="x,y,width,height area excluded from dimming, useful for guide highlights",
    )
    parser.add_argument("--chroma-key", type=parse_color, help="remove r,g,b background before compositing")
    parser.add_argument("--tolerance", default=12, type=int)
    parser.add_argument("--feather", default=18, type=int)
    parser.add_argument(
        "--allow-legacy-composite",
        action="store_true",
        help="explicit acknowledgement; outputs cannot satisfy the default dependent-screen acceptance method",
    )
    args = parser.parse_args()

    if not args.allow_legacy_composite:
        parser.error(
            "legacy compositing is disabled by default; use direct full-canvas editing, or pass "
            "--allow-legacy-composite only when the user explicitly requested post-composition"
        )
    if not 0 <= args.dim <= 1:
        parser.error("dim must be between 0 and 1")
    if not 0 <= args.tolerance <= 255 or not 0 <= args.feather <= 255:
        parser.error("tolerance and feather must be between 0 and 255")
    if args.tolerance + args.feather > 255:
        parser.error("tolerance + feather must not exceed 255")
    if not args.base.is_file():
        parser.error(f"base does not exist: {args.base}")
    if not args.layer.is_file():
        parser.error(f"layer does not exist: {args.layer}")

    with Image.open(args.base) as base_image, Image.open(args.layer) as layer_image:
        base_mode = base_image.mode
        result = base_image.convert("RGBA")
        if args.dim:
            overlay = Image.new("RGBA", result.size, (0, 0, 0, round(255 * args.dim)))
            overlay_alpha = overlay.getchannel("A")
            for x, y, width, height in args.clear_region:
                if x + width > result.width or y + height > result.height:
                    parser.error(f"clear region exceeds base canvas: {x},{y},{width},{height}")
                overlay_alpha.paste(0, (x, y, x + width, y + height))
            overlay.putalpha(overlay_alpha)
            result = Image.alpha_composite(result, overlay)

        if args.chroma_key is not None:
            layer = remove_chroma_key(layer_image, args.chroma_key, args.tolerance, args.feather)
        else:
            if "A" not in layer_image.getbands():
                parser.error("layer has no alpha channel; provide --chroma-key or a transparent PNG")
            layer = layer_image.convert("RGBA")

        if layer.getchannel("A").getbbox() is None:
            parser.error("popup layer is fully transparent after background removal")
        x, y = args.position
        if x + layer.width > result.width or y + layer.height > result.height:
            parser.error("popup layer exceeds the base canvas")
        result.alpha_composite(layer, dest=(x, y))

        args.output.parent.mkdir(parents=True, exist_ok=True)
        if args.output.suffix.lower() in {".jpg", ".jpeg"}:
            result.convert("RGB").save(args.output, quality=95)
        elif base_mode in {"RGB", "L"} and result.getchannel("A").getextrema() == (255, 255):
            result.convert(base_mode).save(args.output)
        else:
            result.save(args.output)
    print(f"composed popup: {args.output}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except OSError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(2)
