#!/usr/bin/env python3
"""Verify UI output metadata, visual-review evidence, diagnostics, and color-key residue."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw


CORE_VISUAL_CHECKS = {
    "function_text_values",
    "state_and_layering",
    "composition_and_style",
    "style_reference_fidelity",
    "source_style_residue",
    "component_redesign_completeness",
    "seams_and_color_fringe",
    "safety",
}
FULL_CANVAS_VISUAL_CHECKS = CORE_VISUAL_CHECKS | {
    "base_visual_continuity",
    "foreground_base_style_cohesion",
}
VISUAL_CHECK_CHOICES = sorted(FULL_CANVAS_VISUAL_CHECKS)
COMPONENT_REDESIGN_EVIDENCE = (
    ("background_or_surface", "redesign_evidence_background", "background or surface"),
    ("subjects_and_props", "redesign_evidence_subjects", "subjects and props"),
    ("icons", "redesign_evidence_icons", "icons"),
    ("text_styling", "redesign_evidence_text", "text styling"),
    ("frames_and_slots", "redesign_evidence_frames", "frames and slots"),
    ("buttons_and_controls", "redesign_evidence_buttons", "buttons and controls"),
    ("effects_and_decoration", "redesign_evidence_effects", "effects and decoration"),
)


def parse_region(value: str) -> tuple[int, int, int, int]:
    try:
        x, y, width, height = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("region must use x,y,width,height integers") from exc
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        raise argparse.ArgumentTypeError("region requires x/y >= 0 and width/height > 0")
    return x, y, width, height


def parse_color(value: str) -> tuple[int, int, int]:
    try:
        red, green, blue = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError("color must use r,g,b integers") from exc
    if not all(0 <= channel <= 255 for channel in (red, green, blue)):
        raise argparse.ArgumentTypeError("color channels must be between 0 and 255")
    return red, green, blue


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical_json_sha256(value: object) -> str:
    rendered = json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(rendered).hexdigest()


def load_review_inputs(manifest_path: Path, stem: str) -> tuple[dict, list[int] | None]:
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"cannot read manifest {manifest_path}: {exc}") from exc
    matches = [
        item
        for item in manifest.get("items", [])
        if isinstance(item, dict) and str(item.get("stem", "")).casefold() == stem.casefold()
    ]
    if len(matches) != 1:
        raise ValueError(f"manifest must contain exactly one stem={stem}")
    item = matches[0]
    inputs: dict[str, object] = {}
    for key in ("source", "prompt"):
        record = item.get(key)
        if not isinstance(record, dict) or not isinstance(record.get("path"), str):
            raise ValueError(f"manifest item has no valid {key} record: {stem}")
        path = Path(record["path"]).resolve()
        if not path.is_file():
            raise ValueError(f"manifest {key} is missing: {path}")
        current_hash = sha256(path)
        if record.get("sha256") != current_hash:
            raise ValueError(f"manifest {key} hash is stale: {path}")
        inputs[key] = {"path": str(path), "sha256": current_hash}
    spec = item.get("spec", {})
    inputs["spec_sha256"] = canonical_json_sha256(spec)
    inputs["manifest"] = {"path": str(manifest_path.resolve()), "stem": item["stem"]}
    if manifest.get("schema_version", 0) >= 5:
        from ui_style_job import contract_hash
        inputs["contract_sha256"] = contract_hash(item)
        inputs["coordinate_space"] = "source"
        inputs["source_size"] = item["source_size"]
    expected_size = item.get("expected_size")
    return inputs, expected_size if isinstance(expected_size, list) else None


def resolved_inside(path: Path, directory: Path) -> bool:
    try:
        path.resolve().relative_to(directory.resolve())
        return True
    except ValueError:
        return False


def convert_regions(regions, source_size, output_size):
    """原画布边界向外取整，覆盖完整语义区域，不把宽高当成两个独立端点。"""
    sw, sh = source_size
    ow, oh = output_size
    result = []
    for x, y, width, height in regions:
        if x + width > sw or y + height > sh:
            raise ValueError("region exceeds source canvas")
        left, top = math.floor(x * ow / sw), math.floor(y * oh / sh)
        right, bottom = math.ceil((x + width) * ow / sw), math.ceil((y + height) * oh / sh)
        result.append((left, top, right-left, bottom-top))
    return result


def outside_change_ratio(
    image: Image.Image,
    base: Image.Image,
    regions: list[tuple[int, int, int, int]],
    tolerance: int,
) -> float:
    if image.size != base.size:
        return 1.0
    difference = ImageChops.difference(image.convert("RGBA"), base.convert("RGBA"))
    red, green, blue, alpha = difference.split()
    maximum = ImageChops.lighter(ImageChops.lighter(ImageChops.lighter(red, green), blue), alpha)
    allowed = Image.new("L", image.size, 0)
    draw = ImageDraw.Draw(allowed)
    for x, y, width, height in regions:
        draw.rectangle((x, y, x + width - 1, y + height - 1), fill=255)
    outside = ImageChops.invert(allowed)
    outside_pixels = sum(outside.histogram()[1:])
    if outside_pixels == 0:
        return 0.0
    changed = maximum.point(lambda value: 255 if value > tolerance else 0)
    changed_outside = ImageChops.multiply(changed, outside)
    changed_pixels = sum(changed_outside.histogram()[1:])
    return changed_pixels / outside_pixels


def forbidden_color_ratio(
    image: Image.Image,
    color: tuple[int, int, int],
    tolerance: int,
) -> float:
    rgb = image.convert("RGB")
    key = Image.new("RGB", rgb.size, color)
    difference = ImageChops.difference(rgb, key)
    red, green, blue = difference.split()
    maximum = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    matches = maximum.point(lambda value: 255 if value <= tolerance else 0)
    return sum(matches.histogram()[1:]) / (image.width * image.height)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--manifest", type=Path, help="bind source, prompt, and screen spec")
    parser.add_argument("--manifest-stem", help="same-stem item to bind from --manifest")
    parser.add_argument("--reference", type=Path, help="require the same dimensions as this image")
    parser.add_argument(
        "--style-ref",
        type=Path,
        help="style reference used for independent visual comparison; required for AI methods",
    )
    parser.add_argument("--base", type=Path,
        help="schema-5: actual call edit_object; legacy: accepted base for unchanged-region checks")
    parser.add_argument("--region", action="append", type=parse_region, default=[],
        help="x,y,w,h; schema-5 uses registered source-canvas coordinates, legacy uses output coordinates")
    parser.add_argument("--reuse-review", type=Path,
        help="reuse observations only when candidate and every bound input are byte-identical")
    parser.add_argument("--expected-width", type=int)
    parser.add_argument("--expected-height", type=int)
    parser.add_argument("--role", choices=("final", "candidate", "layer"))
    parser.add_argument("--stem", help="require this source-relative ID plus .png under output-dir when role=final")
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--candidate-dir", type=Path)
    parser.add_argument(
        "--method",
        choices=("full_screen_generate", "full_canvas_edit", "legacy_composite", "deterministic_geometry"),
        help="generation method recorded in the verification report",
    )
    parser.add_argument(
        "--forbid-color",
        action="append",
        type=parse_color,
        default=[],
        help="reject pixels near r,g,b; repeat for green/magenta chroma keys",
    )
    parser.add_argument("--forbidden-color-tolerance", type=int, default=20)
    parser.add_argument("--max-forbidden-color-ratio", type=float, default=0.0)
    parser.add_argument("--pixel-tolerance", type=int, default=0)
    parser.add_argument(
        "--max-outside-change",
        type=float,
        help="diagnostic warning or exact failure threshold; defaults to 0.5/0.0 respectively",
    )
    parser.add_argument(
        "--pixel-policy",
        choices=("diagnostic", "exact"),
        default="diagnostic",
        help="record pixel drift diagnostically by default; exact makes the threshold a failure gate",
    )
    parser.add_argument(
        "--visual-check",
        action="append",
        choices=VISUAL_CHECK_CHOICES,
        default=[],
        help="completed visual review check; repeat for every required check",
    )
    parser.add_argument(
        "--review-note",
        help="concise evidence from visual inspection; required for AI-generated outputs",
    )
    parser.add_argument(
        "--style-anchor",
        action="append",
        default=[],
        help="specific positive style match observed in both output and style reference; repeat for applicable observed features; at least one required",
    )
    parser.add_argument(
        "--style-risk",
        help="source-style residue or remaining style risk explicitly checked during review",
    )
    parser.add_argument(
        "--redesign-evidence-background",
        help="observed redesign evidence for current-layer background/surface, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-subjects",
        help="observed redesign evidence for current-layer subjects/props, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-icons",
        help="observed redesign evidence for current-layer icons, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-text",
        help="observed redesign evidence for current-layer text styling, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-frames",
        help="observed redesign evidence for current-layer frames/slots, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-buttons",
        help="observed redesign evidence for current-layer buttons/controls, or explicit absence",
    )
    parser.add_argument(
        "--redesign-evidence-effects",
        help="observed redesign evidence for current-layer effects/decoration, or explicit absence",
    )
    parser.add_argument("--report", type=Path, help="write the JSON verification receipt to this path")
    args = parser.parse_args()

    failures: list[str] = []
    warnings: list[str] = []
    metrics: dict[str, object] = {}
    if not args.input.is_file():
        parser.error(f"input does not exist: {args.input}")
    if not 0 <= args.pixel_tolerance <= 255:
        parser.error("pixel-tolerance must be between 0 and 255")
    max_outside_change = args.max_outside_change
    if max_outside_change is None:
        max_outside_change = 0.0 if args.pixel_policy == "exact" else 0.5
    if not 0 <= max_outside_change <= 1:
        parser.error("max-outside-change must be between 0 and 1")
    if not 0 <= args.forbidden_color_tolerance <= 255:
        parser.error("forbidden-color-tolerance must be between 0 and 255")
    if not 0 <= args.max_forbidden_color_ratio <= 1:
        parser.error("max-forbidden-color-ratio must be between 0 and 1")
    if args.method in {"full_canvas_edit", "deterministic_geometry"} and (not args.base or not args.region):
        parser.error("method=full_canvas_edit requires --base and at least one --region")
    if args.pixel_policy == "exact" and (not args.base or not args.region):
        parser.error("pixel-policy=exact requires --base and at least one --region")
    ai_method = args.method in {"full_screen_generate", "full_canvas_edit", "deterministic_geometry"}
    if ai_method and not args.style_ref:
        parser.error(f"method={args.method} requires --style-ref")
    if args.style_ref and not args.style_ref.is_file():
        parser.error(f"style-ref does not exist: {args.style_ref}")
    if ai_method and (not args.manifest or not args.manifest_stem):
        parser.error(f"method={args.method} requires --manifest and --manifest-stem")
    if (args.manifest is None) != (args.manifest_stem is None):
        parser.error("--manifest and --manifest-stem must be supplied together")

    review_inputs: dict[str, object] = {}
    manifest_expected_size: list[int] | None = None
    if args.manifest:
        try:
            review_inputs, manifest_expected_size = load_review_inputs(
                args.manifest.resolve(), args.manifest_stem
            )
        except ValueError as exc:
            parser.error(str(exc))

    if args.report:
        protected = {args.input.resolve()}
        protected.update(path.resolve() for path in (args.reference, args.style_ref, args.base, args.manifest) if path)
        protected.update(Path(review_inputs[key]["path"]).resolve() for key in ("source", "prompt") if key in review_inputs)
        if args.report.resolve() in protected:
            parser.error("report must not overwrite an input, source, prompt, reference, base, or manifest")

    visual_checks = set(args.visual_check)
    required_visual_checks: set[str] = set()
    if args.method == "full_screen_generate":
        required_visual_checks = CORE_VISUAL_CHECKS
    elif args.method in {"full_canvas_edit", "deterministic_geometry"}:
        required_visual_checks = FULL_CANVAS_VISUAL_CHECKS
    missing_visual_checks = sorted(required_visual_checks - visual_checks)
    if missing_visual_checks:
        failures.append("missing visual checks: " + ", ".join(missing_visual_checks))
    review_note = (args.review_note or "").strip()
    if required_visual_checks and not review_note:
        failures.append("review note must contain observed visual evidence")
    style_anchors = [anchor.strip() for anchor in args.style_anchor if anchor.strip()]
    unique_style_anchors = list(dict.fromkeys(style_anchors))
    if ai_method and not unique_style_anchors:
        failures.append("at least one observed style anchor is required")
    style_risk = (args.style_risk or "").strip()
    if ai_method and not style_risk:
        failures.append("style risk must record an observation or explicitly report none found")
    component_redesign_evidence = {
        report_key: (getattr(args, argument_name) or "").strip()
        for report_key, argument_name, _ in COMPONENT_REDESIGN_EVIDENCE
    }
    missing_redesign_evidence = [
        label
        for report_key, _, label in COMPONENT_REDESIGN_EVIDENCE
        if not component_redesign_evidence[report_key]
    ]
    if ai_method and missing_redesign_evidence:
        failures.append(
            "component redesign evidence is missing for: "
            + ", ".join(missing_redesign_evidence)
        )

    visual_failures = list(failures)
    failures.clear()

    if args.style_ref:
        metrics["style_ref"] = str(args.style_ref.resolve())
        metrics["style_ref_sha256"] = sha256(args.style_ref)

    with Image.open(args.input) as image:
        metrics["size"] = list(image.size)
        image.load()
        metrics["mode"] = image.mode
        metrics["format"] = image.format
        if args.input.suffix.lower() != ".png" or image.format != "PNG":
            failures.append("UI candidate must be a real encoded PNG with .png extension")
        if args.expected_width is not None and image.width != args.expected_width:
            failures.append(f"width {image.width} != {args.expected_width}")
        if args.expected_height is not None and image.height != args.expected_height:
            failures.append(f"height {image.height} != {args.expected_height}")
        if manifest_expected_size is not None and list(image.size) != manifest_expected_size:
            failures.append(
                f"size {list(image.size)} != manifest expected_size {manifest_expected_size}"
            )

        if args.reference:
            with Image.open(args.reference) as reference:
                if image.size != reference.size:
                    failures.append(f"size {image.size} != reference {reference.size}")

        if args.role == "final":
            if not args.output_dir:
                parser.error("role=final requires --output-dir")
            if not resolved_inside(args.input, args.output_dir):
                failures.append("final output is not inside output-dir")
            if ".candidate-v" in args.input.name.casefold():
                failures.append("final output uses a candidate filename")
            if args.candidate_dir and resolved_inside(args.input, args.candidate_dir):
                failures.append("final output is inside candidate-dir")
            if args.stem:
                expected_final = (args.output_dir / f"{args.stem}.png").resolve()
                if not resolved_inside(expected_final, args.output_dir) or args.input.resolve() != expected_final:
                    failures.append(f"final output is not same-stem PNG: {args.stem}.png")
        elif args.role in {"candidate", "layer"}:
            if not args.candidate_dir:
                parser.error(f"role={args.role} requires --candidate-dir")
            if not resolved_inside(args.input, args.candidate_dir):
                failures.append(f"{args.role} is not inside candidate-dir")

        if args.role == "layer":
            if "A" not in image.getbands():
                failures.append("layer has no alpha channel")
            else:
                alpha_bbox = image.getchannel("A").getbbox()
                metrics["alpha_bbox"] = list(alpha_bbox) if alpha_bbox else None
                if alpha_bbox is None:
                    failures.append("layer is fully transparent")
                elif alpha_bbox == (0, 0, image.width, image.height):
                    failures.append("layer alpha fills the whole canvas; likely contains a regenerated background")

        if args.base:
            if not args.region:
                parser.error("--base requires at least one --region")
            diagnostic_regions = args.region
            if review_inputs.get("coordinate_space") == "source":
                try:
                    diagnostic_regions = convert_regions(args.region, review_inputs["source_size"], image.size)
                except ValueError as exc:
                    parser.error(str(exc))
                metrics["coordinate_space"] = "source"
                metrics["source_size"] = review_inputs["source_size"]
                metrics["output_regions"] = [list(region) for region in diagnostic_regions]
            for x, y, width, height in diagnostic_regions:
                if x + width > image.width or y + height > image.height:
                    parser.error(f"region exceeds input canvas: {x},{y},{width},{height}")
            with Image.open(args.base) as base:
                if image.size != base.size:
                    failures.append("full-canvas output dimensions must match its accepted base")
                ratio = outside_change_ratio(image, base, diagnostic_regions, args.pixel_tolerance)
                metrics["outside_change_ratio"] = ratio
                metrics["base"] = str(args.base.resolve())
                metrics["base_sha256"] = sha256(args.base)
                metrics["regions"] = [list(region) for region in args.region]
                metrics["pixel_policy"] = args.pixel_policy
                metrics["pixel_tolerance"] = args.pixel_tolerance
                metrics["max_outside_change"] = max_outside_change
                if args.pixel_policy == "exact" and ratio > max_outside_change:
                    failures.append(
                        f"outside change ratio {ratio:.8f} exceeds {max_outside_change:.8f}"
                    )
                elif args.pixel_policy == "diagnostic" and ratio > max_outside_change:
                    warnings.append(
                        f"diagnostic outside change ratio {ratio:.8f} exceeds "
                        f"{max_outside_change:.8f}; inspect visual continuity carefully"
                    )

        if args.forbid_color:
            color_metrics = []
            for color in args.forbid_color:
                ratio = forbidden_color_ratio(image, color, args.forbidden_color_tolerance)
                color_metrics.append({"color": list(color), "ratio": ratio})
                if ratio > args.max_forbidden_color_ratio:
                    failures.append(
                        f"forbidden color {color} ratio {ratio:.8f} exceeds "
                        f"{args.max_forbidden_color_ratio:.8f}"
                    )
            metrics["forbidden_colors"] = color_metrics

    machine_failures = list(failures)
    failures.extend(visual_failures)
    result = {
        "verification_schema_version": 7 if "contract_sha256" in review_inputs else 6,
        "machine_checks": {"status": "passed" if not machine_failures else "failed", "failures": machine_failures},
        "project_validation": {"status": "not_tested"},
        "input": str(args.input.resolve()),
        "input_sha256": sha256(args.input),
        "method": args.method,
        "pixel_policy": args.pixel_policy,
        "visual_review": {
            "status": ("passed" if not visual_failures else "failed") if ai_method else "not_reviewed",
            "basis": "reviewer_observation",
            "failures": visual_failures,
            "checks": sorted(visual_checks),
            "note": review_note,
            "style_anchors": unique_style_anchors,
            "style_risk": style_risk,
            "component_redesign_evidence": component_redesign_evidence,
        },
        "review_inputs": review_inputs,
        "ok": not failures,
        "metrics": metrics,
        "warnings": warnings,
        "failures": failures,
    }
    if args.reuse_review:
        try:
            previous = json.loads(args.reuse_review.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            parser.error(f"cannot read reusable review: {exc}")
        # 不允许将另一个版本/候选的看图结论当作当前图的审查。
        identical = all(previous.get(k) == result[k] for k in (
            "input_sha256", "method", "review_inputs", "pixel_policy"))
        identical = identical and all(previous.get("metrics", {}).get(k) == metrics.get(k) for k in (
            "style_ref_sha256", "base_sha256", "regions", "size", "coordinate_space", "source_size"))
        if not identical or previous.get("ok") is not True or previous.get("visual_review", {}).get("status") != "passed":
            parser.error("reusable review is stale or belongs to different inputs/candidate")
        result["visual_review"] = previous["visual_review"]
        result["visual_review_reference"] = {"path": str(args.reuse_review.resolve()), "sha256": sha256(args.reuse_review)}
        result["failures"] = machine_failures
        result["ok"] = not machine_failures
        failures = machine_failures
    rendered = json.dumps(result, ensure_ascii=False, indent=2)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)
    return 0 if not failures else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except OSError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(2)
