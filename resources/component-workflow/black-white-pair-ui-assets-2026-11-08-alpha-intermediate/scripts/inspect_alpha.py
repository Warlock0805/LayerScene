"""只读统计原始 PNG，并在全新目录生成原尺寸深浅底审核预览；不作视觉通过判定。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

try:
    from . import workflow_guard as g, audit_preview as preview
except ImportError:
    import workflow_guard as g
    import audit_preview as preview


def inspect(candidate, output, *, intermediate=None, source=None):
    candidate, output = Path(candidate).resolve(), Path(output).resolve()
    g._assert_no_reparse_chain(output)
    inputs = {"candidate": candidate}
    if intermediate is not None:
        inputs["intermediate"] = Path(intermediate).resolve()
    if source is not None:
        inputs["source"] = Path(source).resolve()
    evidence = {}
    for role, path in inputs.items():
        g._assert_no_reparse_chain(path)
        # 参考截图不要求为 PNG，候选按原始 PNG 验证。
        with Image.open(path) as im:
            im.load()
            evidence[role] = dict(path=str(path), sha256=g.sha256_file(path), size=list(im.size))
    stats = g.validate_png(candidate)
    stats.update(g.alpha_statistics(candidate))
    rgba, histogram = preview.read_candidate(candidate, evidence["candidate"]["sha256"])
    stats["alpha_histogram"] = {str(a): count for a, count in enumerate(histogram) if count}
    stats["opaque_pixels"] = histogram[255]
    # 这是文件级必要条件，不能证明主体、孔洞、背景残留或柔边可用。
    stats["basic_alpha_present"] = bool(stats["transparent_pixels"] and stats["visible_pixels"])
    report = dict(inputs=evidence, pixel_statistics=stats, visual_review_status="pending",
                  verdict=None, previews_only=True, previews=[])
    # 不复用目录，即使预览失败也保留本次证据，不覆盖已有审核。
    output.mkdir(parents=True, exist_ok=False)
    paths = {name: str(output / f"preview-{name}.png") for name in preview.COLORS}
    def install(path, payload):
        with path.open('xb') as stream:
            stream.write(payload)
    preview.write_previews(rgba, paths, install)
    for name, path in paths.items():
        color = '#' + ''.join(f'{channel:02X}' for channel in preview.COLORS[name][:3])
        report["previews"].append(dict(path=path, background=color, size=list(rgba.size)))
    for role, path in inputs.items():
        if g.sha256_file(path) != evidence[role]["sha256"]:
            raise g.GuardError("审核期间输入文件发生变化，本次报告无效")
    (output / "alpha-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("output", type=Path, help="必须不存在的审核目录")
    parser.add_argument("--intermediate", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    result = inspect(args.candidate, args.output, intermediate=args.intermediate, source=args.source)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0  # 仅表示审核材料已生成；visual_review_status 仍为 pending。


if __name__ == "__main__":
    raise SystemExit(main())
