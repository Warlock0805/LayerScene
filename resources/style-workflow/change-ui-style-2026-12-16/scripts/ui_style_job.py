#!/usr/bin/env python3
"""Create, resume, and validate state for batch game-UI restyling."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import uuid
from datetime import datetime, timezone
from collections import Counter
from contextlib import contextmanager
from pathlib import Path
from typing import Any


SCHEMA_VERSION = 5
SUPPORTED_SCHEMA_VERSIONS = {1, 2, 3, 4, 5}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
STATUSES = {
    "pending",
    "prompt_ready",
    "prompt_accepted",
    "generated",
    "accepted",
    "rejected",
    "blocked",
    "generating",
    "returned",
    "needs_repair",
    "components_pending",
}
KINDS = {
    "full_screen_base",
    "shared_frame_page",
    "same_family_variant",
    "modal_panel",
    "floating_reward_overlay",
    "guide_overlay",
    "loading",
}
SURFACES = {"screen", "panel", "frameless", "guide", "loading"}
DEFAULT_SURFACE = {
    "full_screen_base": "screen",
    "shared_frame_page": "screen",
    "same_family_variant": "screen",
    "modal_panel": "panel",
    "floating_reward_overlay": "frameless",
    "guide_overlay": "guide",
    "loading": "loading",
}
DEPENDENT_KINDS = {
    "shared_frame_page",
    "same_family_variant",
    "modal_panel",
    "floating_reward_overlay",
    "guide_overlay",
}
OVERLAY_KINDS = {"modal_panel", "floating_reward_overlay", "guide_overlay"}
PROMPT_REQUIRED = {"prompt_ready", "prompt_accepted", "generated", "accepted", "rejected"}
REQUIRED_DECISIONS = {"delivery", "target", "layout", "language", "style"}
DELIVERY_VALUES = {"prompt", "image", "project"}
LAYOUT_VALUES = {"in_place", "reflow", "free"}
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
V4_CORE_VISUAL_CHECKS = CORE_VISUAL_CHECKS - {"component_redesign_completeness"}
V4_FULL_CANVAS_VISUAL_CHECKS = V4_CORE_VISUAL_CHECKS | {
    "base_visual_continuity",
    "foreground_base_style_cohesion",
}
LEGACY_CORE_VISUAL_CHECKS = V4_CORE_VISUAL_CHECKS - {"source_style_residue"}
LEGACY_FULL_CANVAS_VISUAL_CHECKS = LEGACY_CORE_VISUAL_CHECKS | {"base_visual_continuity"}
COMPONENT_REDESIGN_EVIDENCE_KEYS = {
    "background_or_surface",
    "subjects_and_props",
    "icons",
    "text_styling",
    "frames_and_slots",
    "buttons_and_controls",
    "effects_and_decoration",
}


class JobError(RuntimeError):
    pass


def resolve_path(value: str | Path) -> Path:
    return Path(value).expanduser().resolve()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical_json_sha256(value: Any) -> str:
    rendered = json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(rendered).hexdigest()


def artifact(path: Path) -> dict[str, Any]:
    return {"path": str(path), "sha256": sha256(path)}


def expected_artifact(path: Path) -> dict[str, Any]:
    return {"path": str(path), "sha256": None}


def parse_decisions(values: list[str]) -> dict[str, str]:
    decisions: dict[str, str] = {}
    for value in values:
        if "=" not in value:
            raise JobError(f"decision must use key=value: {value}")
        key, item_value = value.split("=", 1)
        key = key.strip()
        item_value = item_value.strip()
        if not key or not item_value:
            raise JobError(f"decision must have a non-empty key and value: {value}")
        if key in decisions:
            raise JobError(f"duplicate decision key: {key}")
        decisions[key] = item_value
    return decisions


def parse_region(value: str) -> tuple[int, int, int, int]:
    try:
        x, y, width, height = (int(part.strip()) for part in value.split(","))
    except (TypeError, ValueError) as exc:
        raise JobError(f"region must use x,y,width,height integers: {value}") from exc
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        raise JobError(f"region must have x/y >= 0 and width/height > 0: {value}")
    return x, y, width, height


def atomic_write_json(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temp_path.open("x", encoding="utf-8", newline="\n") as handle:
            json.dump(value, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path.exists():
            temp_path.unlink()


@contextmanager
def manifest_lock(path: Path):
    lock_path = path.with_name(f"{path.name}.lock")
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    lock_value = f"pid={os.getpid()}\ntoken={uuid.uuid4().hex}\n"
    try:
        with lock_path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(lock_value)
            handle.flush()
            os.fsync(handle.fileno())
    except FileExistsError as exc:
        raise JobError(
            f"manifest is locked by another writer: {lock_path}; "
            "if the writer has stopped, inspect and remove this stale lock explicitly"
        ) from exc
    try:
        yield
    finally:
        try:
            if lock_path.read_text(encoding="utf-8") == lock_value:
                lock_path.unlink()
        except FileNotFoundError:
            pass


def load_manifest(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise JobError(f"manifest does not exist: {path}")
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise JobError(f"cannot read manifest {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise JobError("manifest root must be an object")
    return value


def default_item_fields(item: dict[str, Any]) -> None:
    stem = item.get("stem", "")
    kind = item.setdefault("kind", "full_screen_base")
    item.setdefault("family", stem)
    item.setdefault("base_stem", None)
    item.setdefault("depends_on", [])
    item.setdefault("surface", DEFAULT_SURFACE.get(kind, "screen"))
    legacy_regions = item.setdefault("changed_regions", [])
    item.setdefault("semantic_changed_regions", list(legacy_regions))
    item.setdefault("render_canvas", "full")
    item.setdefault("expected_size", None)
    item.setdefault("spec", {"texts": [], "values": [], "states": [], "notes": []})
    item.setdefault("verification", None)


def upgrade_manifest_structure(value: dict[str, Any]) -> None:
    source_dir = resolve_path(value.get("source_dir", "."))
    value.setdefault("candidate_dir", str(source_dir / "candidate"))
    for item in value.get("items", []):
        if isinstance(item, dict):
            default_item_fields(item)
    value.setdefault("schema_version", SCHEMA_VERSION)


def validate_file(
    record: dict[str, Any],
    label: str,
    required: bool,
    skip_hash_paths: set[Path],
) -> None:
    if not isinstance(record, dict):
        raise JobError(f"{label} must be an object")
    raw_path = record.get("path")
    stored_hash = record.get("sha256")
    if not isinstance(raw_path, str) or not raw_path:
        raise JobError(f"{label}.path must be a non-empty string")
    path = resolve_path(raw_path)
    if required and not path.is_file():
        raise JobError(f"required {label} is missing: {path}")
    if stored_hash is not None:
        if not isinstance(stored_hash, str) or len(stored_hash) != 64:
            raise JobError(f"{label}.sha256 must be null or a SHA-256 string")
        if not path.is_file():
            raise JobError(f"hashed {label} is missing: {path}")
        if path not in skip_hash_paths and sha256(path) != stored_hash:
            raise JobError(f"{label} hash changed: {path}")
    elif required:
        raise JobError(f"required {label} has no recorded hash: {path}")


def load_verification_report(path: Path) -> dict[str, Any]:
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise JobError(f"cannot read verification report {path}: {exc}") from exc
    if not isinstance(report, dict):
        raise JobError(f"verification report root must be an object: {path}")
    return report


def validate_verification_report(
    item: dict[str, Any],
    report_record: dict[str, Any],
    skip_hash_paths: set[Path],
    style_ref_record: dict[str, Any] | None,
    require_current_review: bool = False,
) -> None:
    validate_file(report_record, f"{item['stem']}.verification", True, skip_hash_paths)
    report_path = resolve_path(report_record["path"])
    report = load_verification_report(report_path)
    output_path = resolve_path(item["output"]["path"])
    if report.get("ok") is not True:
        raise JobError(f"verification report is not successful for {item['stem']}: {report_path}")
    raw_input = report.get("input")
    if not isinstance(raw_input, str) or resolve_path(raw_input) != output_path:
        raise JobError(f"verification report input does not match output for {item['stem']}")
    output_hash = item["output"].get("sha256")
    if report.get("input_sha256") != output_hash:
        raise JobError(f"verification report hash does not match output for {item['stem']}")
    method = report.get("method")
    if method == "exact_copy":
        validate_copy_report(item, report)
        return
    if method not in {"full_screen_generate", "full_canvas_edit", "legacy_composite", "deterministic_geometry"}:
        raise JobError(f"verification report has no valid method for {item['stem']}: {method}")
    kind = item.get("kind", "full_screen_base")
    if kind in DEPENDENT_KINDS and method not in {"full_canvas_edit", "deterministic_geometry"}:
        raise JobError(f"{item['stem']} kind={kind} requires method=full_canvas_edit, got {method}")
    if kind not in DEPENDENT_KINDS and method == "legacy_composite":
        raise JobError(f"{item['stem']} cannot be accepted with method=legacy_composite")
    report_schema = report.get("verification_schema_version")
    if require_current_review:
        if report_schema not in {6, 7}:
            raise JobError(f"verification report uses a legacy review schema for {item['stem']}")
    if report_schema in {3, 4, 5, 6, 7}:
        if report.get("pixel_policy") not in {"diagnostic", "exact"}:
            raise JobError(f"verification report has no valid pixel policy for {item['stem']}")
        if not isinstance(style_ref_record, dict):
            raise JobError(f"verification report has no manifest style reference for {item['stem']}")
        metrics = report.get("metrics")
        if not isinstance(metrics, dict):
            raise JobError(f"verification report has no metrics object for {item['stem']}")
        raw_style_ref = metrics.get("style_ref")
        expected_style_ref = resolve_path(style_ref_record["path"])
        if not isinstance(raw_style_ref, str) or resolve_path(raw_style_ref) != expected_style_ref:
            raise JobError(f"verification report style reference does not match manifest for {item['stem']}")
        if metrics.get("style_ref_sha256") != style_ref_record.get("sha256"):
            raise JobError(f"verification report style reference hash is stale for {item['stem']}")
        expected_size = item.get("expected_size")
        if expected_size is not None and metrics.get("size") != expected_size:
            raise JobError(
                f"verification report size does not match expected_size for {item['stem']}"
            )
        visual_review = report.get("visual_review")
        if not isinstance(visual_review, dict):
            raise JobError(f"verification report has no visual review for {item['stem']}")
        checks = visual_review.get("checks")
        if not isinstance(checks, list) or not all(isinstance(check, str) for check in checks):
            raise JobError(f"verification report has invalid visual checks for {item['stem']}")
        if report_schema == 3:
            required_checks = (
                LEGACY_FULL_CANVAS_VISUAL_CHECKS
                if method == "full_canvas_edit"
                else LEGACY_CORE_VISUAL_CHECKS
            )
        elif report_schema == 4:
            required_checks = (
                V4_FULL_CANVAS_VISUAL_CHECKS
                if method == "full_canvas_edit"
                else V4_CORE_VISUAL_CHECKS
            )
        else:
            required_checks = (
                FULL_CANVAS_VISUAL_CHECKS if method in {"full_canvas_edit", "deterministic_geometry"} else CORE_VISUAL_CHECKS
            )
        missing_checks = sorted(required_checks - set(checks))
        if missing_checks:
            raise JobError(
                f"verification report is missing visual checks for {item['stem']}: "
                + ", ".join(missing_checks)
            )
        review_note = visual_review.get("note")
        if not isinstance(review_note, str) or (not review_note.strip() if report_schema >= 6 else len(review_note.strip()) < 20):
            raise JobError(f"verification report has no meaningful review note for {item['stem']}")
        style_anchors = visual_review.get("style_anchors")
        if (
            not isinstance(style_anchors, list)
            or not all(isinstance(anchor, str) for anchor in style_anchors)
            or (not any(anchor.strip() for anchor in style_anchors) if report_schema >= 6 else len({anchor.strip() for anchor in style_anchors if len(anchor.strip()) >= 4}) < 3)
        ):
            raise JobError(f"verification report has insufficient observed style anchors for {item['stem']}")
        style_risk = visual_review.get("style_risk")
        if not isinstance(style_risk, str) or (not style_risk.strip() if report_schema >= 6 else len(style_risk.strip()) < 10):
            raise JobError(f"verification report has no meaningful source-style residue check for {item['stem']}")
        if report_schema in {5, 6, 7}:
            component_evidence = visual_review.get("component_redesign_evidence")
            if not isinstance(component_evidence, dict):
                raise JobError(
                    f"verification report has no component redesign evidence for {item['stem']}"
                )
            missing_component_evidence = sorted(
                key
                for key in COMPONENT_REDESIGN_EVIDENCE_KEYS
                if not isinstance(component_evidence.get(key), str)
                or (not component_evidence[key].strip() if report_schema >= 6 else len(component_evidence[key].strip()) < 4)
            )
            if missing_component_evidence:
                raise JobError(
                    f"verification report has incomplete component redesign evidence for {item['stem']}: "
                    + ", ".join(missing_component_evidence)
                )
    if report_schema in {6, 7}:
        if (not isinstance(report.get("machine_checks"), dict)
                or report["machine_checks"].get("status") != "passed"
                or report["machine_checks"].get("failures") != []):
            raise JobError(f"verification report machine checks did not pass for {item['stem']}")
        visual = report.get("visual_review", {})
        if (visual.get("status") != "passed" or visual.get("basis") != "reviewer_observation"
                or visual.get("failures") != []):
            raise JobError(f"verification report visual review did not pass for {item['stem']}")
        if report.get("project_validation") != {"status": "not_tested"}:
            raise JobError(f"image receipt cannot certify project validation for {item['stem']}")
    if report_schema in {4, 5, 6, 7}:
        inputs = report.get("review_inputs")
        if not isinstance(inputs, dict):
            raise JobError(f"verification report has no bound review inputs for {item['stem']}")
        for key in ("source", "prompt"):
            expected = item[key]
            actual = inputs.get(key)
            if not isinstance(actual, dict):
                raise JobError(f"verification report has no bound {key} for {item['stem']}")
            raw_path = actual.get("path")
            if not isinstance(raw_path, str) or resolve_path(raw_path) != resolve_path(expected["path"]):
                raise JobError(f"verification report {key} does not match manifest for {item['stem']}")
            if actual.get("sha256") != expected.get("sha256"):
                raise JobError(f"verification report {key} hash is stale for {item['stem']}")
        if inputs.get("spec_sha256") != canonical_json_sha256(item.get("spec", {})):
            raise JobError(f"verification report spec hash is stale for {item['stem']}")
        if report_schema == 7 and inputs.get("contract_sha256") != contract_hash(item):
            raise JobError(f"verification report layout/route contract is stale for {item['stem']}")


def is_within(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def item_dependencies(item: dict[str, Any]) -> list[str]:
    dependencies = list(item.get("depends_on", []))
    base_stem = item.get("base_stem")
    if base_stem and base_stem.casefold() not in {value.casefold() for value in dependencies}:
        dependencies.append(base_stem)
    return dependencies


def validate_manifest(value: dict[str, Any], skip_hash_paths: set[Path] | None = None) -> None:
    skip_hash_paths = skip_hash_paths or set()
    schema_version = value.get("schema_version")
    if schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        raise JobError(f"unsupported schema_version: {schema_version}")

    decisions = value.get("decisions")
    if not isinstance(decisions, dict) or not all(
        isinstance(key, str) and isinstance(item, str) for key, item in decisions.items()
    ):
        raise JobError("decisions must be a string-to-string object")
    missing_decisions = sorted(REQUIRED_DECISIONS - decisions.keys())
    if missing_decisions:
        raise JobError(f"missing required decisions: {', '.join(missing_decisions)}")
    if decisions.get("generation_policy", "dependencies") not in {"dependencies", "all_stages"}:
        raise JobError("generation_policy must be dependencies or all_stages")
    delivery = decisions["delivery"]
    if delivery not in DELIVERY_VALUES:
        raise JobError(f"delivery must be one of {sorted(DELIVERY_VALUES)}: {delivery}")
    if decisions["layout"] not in LAYOUT_VALUES:
        raise JobError(f"layout must be one of {sorted(LAYOUT_VALUES)}: {decisions['layout']}")

    source_dir = resolve_path(value.get("source_dir", ""))
    if not source_dir.is_dir():
        raise JobError(f"source_dir is missing: {source_dir}")

    directory_values = {
        "prompt_dir": value.get("prompt_dir"),
        "output_dir": value.get("output_dir"),
        "candidate_dir": value.get("candidate_dir", str(source_dir / "candidate")),
    }
    for label, raw_path in directory_values.items():
        if not isinstance(raw_path, str) or not raw_path:
            raise JobError(f"{label} must be a non-empty string")
    prompt_dir = resolve_path(directory_values["prompt_dir"])
    output_dir = resolve_path(directory_values["output_dir"])
    candidate_dir = resolve_path(directory_values["candidate_dir"])
    if (
        output_dir == candidate_dir
        or is_within(output_dir, candidate_dir)
        or is_within(candidate_dir, output_dir)
    ):
        raise JobError("output_dir must be separate from candidate_dir")

    style_ref = value.get("style_ref")
    style_ref_path: Path | None = None
    if style_ref is not None:
        validate_file(style_ref, "style_ref", required=True, skip_hash_paths=skip_hash_paths)
        style_ref_path = resolve_path(style_ref["path"])
    elif delivery in {"image", "project"}:
        raise JobError(f"style_ref is required for delivery={delivery}")

    items = value.get("items")
    if not isinstance(items, list) or not items:
        raise JobError("items must be a non-empty array")

    seen: set[str] = set()
    manifest_sources: set[Path] = set()
    by_stem: dict[str, dict[str, Any]] = {}
    for index, item in enumerate(items):
        label = f"items[{index}]"
        if not isinstance(item, dict):
            raise JobError(f"{label} must be an object")
        stem = item.get("stem")
        status = item.get("status")
        if not isinstance(stem, str) or not stem:
            raise JobError(f"{label}.stem must be a non-empty string")
        if "\\" in stem or Path(stem).is_absolute() or any(p in {"", ".", ".."} for p in stem.split("/")):
            raise JobError(f"unsafe project-relative item ID: {stem}")
        stem_key = stem.casefold()
        if stem_key in seen:
            raise JobError(f"duplicate stem: {stem}")
        seen.add(stem_key)
        by_stem[stem_key] = item
        if status not in STATUSES:
            raise JobError(f"invalid status for {stem}: {status}")

        kind = item.get("kind", "full_screen_base")
        family = item.get("family", stem)
        base_stem = item.get("base_stem")
        dependencies = item.get("depends_on", [])
        surface = item.get("surface", DEFAULT_SURFACE.get(kind))
        regions = item.get("changed_regions", [])
        semantic_regions = item.get("semantic_changed_regions", regions)
        render_canvas = item.get("render_canvas", "full")
        expected_size = item.get("expected_size")
        spec = item.get("spec", {"texts": [], "values": [], "states": [], "notes": []})
        if kind not in KINDS:
            raise JobError(f"invalid kind for {stem}: {kind}")
        if not isinstance(family, str) or not family:
            raise JobError(f"{stem}.family must be a non-empty string")
        if base_stem is not None and (not isinstance(base_stem, str) or not base_stem):
            raise JobError(f"{stem}.base_stem must be null or a non-empty string")
        if kind in DEPENDENT_KINDS and not base_stem:
            raise JobError(f"{stem} kind={kind} requires base_stem")
        if kind not in DEPENDENT_KINDS and base_stem:
            raise JobError(f"{stem} kind={kind} must not set base_stem")
        if not isinstance(dependencies, list) or not all(isinstance(dep, str) and dep for dep in dependencies):
            raise JobError(f"{stem}.depends_on must be an array of stems")
        if len({dep.casefold() for dep in dependencies}) != len(dependencies):
            raise JobError(f"{stem}.depends_on contains duplicates")
        if surface not in SURFACES:
            raise JobError(f"invalid surface for {stem}: {surface}")
        if not isinstance(regions, list) or not all(isinstance(region, str) for region in regions):
            raise JobError(f"{stem}.changed_regions must be an array of x,y,width,height strings")
        for region in regions:
            parse_region(region)
        if not isinstance(semantic_regions, list) or not all(
            isinstance(region, str) for region in semantic_regions
        ):
            raise JobError(
                f"{stem}.semantic_changed_regions must be an array of x,y,width,height strings"
            )
        for region in semantic_regions:
            parse_region(region)
        if render_canvas != "full":
            raise JobError(f"{stem}.render_canvas must be full")
        if expected_size is not None:
            if (
                not isinstance(expected_size, list)
                or len(expected_size) != 2
                or not all(isinstance(value, int) and value > 0 for value in expected_size)
            ):
                raise JobError(f"{stem}.expected_size must be null or [width,height]")
        if not isinstance(spec, dict):
            raise JobError(f"{stem}.spec must be an object")
        for key in ("texts", "values", "states", "notes"):
            values = spec.get(key, [])
            if not isinstance(values, list) or not all(isinstance(entry, str) for entry in values):
                raise JobError(f"{stem}.spec.{key} must be an array of strings")
        if schema_version >= 4 and status in {
            "prompt_ready",
            "prompt_accepted",
            "generated",
            "accepted",
        }:
            if requires_meaningful_spec(item) and not has_meaningful_spec(item):
                raise JobError(
                    f"{stem} kind={kind} requires an exact text/value/state/layer delta spec "
                    "before it becomes generation-ready"
                )
            if kind in DEPENDENT_KINDS and not semantic_regions:
                raise JobError(
                    f"{stem} kind={kind} requires semantic_changed_regions before generation"
                )

        validate_file(item.get("source"), f"{stem}.source", required=True, skip_hash_paths=skip_hash_paths)
        manifest_sources.add(resolve_path(item["source"]["path"]))
        if delivery == "prompt" and status in {"generated", "accepted"}:
            raise JobError(f"status {status} is invalid for delivery=prompt: {stem}")
        if delivery != "prompt" and status == "prompt_accepted":
            raise JobError(f"status prompt_accepted is only valid for delivery=prompt: {stem}")

        prompt_required = status in PROMPT_REQUIRED and item.get("origin") != "exact_copy"
        output_required = status in {"generated", "accepted"} or (
            status == "rejected" and delivery != "prompt"
        )
        validate_file(item.get("prompt"), f"{stem}.prompt", prompt_required, skip_hash_paths)
        validate_file(item.get("output"), f"{stem}.output", output_required, skip_hash_paths)
        verification = item.get("verification")
        if verification is not None:
            if not isinstance(verification, dict):
                raise JobError(f"{stem}.verification must be null or an artifact object")
            validate_verification_report(item, verification, skip_hash_paths, style_ref)
        if status != "accepted" and verification is not None:
            raise JobError(f"only accepted output may keep verification evidence: {stem}")

        if status in {"prompt_accepted", "accepted"}:
            expected_prompt = resolve_path(prompt_dir / f"{stem}.md")
            if resolve_path(item["prompt"]["path"]) != expected_prompt:
                raise JobError(f"accepted prompt must be the configured same-stem Markdown: {expected_prompt}")
        if status == "accepted":
            expected_output = resolve_path(output_dir / f"{stem}.png")
            if resolve_path(item["output"]["path"]) != expected_output:
                raise JobError(f"accepted output must be the configured same-stem PNG: {expected_output}")
        if schema_version >= 2 and status in {"generated", "rejected"} and delivery != "prompt":
            output_path = resolve_path(item["output"]["path"])
            if not is_within(output_path, candidate_dir):
                raise JobError(f"non-final output must be stored in candidate_dir: {output_path}")

    for item in items:
        stem = item["stem"]
        base_stem = item.get("base_stem")
        dependencies = item_dependencies(item)
        if base_stem and base_stem.casefold() == stem.casefold():
            raise JobError(f"{stem} cannot depend on itself")
        for dependency in dependencies:
            if dependency.casefold() not in by_stem:
                raise JobError(f"{stem} depends on unknown stem: {dependency}")
        if base_stem:
            base = by_stem[base_stem.casefold()]
            if item.get("kind") in OVERLAY_KINDS and base.get("kind") in OVERLAY_KINDS:
                raise JobError(f"overlay {stem} must use a full-screen base, not overlay {base_stem}")
            if item.get("kind") == "same_family_variant" and item.get("surface") != base.get("surface"):
                raise JobError(
                    f"same-family variant {stem} must inherit surface={base.get('surface')} "
                    f"from base {base_stem}, got {item.get('surface')}"
                )
            if schema_version >= 3 and item.get("verification") is not None:
                report_path = resolve_path(item["verification"]["path"])
                report = load_verification_report(report_path)
                metrics = report.get("metrics")
                if not isinstance(metrics, dict):
                    raise JobError(f"verification report has no metrics object for {stem}")
                raw_base = metrics.get("base")
                expected_base_path = resolve_path(base["output"]["path"])
                expected_base_hash = base["output"].get("sha256")
                if schema_version >= 5 and item.get("origin") != "exact_copy":
                    call = call_for(value, item["active_call"])
                    expected_base_path = resolve_path(call["images"]["edit_object"]["path"])
                    expected_base_hash = call["images"]["edit_object"]["sha256"]
                if not isinstance(raw_base, str) or resolve_path(raw_base) != expected_base_path:
                    raise JobError(f"verification report base does not match current base for {stem}")
                if metrics.get("base_sha256") != expected_base_hash:
                    raise JobError(f"verification report base hash is stale for {stem}")
                region_key = "semantic_changed_regions" if schema_version >= 4 else "changed_regions"
                expected_regions = [list(parse_region(region)) for region in item[region_key]]
                if metrics.get("regions") != expected_regions:
                    raise JobError(f"verification report regions do not match manifest for {stem}")
        if item["status"] in {"generated", "accepted"} and delivery != "prompt":
            unfinished = [
                dependency
                for dependency in dependencies
                if by_stem[dependency.casefold()]["status"] != "accepted"
            ]
            if unfinished:
                raise JobError(f"{stem} was generated before dependencies were accepted: {', '.join(unfinished)}")

    visiting: set[str] = set()
    visited: set[str] = set()

    def visit(stem_key: str) -> None:
        if stem_key in visiting:
            raise JobError(f"dependency cycle includes: {by_stem[stem_key]['stem']}")
        if stem_key in visited:
            return
        visiting.add(stem_key)
        for dependency in item_dependencies(by_stem[stem_key]):
            visit(dependency.casefold())
        visiting.remove(stem_key)
        visited.add(stem_key)

    for stem_key in by_stem:
        visit(stem_key)

    if delivery != "prompt" and output_dir.is_dir():
        accepted_paths = {
            resolve_path(item["output"]["path"])
            for item in items
            if item["status"] == "accepted"
        }
        unexpected = []
        for path in output_dir.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in IMAGE_EXTENSIONS:
                continue
            resolved = path.resolve()
            if resolved not in accepted_paths and resolved not in skip_hash_paths:
                unexpected.append(str(resolved))
        if unexpected:
            raise JobError(
                "output_dir contains non-accepted images; move them to candidate_dir: "
                + ", ".join(sorted(unexpected))
            )

    if schema_version >= 5:
        validate_workflow(value)
    current_sources = set(source_images(source_dir, style_ref_path,
        recursive=value.get("recursive", False),
        excluded=[prompt_dir, output_dir, candidate_dir, *map(resolve_path, value.get("exclude_dirs", []))]))
    if current_sources != manifest_sources:
        added = sorted(path.name for path in current_sources - manifest_sources)
        removed = sorted(path.name for path in manifest_sources - current_sources)
        details = []
        if added:
            details.append(f"added: {', '.join(added)}")
        if removed:
            details.append(f"removed: {', '.join(removed)}")
        raise JobError(f"source image set changed ({'; '.join(details)})")


def source_images(source_dir: Path, style_ref: Path | None, recursive: bool = False,
                  excluded: list[Path] | None = None) -> list[Path]:
    images: list[Path] = []
    paths = source_dir.rglob("*") if recursive else source_dir.iterdir()
    for path in sorted(paths, key=lambda item: item.as_posix().casefold()):
        if not path.is_file() or path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        if any(is_within(path.resolve(), directory) for directory in (excluded or [])):
            continue
        if not is_within(path.resolve(), source_dir):
            raise JobError(f"source link escapes the authorized source root: {path}")
        if style_ref is not None and path.resolve() == style_ref.resolve():
            continue
        lower_name = path.name.casefold()
        if lower_name.startswith("风格参考") or ".candidate-v" in lower_name:
            continue
        images.append(path.resolve())
    if not images:
        raise JobError(f"no source images found in {source_dir}")
    counts = Counter(path.relative_to(source_dir).with_suffix("").as_posix().casefold() for path in images)
    duplicates = sorted(stem for stem, count in counts.items() if count > 1)
    if duplicates:
        raise JobError(f"duplicate stems across source images: {', '.join(duplicates)}")
    return images


def find_item(value: dict[str, Any], stem: str) -> dict[str, Any]:
    matches = [item for item in value["items"] if item["stem"].casefold() == stem.casefold()]
    if not matches:
        raise JobError(f"unknown stem: {stem}")
    return matches[0]


def has_meaningful_spec(item: dict[str, Any]) -> bool:
    spec = item.get("spec")
    if not isinstance(spec, dict):
        return False
    keys = ("texts", "values", "states") if item.get("kind") == "same_family_variant" else (
        "texts",
        "values",
        "states",
        "notes",
    )
    return any(
        isinstance(entry, str) and len(entry.strip()) >= 4
        for key in keys
        for entry in spec.get(key, [])
    )


def requires_meaningful_spec(item: dict[str, Any]) -> bool:
    return item.get("kind") in DEPENDENT_KINDS


def generation_stage(item: dict[str, Any]) -> int:
    kind = item.get("kind", "full_screen_base")
    if kind in {"full_screen_base", "loading"}:
        return 1
    if kind == "shared_frame_page":
        return 2
    if kind == "same_family_variant":
        return 3 if item.get("surface") in {"panel", "frameless", "guide"} else 2
    return 3


def generation_phase_ready(value: dict[str, Any], item: dict[str, Any]) -> bool:
    # Ordinary work is gated by actual dependencies in ready/mark/validate.
    if value["decisions"].get("generation_policy", "dependencies") == "dependencies":
        return True
    stage = generation_stage(item)
    delivery = value["decisions"]["delivery"]
    terminal = {"prompt_accepted", "rejected", "blocked"} if delivery == "prompt" else {
        "accepted",
        "rejected",
        "blocked",
    }
    return all(
        other["status"] in terminal or generation_stage(other) >= stage
        for other in value["items"]
    )


def refresh_record(record: dict[str, Any]) -> None:
    path = resolve_path(record["path"])
    record["sha256"] = sha256(path) if path.is_file() else None


def command_init(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    if manifest_path.exists():
        raise JobError(f"manifest already exists; use a versioned path instead: {manifest_path}")
    source_dir = resolve_path(args.source_dir)
    if not source_dir.is_dir():
        raise JobError(f"source_dir is missing: {source_dir}")
    prompt_dir = resolve_path(args.prompt_dir or source_dir / "提示词")
    output_dir = resolve_path(args.output_dir or source_dir / "ai生成")
    candidate_dir = resolve_path(args.candidate_dir or source_dir / "candidate")
    style_ref = resolve_path(args.style_ref) if args.style_ref else None
    if style_ref is not None and not style_ref.is_file():
        raise JobError(f"style_ref is missing: {style_ref}")

    items = []
    for source_path in source_images(source_dir, style_ref, args.recursive,
            [prompt_dir, output_dir, candidate_dir, *map(resolve_path, args.exclude_dir)]):
        stem = source_path.relative_to(source_dir).with_suffix("").as_posix()
        prompt_path = prompt_dir / f"{stem}.md"
        prompt = artifact(prompt_path) if prompt_path.is_file() else expected_artifact(prompt_path)
        status = "prompt_ready" if prompt_path.is_file() else "pending"
        items.append(
            {
                "stem": stem,
                "source": artifact(source_path),
                "prompt": prompt,
                "output": expected_artifact(output_dir / f"{stem}.png"),
                "status": status,
                "kind": "full_screen_base",
                "family": stem,
                "base_stem": None,
                "depends_on": [],
                "surface": "screen",
                "changed_regions": [],
                "semantic_changed_regions": [],
                "render_canvas": "full",
                "expected_size": None,
                "spec": {"texts": [], "values": [], "states": [], "notes": []},
                "verification": None,
            }
        )

    value = {
        "schema_version": args.schema_version,
        "recursive": args.recursive,
        "exclude_dirs": [str(resolve_path(p)) for p in args.exclude_dir],
        "source_dir": str(source_dir),
        "prompt_dir": str(prompt_dir),
        "output_dir": str(output_dir),
        "candidate_dir": str(candidate_dir),
        "style_ref": artifact(style_ref) if style_ref is not None else None,
        "decisions": parse_decisions(args.decision),
        "items": items,
    }
    if args.schema_version >= 5:
        if args.page_limit < 0 or (args.batch_limit is not None and args.batch_limit < 0):
            raise JobError("budgets must be non-negative")
        if (args.page_limit > 3 or args.batch_limit is not None) and not (args.budget_note or "").strip():
            raise JobError("explicit batch/expanded budget requires --budget-note")
        value["budget"] = {"page_limit": args.page_limit, "batch_limit": args.batch_limit,
                           "authorization": args.budget_note}
        value["calls"] = []
        for item in items:
            item.update(origin="ai", requirement_version="v1", components=None,
                        coordinate_space="source", source_size=image_size(resolve_path(item["source"]["path"])),
                        versions={"v1": {"limit": args.page_limit, "authorization": args.budget_note}},
                        active_call=None)
    validate_manifest(value)
    atomic_write_json(manifest_path, value)
    print(f"created {manifest_path} with {len(items)} items")


def command_configure(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    upgrade_manifest_structure(value)
    validate_manifest(value)
    item = find_item(value, args.stem)
    if value["schema_version"] >= 5 and item["status"] in {"generating", "returned", "components_pending"}:
        raise JobError("resolve/review the active call before changing its specification")
    if item["status"] in {"accepted", "prompt_accepted"} and not args.allow_reopen:
        raise JobError(f"{item['stem']} is accepted; run reopen first or use --allow-reopen")

    old_base_stem = item.get("base_stem")
    if args.kind:
        item["kind"] = args.kind
        item["surface"] = DEFAULT_SURFACE[args.kind]
        if args.kind not in DEPENDENT_KINDS:
            item["base_stem"] = None
            if old_base_stem:
                item["depends_on"] = [
                    dependency
                    for dependency in item["depends_on"]
                    if dependency.casefold() != old_base_stem.casefold()
                ]
    if args.family:
        item["family"] = args.family
    if args.base_stem:
        if old_base_stem and old_base_stem.casefold() != args.base_stem.casefold():
            item["depends_on"] = [
                dependency
                for dependency in item["depends_on"]
                if dependency.casefold() != old_base_stem.casefold()
            ]
        item["base_stem"] = args.base_stem
    if args.surface:
        item["surface"] = args.surface
    if args.depends_on is not None:
        item["depends_on"] = list(dict.fromkeys(args.depends_on))
    if item.get("base_stem"):
        existing = {dep.casefold() for dep in item["depends_on"]}
        if item["base_stem"].casefold() not in existing:
            item["depends_on"].append(item["base_stem"])
        if item.get("kind") == "same_family_variant" and not args.surface:
            base = find_item(value, item["base_stem"])
            item["surface"] = base.get("surface", DEFAULT_SURFACE[base.get("kind", "full_screen_base")])
    if args.changed_region is not None:
        for region in args.changed_region:
            parse_region(region)
        item["changed_regions"] = args.changed_region
    if args.semantic_changed_region is not None:
        for region in args.semantic_changed_region:
            parse_region(region)
        item["semantic_changed_regions"] = args.semantic_changed_region
        if value.get("schema_version", 1) < 4:
            item["changed_regions"] = list(args.semantic_changed_region)
    elif args.changed_region is not None:
        item["semantic_changed_regions"] = list(args.changed_region)
    if (args.expected_width is None) != (args.expected_height is None):
        raise JobError("--expected-width and --expected-height must be supplied together")
    if args.expected_width is not None:
        if args.expected_width <= 0 or args.expected_height <= 0:
            raise JobError("expected width and height must be positive")
        item["expected_size"] = [args.expected_width, args.expected_height]
    spec = item["spec"]
    for argument, key in (
        (args.text, "texts"),
        (args.value, "values"),
        (args.state, "states"),
        (args.note, "notes"),
    ):
        if argument is not None:
            spec[key] = argument

    validate_manifest(value)
    atomic_write_json(manifest_path, value)
    print(f"configured {item['stem']}: kind={item['kind']} family={item['family']} base={item['base_stem']}")


def command_mark(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    item = find_item(value, args.stem)
    modern = value["schema_version"] >= 5 and value["decisions"]["delivery"] != "prompt"
    if modern:
        if args.status not in {"prompt_ready", "accepted", "blocked"}:
            raise JobError("schema-5 image state uses begin/return-result/review/sync-components")
        if args.status == "blocked":
            if not (args.reason or "").strip():
                raise JobError("blocked requires --reason describing the actual limitation")
            item["blocked_reason"] = args.reason
        if args.status == "prompt_ready" and item["status"] not in {"pending", "prompt_ready"}:
            raise JobError("do not discard a call/result with mark; use recover/review/reopen")
    skip_hash_paths: set[Path] = set()
    if args.prompt:
        skip_hash_paths.add(resolve_path(item["prompt"]["path"]))
    if args.output:
        skip_hash_paths.add(resolve_path(item["output"]["path"]))
        skip_hash_paths.add(resolve_path(args.output))
    if args.promote_from:
        skip_hash_paths.add(resolve_path(args.promote_from))
    if args.verification:
        skip_hash_paths.add(resolve_path(args.verification))
    validate_manifest(value, skip_hash_paths=skip_hash_paths)
    old_status = item["status"]
    if old_status in {"accepted", "prompt_accepted"} and not args.allow_reopen:
        raise JobError(f"{item['stem']} is accepted; run reopen first or use --allow-reopen")

    promoted_output: Path | None = None
    created_promoted_output = False
    normalized_report_path: Path | None = None
    promoted_components: Path | None = None
    created_components = False
    try:
        if args.prompt:
            item["prompt"]["path"] = str(resolve_path(args.prompt))
        if args.promote_from and args.status != "accepted":
            raise JobError("--promote-from is only valid with status=accepted")
        if args.output:
            item["output"]["path"] = str(resolve_path(args.output))
        item["status"] = args.status
        refresh_record(item["prompt"])
        refresh_record(item["output"])

        if args.status in {"generated", "accepted"} and not generation_phase_ready(value, item):
            raise JobError(
                f"{item['stem']} cannot enter {args.status} before all earlier generation stages "
                "are terminal"
            )
        if args.status == "accepted":
            if requires_meaningful_spec(item) and not has_meaningful_spec(item):
                raise JobError(
                    f"{item['stem']} requires an exact state/text/value/layer delta spec before acceptance"
                )
            if not args.promote_from:
                raise JobError(
                    "status=accepted requires --promote-from with a verified candidate; "
                    "do not place unaccepted images in output_dir"
                )
            if not args.verification:
                raise JobError("status=accepted requires --verification from verify_ui_output.py --report")
            verification_path = resolve_path(args.verification)
            if not verification_path.is_file():
                raise JobError(f"verification report is missing: {verification_path}")

            candidate_dir = resolve_path(value["candidate_dir"])
            candidate_path = resolve_path(args.promote_from)
            if not candidate_path.is_file() or not is_within(candidate_path, candidate_dir):
                raise JobError(f"promote source must be an existing file in candidate_dir: {candidate_path}")
            if candidate_path.suffix.lower() != ".png":
                raise JobError(f"promote source must be a PNG: {candidate_path}")
            candidate_item = dict(item)
            candidate_item["output"] = artifact(candidate_path)
            source_report = artifact(verification_path)
            if modern:
                prepare_promotion(value, item, candidate_path, verification_path)
            validate_verification_report(
                candidate_item,
                source_report,
                set(),
                value.get("style_ref"),
                require_current_review=True,
            )

            promoted_output = resolve_path(value["output_dir"]) / f"{item['stem']}.png"
            if promoted_output.exists():
                raise JobError(f"formal output already exists; reopen or archive it first: {promoted_output}")
            promoted_output.parent.mkdir(parents=True, exist_ok=True)
            if modern:
                promoted_components = promoted_output.with_suffix(".components.json")
                if promoted_components.exists():
                    raise JobError(f"formal component list already exists: {promoted_components}")
            shutil.copy2(candidate_path, promoted_output)
            created_promoted_output = True
            if modern:
                shutil.copy2(item["components"]["path"], promoted_components)
                created_components = True
                item["components"] = artifact(promoted_components)

            normalized_report = load_verification_report(verification_path)
            normalized_report["input"] = str(promoted_output)
            normalized_report["input_sha256"] = sha256(promoted_output)
            if modern:
                normalized_report["components_sha256"] = item["components"]["sha256"]
            normalized_report["promoted_from"] = {
                "input": str(candidate_path),
                "verification_report": str(verification_path),
                "verification_sha256": sha256(verification_path),
            }
            normalized_report_path = next_candidate_path(
                candidate_dir, f"{item['stem']}.verification", ".json"
            )
            atomic_write_json(normalized_report_path, normalized_report)
            item["output"] = artifact(promoted_output)
            item["verification"] = artifact(normalized_report_path)
            if modern:
                call_for(value, item["active_call"])["status"] = "accepted"
        else:
            item["verification"] = None

        validate_manifest(value)
        atomic_write_json(manifest_path, value)
    except Exception:
        if created_components and promoted_components and promoted_components.exists():
            promoted_components.unlink()
        if normalized_report_path and normalized_report_path.exists():
            normalized_report_path.unlink()
        if created_promoted_output and promoted_output and promoted_output.exists():
            promoted_output.unlink()
        raise
    print(f"{item['stem']}: {old_status} -> {args.status}")


def command_sync_prompt(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    item = find_item(value, args.stem)
    guard_active(value, item)
    prompt_path = resolve_path(args.prompt or item["prompt"]["path"])
    skip_hash_paths = {resolve_path(item["prompt"]["path"]), prompt_path}
    validate_manifest(value, skip_hash_paths=skip_hash_paths)
    if not prompt_path.is_file():
        raise JobError(f"prompt is missing: {prompt_path}")

    old_status = item["status"]
    if old_status == "accepted":
        if not args.accepted_output_still_valid:
            raise JobError(
                f"{item['stem']} is accepted; either confirm --accepted-output-still-valid "
                "after rechecking the image, or run reopen --cascade"
            )
    elif args.accepted_output_still_valid:
        raise JobError("--accepted-output-still-valid is only valid for status=accepted")
    else:
        item["status"] = "prompt_ready"
        item["verification"] = None
        output_path = resolve_path(value["output_dir"]) / f"{item['stem']}.png"
        item["output"] = expected_artifact(output_path)

    item["prompt"]["path"] = str(prompt_path)
    refresh_record(item["prompt"])
    validate_manifest(value)
    atomic_write_json(manifest_path, value)
    print(f"synced prompt for {item['stem']}: {old_status} -> {item['status']}")


def command_sync_prompts(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    if not args.changed:
        raise JobError("sync-prompts currently requires --changed")

    changed: list[tuple[dict[str, Any], Path]] = []
    skip_hash_paths: set[Path] = set()
    for item in value.get("items", []):
        prompt_record = item.get("prompt")
        if not isinstance(prompt_record, dict) or not isinstance(prompt_record.get("path"), str):
            continue
        prompt_path = resolve_path(prompt_record["path"])
        if prompt_path.is_file() and sha256(prompt_path) != prompt_record.get("sha256"):
            changed.append((item, prompt_path))
            skip_hash_paths.add(prompt_path)

    validate_manifest(value, skip_hash_paths=skip_hash_paths)
    if not changed:
        print("no changed prompts")
        return

    accepted_changed = [item["stem"] for item, _ in changed if item["status"] == "accepted"]
    if accepted_changed and not args.accepted_output_still_valid:
        raise JobError(
            "changed prompts belong to accepted outputs; recheck and pass "
            "--accepted-output-still-valid, or reopen --cascade: " + ", ".join(accepted_changed)
        )

    output_dir = resolve_path(value["output_dir"])
    transitions: list[str] = []
    for item, prompt_path in changed:
        guard_active(value, item)
        old_status = item["status"]
        if old_status != "accepted":
            item["status"] = "prompt_ready"
            item["verification"] = None
            item["output"] = expected_artifact(output_dir / f"{item['stem']}.png")
        item["prompt"]["path"] = str(prompt_path)
        refresh_record(item["prompt"])
        transitions.append(f"{item['stem']}: {old_status} -> {item['status']}")

    validate_manifest(value)
    atomic_write_json(manifest_path, value)
    print("synced changed prompts:\n" + "\n".join(transitions))


def next_candidate_path(candidate_dir: Path, stem: str, suffix: str) -> Path:
    candidate_dir.mkdir(parents=True, exist_ok=True)
    version = 1
    while True:
        path = candidate_dir / f"{stem}.candidate-v{version}{suffix}"
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            return path
        version += 1


def dependent_closure(value: dict[str, Any], root: dict[str, Any]) -> list[dict[str, Any]]:
    selected = {root["stem"].casefold()}
    changed = True
    while changed:
        changed = False
        for item in value["items"]:
            key = item["stem"].casefold()
            if key in selected:
                continue
            dependencies = {dependency.casefold() for dependency in item_dependencies(item)}
            if dependencies & selected:
                selected.add(key)
                changed = True
    return [item for item in value["items"] if item["stem"].casefold() in selected]


def command_reopen(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    upgrade_manifest_structure(value)
    validate_manifest(value)
    item = find_item(value, args.stem)
    delivery = value["decisions"]["delivery"]
    expected_status = "prompt_accepted" if delivery == "prompt" else "accepted"
    if item["status"] != expected_status:
        raise JobError(f"{item['stem']} is {item['status']}, expected {expected_status}")

    targets = dependent_closure(value, item) if args.cascade else [item]
    if value["schema_version"] >= 5:
        affected = dependent_closure(value, item)
        if len(affected) > 1 and not args.cascade:
            raise JobError("base has downstream items; reopen requires --cascade")
        for target in targets:
            guard_active(value, target, allow_results=True)
    candidate_dir = resolve_path(value["candidate_dir"])
    moved: list[tuple[Path, Path]] = []
    snapshots: list[Path] = []

    try:
        for target in targets:
            status = target["status"]
            if delivery == "prompt":
                if status != "prompt_accepted":
                    continue
                source_path = resolve_path(target["prompt"]["path"])
                snapshot = next_candidate_path(candidate_dir, target["stem"], source_path.suffix)
                shutil.copy2(source_path, snapshot)
                snapshots.append(snapshot)
                target["status"] = "prompt_ready"
            else:
                if status == "accepted":
                    source_path = resolve_path(target["output"]["path"])
                    snapshot = next_candidate_path(candidate_dir, target["stem"], source_path.suffix)
                    shutil.move(str(source_path), str(snapshot))
                    moved.append((source_path, snapshot))
                    snapshots.append(snapshot)
                    if value["schema_version"] >= 5 and target.get("components"):
                        component_path = resolve_path(target["components"]["path"])
                        component_archive = snapshot.with_suffix(".components.json")
                        shutil.move(str(component_path), str(component_archive))
                        moved.append((component_path, component_archive))
                if status not in {"accepted", "generated", "rejected", "returned", "needs_repair", "components_pending", "blocked"}:
                    continue
                target["status"] = "prompt_ready"
                output_path = resolve_path(value["output_dir"]) / f"{target['stem']}.png"
                target["output"] = expected_artifact(output_path)
                target["verification"] = None
                if value["schema_version"] >= 5:
                    target["components"] = None
                    target["active_call"] = None
            refresh_record(target["prompt"])

        validate_manifest(value)
        atomic_write_json(manifest_path, value)
    except Exception:
        for original, snapshot in reversed(moved):
            if snapshot.exists() and not original.exists():
                shutil.move(str(snapshot), str(original))
        raise

    names = ", ".join(target["stem"] for target in targets)
    archives = ", ".join(str(path) for path in snapshots) or "none"
    print(f"reopened {names}; archived: {archives}")


def remap_path(path: Path, old_base: Path, new_base: Path) -> Path:
    try:
        return (new_base / path.relative_to(old_base)).resolve()
    except ValueError:
        return path.resolve()


def command_rebase(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    if value["schema_version"] >= 5:
        raise JobError("schema-5 rebase requires remapping immutable call evidence; unsupported, leave records intact")
    old_source = resolve_path(value.get("source_dir", ""))
    old_prompt = resolve_path(value.get("prompt_dir", old_source / "提示词"))
    old_output = resolve_path(value.get("output_dir", old_source / "ai生成"))
    old_candidate = resolve_path(value.get("candidate_dir", old_source / "candidate"))
    new_source = resolve_path(args.root)
    new_prompt = resolve_path(args.prompt_dir or remap_path(old_prompt, old_source, new_source))
    new_output = resolve_path(args.output_dir or remap_path(old_output, old_source, new_source))
    new_candidate = resolve_path(args.candidate_dir or remap_path(old_candidate, old_source, new_source))

    value["source_dir"] = str(new_source)
    value["prompt_dir"] = str(new_prompt)
    value["output_dir"] = str(new_output)
    value["candidate_dir"] = str(new_candidate)
    style_ref = value.get("style_ref")
    old_style_path: Path | None = None
    new_style_path: Path | None = None
    if style_ref is not None:
        old_style_path = resolve_path(style_ref["path"])
        new_style_path = (
            resolve_path(args.style_ref)
            if args.style_ref
            else remap_path(old_style_path, old_source, new_source)
        )
        style_ref["path"] = str(new_style_path)
        refresh_record(style_ref)

    for item in value.get("items", []):
        source_path = remap_path(resolve_path(item["source"]["path"]), old_source, new_source)
        prompt_path = remap_path(resolve_path(item["prompt"]["path"]), old_prompt, new_prompt)
        old_item_output = resolve_path(item["output"]["path"])
        if is_within(old_item_output, old_candidate):
            output_path = remap_path(old_item_output, old_candidate, new_candidate)
        else:
            output_path = remap_path(old_item_output, old_output, new_output)
        item["source"]["path"] = str(source_path)
        item["prompt"]["path"] = str(prompt_path)
        item["output"]["path"] = str(output_path)
        refresh_record(item["source"])
        refresh_record(item["prompt"])
        refresh_record(item["output"])
        verification = item.get("verification")
        if isinstance(verification, dict):
            old_verification = resolve_path(verification["path"])
            new_verification = remap_path(old_verification, old_candidate, new_candidate)
            verification["path"] = str(new_verification)
            if new_verification.is_file():
                report = load_verification_report(new_verification)
                raw_input = report.get("input")
                if isinstance(raw_input, str):
                    report["input"] = str(remap_path(resolve_path(raw_input), old_output, new_output))
                metrics = report.get("metrics")
                if isinstance(metrics, dict) and isinstance(metrics.get("base"), str):
                    metrics["base"] = str(
                        remap_path(resolve_path(metrics["base"]), old_output, new_output)
                    )
                if (
                    isinstance(metrics, dict)
                    and isinstance(metrics.get("style_ref"), str)
                    and old_style_path is not None
                    and new_style_path is not None
                    and resolve_path(metrics["style_ref"]) == old_style_path
                ):
                    metrics["style_ref"] = str(new_style_path)
                promoted_from = report.get("promoted_from")
                if isinstance(promoted_from, dict):
                    if isinstance(promoted_from.get("input"), str):
                        promoted_from["input"] = str(
                            remap_path(resolve_path(promoted_from["input"]), old_candidate, new_candidate)
                        )
                    if isinstance(promoted_from.get("verification_report"), str):
                        promoted_from["verification_report"] = str(
                            remap_path(
                                resolve_path(promoted_from["verification_report"]),
                                old_candidate,
                                new_candidate,
                            )
                        )
                atomic_write_json(new_verification, report)
            refresh_record(verification)

    upgrade_manifest_structure(value)
    validate_manifest(value)
    atomic_write_json(manifest_path, value)
    print(f"rebased {manifest_path} to {new_source}")


def ready_items(value: dict[str, Any]) -> list[dict[str, Any]]:
    if value.get("schema_version", 0) >= 5 and value["decisions"]["delivery"] != "prompt":
        return workflow_ready(value)
    by_stem = {item["stem"].casefold(): item for item in value["items"]}
    result = []
    delivery = value["decisions"]["delivery"]
    terminal = {"prompt_accepted", "rejected", "blocked"} if delivery == "prompt" else {
        "accepted",
        "rejected",
        "blocked",
    }
    for item in value["items"]:
        if item["status"] in terminal:
            continue
        dependencies = item_dependencies(item)
        dependency_ready = all(by_stem[dep.casefold()]["status"] == "accepted" for dep in dependencies)
        if item["status"] == "pending":
            phase = "write_prompt"
        elif item["status"] == "generated":
            phase = "review_output"
        else:
            phase = "generate"
        if delivery == "prompt":
            dependency_ready = True
            phase = "write_prompt" if item["status"] == "pending" else "review_prompt"
        if dependency_ready and generation_phase_ready(value, item):
            if (
                delivery != "prompt"
                and item["status"] != "pending"
                and requires_meaningful_spec(item)
                and not has_meaningful_spec(item)
            ):
                continue
            result.append(
                {
                    "stem": item["stem"],
                    "kind": item.get("kind", "full_screen_base"),
                    "family": item.get("family", item["stem"]),
                    "base_stem": item.get("base_stem"),
                    "status": item["status"],
                    "phase": phase,
                }
            )
    review_ready = [entry for entry in result if entry["phase"] == "review_output"]
    if review_ready:
        return review_ready
    # Prefer continuing an accepted family to opening another unrelated base.
    return sorted(result, key=lambda entry: (
        0 if entry["base_stem"] else 1, entry["family"].casefold(), entry["stem"].casefold()
    ))


def command_ready(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    validate_manifest(value)
    print(json.dumps({"manifest": str(manifest_path), "ready": ready_items(value)}, ensure_ascii=False, indent=2))


def command_check(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    validate_manifest(value)
    print(f"OK: {manifest_path} ({len(value['items'])} items)")


def command_summary(args: argparse.Namespace) -> None:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    validate_manifest(value)
    counts = Counter(item["status"] for item in value["items"])
    kind_counts = Counter(item.get("kind", "full_screen_base") for item in value["items"])
    result = {
        "manifest": str(manifest_path),
        "manifest_sha256": sha256(manifest_path),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "items": len(value["items"]),
        "status": {status: counts.get(status, 0) for status in sorted(STATUSES)},
        "kind": {kind: kind_counts.get(kind, 0) for kind in sorted(KINDS)},
        "ready": len(ready_items(value)),
        "decisions": value["decisions"],
        "candidate_dir": value.get("candidate_dir", str(resolve_path(value["source_dir"]) / "candidate")),
        "style_ref": value["style_ref"],
    }
    if value["schema_version"] >= 5:
        result["calls"] = call_counts(value)
        result["accepted"] = counts.get("accepted", 0)
        result["handoff"] = [{"id": i["stem"], "status": i["status"],
            "active_call": i.get("active_call"), "reason": i.get("blocked_reason"),
            "dependencies": item_dependencies(i)} for i in value["items"]]
    print(json.dumps(result, ensure_ascii=False, indent=2))


def command_can_finish(args: argparse.Namespace) -> int:
    manifest_path = resolve_path(args.manifest)
    value = load_manifest(manifest_path)
    validate_manifest(value)
    delivery = value["decisions"]["delivery"]
    accepted_status = "prompt_accepted" if delivery == "prompt" else "accepted"
    final_statuses = {accepted_status} if args.require_all_accepted else {
        accepted_status,
        "rejected",
        "blocked",
    }
    unfinished = [item["stem"] for item in value["items"] if item["status"] not in final_statuses]
    if unfinished:
        qualifier = "not accepted" if args.require_all_accepted else "unfinished"
        print(f"NOT READY: {len(unfinished)} {qualifier}: {', '.join(unfinished)}")
        return 3
    if args.require_all_accepted:
        print(f"READY: all {len(value['items'])} items are {accepted_status}")
    else:
        print(f"READY: {len(value['items'])} items are terminal")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    init_parser = subparsers.add_parser("init", help="create a new batch manifest")
    init_parser.add_argument("--source-dir", required=True)
    init_parser.add_argument("--manifest", required=True)
    init_parser.add_argument("--style-ref")
    init_parser.add_argument("--prompt-dir")
    init_parser.add_argument("--output-dir")
    init_parser.add_argument("--candidate-dir")
    init_parser.add_argument("--schema-version", type=int, choices=(4, 5), default=5,
                             help="5 enables call ledger and component gates; 4 is legacy compatibility")
    init_parser.add_argument("--recursive", action="store_true", help="IDs become source-relative paths without extension")
    init_parser.add_argument("--exclude-dir", action="append", default=[], help="additional input subdirectory to exclude")
    init_parser.add_argument("--page-limit", type=int, default=3)
    init_parser.add_argument("--batch-limit", type=int, help="total AI submissions across all pages and versions")
    init_parser.add_argument("--budget-note", help="user's explicit budget authorization, recorded once for the batch")
    init_parser.add_argument("--decision", action="append", default=[], metavar="KEY=VALUE")
    init_parser.set_defaults(handler=command_init, mutates_manifest=True)

    configure_parser = subparsers.add_parser("configure", help="set one item's UI type and screen spec")
    configure_parser.add_argument("manifest")
    configure_parser.add_argument("--stem", required=True)
    configure_parser.add_argument("--kind", choices=sorted(KINDS))
    configure_parser.add_argument("--family")
    configure_parser.add_argument("--base-stem")
    configure_parser.add_argument("--surface", choices=sorted(SURFACES))
    configure_parser.add_argument("--depends-on", action="append")
    configure_parser.add_argument("--changed-region", action="append")
    configure_parser.add_argument("--semantic-changed-region", action="append")
    configure_parser.add_argument("--expected-width", type=int)
    configure_parser.add_argument("--expected-height", type=int)
    configure_parser.add_argument("--text", action="append")
    configure_parser.add_argument("--value", action="append")
    configure_parser.add_argument("--state", action="append")
    configure_parser.add_argument("--note", action="append")
    configure_parser.add_argument("--allow-reopen", action="store_true")
    configure_parser.set_defaults(handler=command_configure, mutates_manifest=True)

    mark_parser = subparsers.add_parser("mark", help="set one item's status and refresh hashes")
    mark_parser.add_argument("manifest")
    mark_parser.add_argument("--stem", required=True)
    mark_parser.add_argument("--status", required=True, choices=sorted(STATUSES))
    mark_parser.add_argument("--prompt")
    output_group = mark_parser.add_mutually_exclusive_group()
    output_group.add_argument("--output")
    output_group.add_argument(
        "--promote-from",
        help="verified candidate file copied to the formal same-stem PNG only when acceptance succeeds",
    )
    mark_parser.add_argument("--verification", help="successful JSON receipt from verify_ui_output.py --report")
    mark_parser.add_argument("--allow-reopen", action="store_true")
    mark_parser.add_argument("--reason", help="actual limitation when blocking a schema-5 item")
    mark_parser.set_defaults(handler=command_mark, mutates_manifest=True)

    sync_prompt_parser = subparsers.add_parser(
        "sync-prompt", help="refresh one prompt hash after a policy or prompt rewrite"
    )
    sync_prompt_parser.add_argument("manifest")
    sync_prompt_parser.add_argument("--stem", required=True)
    sync_prompt_parser.add_argument("--prompt")
    sync_prompt_parser.add_argument(
        "--accepted-output-still-valid",
        action="store_true",
        help="keep an accepted image only after rechecking it against the new prompt policy",
    )
    sync_prompt_parser.set_defaults(handler=command_sync_prompt, mutates_manifest=True)

    sync_prompts_parser = subparsers.add_parser(
        "sync-prompts", help="atomically refresh every prompt whose recorded hash changed"
    )
    sync_prompts_parser.add_argument("manifest")
    sync_prompts_parser.add_argument(
        "--changed",
        action="store_true",
        help="select every existing prompt whose current hash differs from the manifest",
    )
    sync_prompts_parser.add_argument(
        "--accepted-output-still-valid",
        action="store_true",
        help="keep accepted images only after rechecking all affected outputs against the new prompts",
    )
    sync_prompts_parser.set_defaults(handler=command_sync_prompts, mutates_manifest=True)

    reopen_parser = subparsers.add_parser("reopen", help="archive and reopen an accepted item")
    reopen_parser.add_argument("manifest")
    reopen_parser.add_argument("--stem", required=True)
    reopen_parser.add_argument("--cascade", action="store_true", help="also invalidate every dependent item")
    reopen_parser.set_defaults(handler=command_reopen, mutates_manifest=True)

    rebase_parser = subparsers.add_parser("rebase", help="move manifest paths to another computer/root")
    rebase_parser.add_argument("manifest")
    rebase_parser.add_argument("--root", required=True, help="new source image directory")
    rebase_parser.add_argument("--style-ref")
    rebase_parser.add_argument("--prompt-dir")
    rebase_parser.add_argument("--output-dir")
    rebase_parser.add_argument("--candidate-dir")
    rebase_parser.set_defaults(handler=command_rebase, mutates_manifest=True)

    for name, help_text, handler in (
        ("ready", "list dependency-ready items", command_ready),
        ("check", "validate manifest, hashes, dependencies, and artifacts", command_check),
        ("summary", "print validated status and kind counts", command_summary),
        ("can-finish", "return 0 only when every item is terminal", command_can_finish),
    ):
        subparser = subparsers.add_parser(name, help=help_text)
        subparser.add_argument("manifest")
        if name == "can-finish":
            subparser.add_argument(
                "--require-all-accepted",
                action="store_true",
                help="return 0 only when every item is accepted",
            )
        subparser.set_defaults(handler=handler)
    add_workflow_parsers(subparsers)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        if getattr(args, "mutates_manifest", False):
            with manifest_lock(resolve_path(args.manifest)):
                result = args.handler(args)
        else:
            result = args.handler(args)
    except (JobError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    return result if isinstance(result, int) else 0


# 使直接 CLI 执行与作为模块测试共享同一个 JobError/校验实现。
sys.modules.setdefault("ui_style_job", sys.modules[__name__])
from ui_workflow import (
    add_workflow_parsers, call_counts, call_for, contract_hash, guard_active,
    image_size, prepare_promotion, validate_copy_report, validate_workflow, workflow_ready,
)


if __name__ == "__main__":
    raise SystemExit(main())
