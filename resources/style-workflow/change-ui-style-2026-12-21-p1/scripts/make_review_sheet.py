#!/usr/bin/env python3
"""Create a labeled source/base/style/candidate comparison sheet for visual QA."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


def load_panel(path: Path, size: tuple[int, int]) -> Image.Image:
    with Image.open(path) as source:
        rendered = ImageOps.contain(source.convert("RGB"), size)
    panel = Image.new("RGB", size, (28, 30, 32))
    panel.paste(rendered, ((size[0] - rendered.width) // 2, (size[1] - rendered.height) // 2))
    return panel


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--style-ref", required=True, type=Path)
    parser.add_argument("--candidate", required=True, type=Path)
    parser.add_argument("--base", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--panel-width", type=int, default=720)
    parser.add_argument("--panel-height", type=int, default=405)
    args = parser.parse_args()

    entries = [("SOURCE", args.source)]
    if args.base:
        entries.append(("ACCEPTED BASE", args.base))
    entries.extend((("STYLE REFERENCE", args.style_ref), ("CANDIDATE", args.candidate)))
    for _, path in entries:
        if not path.is_file():
            parser.error(f"image does not exist: {path}")
    if args.panel_width <= 0 or args.panel_height <= 0:
        parser.error("panel dimensions must be positive")

    columns = 2
    rows = (len(entries) + columns - 1) // columns
    label_height = 42
    gap = 16
    sheet_width = columns * args.panel_width + (columns + 1) * gap
    sheet_height = rows * (args.panel_height + label_height) + (rows + 1) * gap
    sheet = Image.new("RGB", (sheet_width, sheet_height), (14, 16, 18))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(size=22)

    for index, (label, path) in enumerate(entries):
        row, column = divmod(index, columns)
        x = gap + column * (args.panel_width + gap)
        y = gap + row * (args.panel_height + label_height)
        draw.rectangle((x, y, x + args.panel_width, y + label_height - 1), fill=(45, 48, 52))
        draw.text((x + 12, y + 9), label, fill=(245, 245, 245), font=font)
        panel = load_panel(path, (args.panel_width, args.panel_height))
        sheet.paste(panel, (x, y + label_height))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(args.output)
    print(args.output.resolve())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
