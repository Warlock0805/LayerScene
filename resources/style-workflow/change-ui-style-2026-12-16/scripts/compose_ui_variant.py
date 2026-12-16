#!/usr/bin/env python3
"""Legacy-only variant compositor; the default skill workflow uses direct full-canvas edits."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image


def parse_region(value: str) -> tuple[int, int, int, int]:
    try:
        x, y, width, height = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("region must use x,y,width,height integers") from exc
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        raise argparse.ArgumentTypeError("region requires x/y >= 0 and width/height > 0")
    return x, y, width, height


def save_image(image: Image.Image, path: Path, base_mode: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix.lower() in {".jpg", ".jpeg"}:
        image.convert("RGB").save(path, quality=95)
    elif base_mode in {"RGB", "L"} and image.getchannel("A").getextrema() == (255, 255):
        image.convert(base_mode).save(path)
    else:
        image.save(path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, type=Path, help="accepted same-family full-screen image")
    parser.add_argument("--patch", required=True, type=Path, help="generated full-canvas or region-sized patch")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--region", required=True, action="append", type=parse_region)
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
    if not args.base.is_file():
        parser.error(f"base does not exist: {args.base}")
    if not args.patch.is_file():
        parser.error(f"patch does not exist: {args.patch}")

    with Image.open(args.base) as base_image, Image.open(args.patch) as patch_image:
        base_mode = base_image.mode
        result = base_image.convert("RGBA")
        patch = patch_image.convert("RGBA")
        canvas_width, canvas_height = result.size

        if len(args.region) > 1 and patch.size != result.size:
            parser.error("multiple regions require a full-canvas patch")

        for x, y, width, height in args.region:
            if x + width > canvas_width or y + height > canvas_height:
                parser.error(f"region exceeds base canvas: {x},{y},{width},{height}")
            if patch.size == result.size:
                patch_region = patch.crop((x, y, x + width, y + height))
            elif patch.size == (width, height) and len(args.region) == 1:
                patch_region = patch
            else:
                parser.error(
                    f"patch size {patch.size} must equal base size {result.size} "
                    f"or the single region size {(width, height)}"
                )
            base_region = result.crop((x, y, x + width, y + height))
            result.paste(Image.alpha_composite(base_region, patch_region), (x, y))

        save_image(result, args.output, base_mode)
    print(f"composed variant: {args.output}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except OSError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(2)
