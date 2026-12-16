#!/usr/bin/env python3
"""Run isolated adversarial regression tests for the UI-style workflow."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image
from ui_style_job import manifest_lock, generation_phase_ready, ready_items, validate_verification_report, artifact, JobError


SCRIPT_DIR = Path(__file__).resolve().parent
JOB_SCRIPT = SCRIPT_DIR / "ui_style_job.py"
VERIFY_SCRIPT = SCRIPT_DIR / "verify_ui_output.py"
CORE_CHECKS = [
    "function_text_values",
    "state_and_layering",
    "composition_and_style",
    "style_reference_fidelity",
    "source_style_residue",
    "component_redesign_completeness",
    "seams_and_color_fringe",
    "safety",
]
REDESIGN_EVIDENCE = [
    ("--redesign-evidence-background", "Current-layer surface uses the target material language."),
    ("--redesign-evidence-subjects", "Current-layer subjects and props use newly designed target forms."),
    ("--redesign-evidence-icons", "Current-layer icons use newly drawn target-style silhouettes."),
    ("--redesign-evidence-text", "Current-layer text uses redesigned typography and effects."),
    ("--redesign-evidence-frames", "Current-layer frames and slots use redesigned target construction."),
    ("--redesign-evidence-buttons", "Current-layer buttons and states use redesigned controls."),
    ("--redesign-evidence-effects", "Current-layer effects and decoration use redesigned target motifs."),
]


def run(script: Path, *arguments: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-X", "utf8", "-B", str(script), *(str(argument) for argument in arguments)],
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
        check=False,
    )


def expect_success(result: subprocess.CompletedProcess[str], label: str) -> None:
    if result.returncode != 0:
        raise AssertionError(f"{label} unexpectedly failed:\n{result.stdout}\n{result.stderr}")


def expect_failure(
    result: subprocess.CompletedProcess[str], label: str, expected_text: str
) -> None:
    combined = result.stdout + result.stderr
    if result.returncode == 0 or expected_text.casefold() not in combined.casefold():
        raise AssertionError(
            f"{label} did not fail as expected ({expected_text!r}):\n{combined}"
        )


def write_image(path: Path, color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (8, 8), color).save(path)


def verification_command(
    candidate: Path,
    candidate_dir: Path,
    style_ref: Path | None,
    checks: list[str],
    anchors: list[str],
    risk: str,
    manifest: Path,
    stem: str,
    report: Path | None = None,
    base: Path | None = None,
) -> list[object]:
    method = "full_canvas_edit" if base else "full_screen_generate"
    command: list[object] = [
        "--input",
        candidate,
        "--role",
        "candidate",
        "--candidate-dir",
        candidate_dir,
        "--method",
        method,
        "--manifest",
        manifest,
        "--manifest-stem",
        stem,
        "--review-note",
        "Compared source, accepted base, and style reference; all specified states remain readable.",
        "--style-risk",
        risk,
    ]
    if style_ref is not None:
        command.extend(("--style-ref", style_ref))
    if base is not None:
        command.extend(("--base", base, "--region", "0,0,2,2"))
        checks = [*checks, "base_visual_continuity", "foreground_base_style_cohesion"]
    for check in checks:
        command.extend(("--visual-check", check))
    for anchor in anchors:
        command.extend(("--style-anchor", anchor))
    for flag, evidence in REDESIGN_EVIDENCE:
        command.extend((flag, evidence))
    if report is not None:
        command.extend(("--report", report))
    return command


def read_manifest(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def item_by_stem(manifest: dict, stem: str) -> dict:
    return next(item for item in manifest["items"] if item["stem"] == stem)


def main() -> int:
    passed: list[str] = []
    with tempfile.TemporaryDirectory(prefix="change-ui-style-adversarial-") as raw_root:
        root = Path(raw_root)
        source_dir = root / "sources"
        prompt_dir = root / "prompts"
        output_dir = root / "final"
        candidate_dir = root / "candidate"
        prompt_dir.mkdir(parents=True)
        candidate_dir.mkdir(parents=True)

        style_ref = source_dir / "style-ref.png"
        write_image(style_ref, (224, 190, 92))
        for index, stem in enumerate((
            "base", "other-base", "popup", "state2", "illegal", "variant", "empty-variant"
        )):
            write_image(source_dir / f"{stem}.png", (30 + index, 60, 90))
            (prompt_dir / f"{stem}.md").write_text(
                f"# {stem}\n\nExact screen-state prompt for {stem}.\n", encoding="utf-8"
            )

        manifest_path = root / "job.json"
        init_result = run(
            JOB_SCRIPT,
            "init",
            "--schema-version", "4",
            "--source-dir",
            source_dir,
            "--manifest",
            manifest_path,
            "--style-ref",
            style_ref,
            "--prompt-dir",
            prompt_dir,
            "--output-dir",
            output_dir,
            "--candidate-dir",
            candidate_dir,
            "--decision",
            "delivery=image",
            "--decision",
            "target=landscape",
            "--decision",
            "layout=in_place",
            "--decision",
            "language=zh-CN",
            "--decision",
            "style=reference-led",
        )
        expect_success(init_result, "manifest init")

        expect_success(
            run(
                JOB_SCRIPT, "configure", manifest_path, "--stem", "base",
                "--expected-width", "8", "--expected-height", "8",
            ),
            "record exact base size",
        )

        empty_spec = run(
            JOB_SCRIPT,
            "configure",
            manifest_path,
            "--stem",
            "empty-variant",
            "--kind",
            "same_family_variant",
            "--base-stem",
            "base",
            "--semantic-changed-region",
            "0,0,2,2",
        )
        expect_failure(empty_spec, "empty variant spec before ready", "requires an exact")
        assert item_by_stem(read_manifest(manifest_path), "empty-variant")["kind"] == "full_screen_base"
        passed.append("dependent variants require an exact delta before becoming ready")

        for arguments in (
            (
                "configure", manifest_path, "--stem", "popup", "--kind", "modal_panel",
                "--base-stem", "base", "--semantic-changed-region", "0,0,8,8",
                "--note", "Add the exact modal foreground and preserve the accepted base.",
            ),
            (
                "configure", manifest_path, "--stem", "state2", "--kind",
                "same_family_variant", "--base-stem", "popup",
                "--semantic-changed-region", "0,0,2,2",
                "--state", "Change the popup confirmation state from unclaimed to claimed.",
            ),
            (
                "configure",
                manifest_path,
                "--stem",
                "variant",
                "--kind",
                "same_family_variant",
                "--base-stem",
                "base",
                "--changed-region",
                "0,0,2,2",
                "--state",
                "Center card changes from unlocked to locked.",
            ),
        ):
            expect_success(run(JOB_SCRIPT, *arguments), f"configure {arguments[3]}")
        manifest = read_manifest(manifest_path)
        assert item_by_stem(manifest, "state2")["surface"] == "panel"
        assert item_by_stem(manifest, "variant")["surface"] == "screen"
        passed.append("same-family variants inherit base surface")

        before_note_only = item_by_stem(read_manifest(manifest_path), "variant")
        preserved = (before_note_only["kind"], before_note_only["base_stem"], before_note_only["surface"])
        expect_success(
            run(
                JOB_SCRIPT, "configure", manifest_path, "--stem", "variant", "--note",
                "Preserve every field not explicitly supplied by this configure call.",
            ),
            "note-only configure",
        )
        after_note_only = item_by_stem(read_manifest(manifest_path), "variant")
        assert (after_note_only["kind"], after_note_only["base_stem"], after_note_only["surface"]) == preserved
        passed.append("configure preserves kind, base, and surface unless explicitly changed")

        ready_before_bases = json.loads(run(JOB_SCRIPT, "ready", manifest_path).stdout)["ready"]
        assert all(entry["kind"] in {"full_screen_base", "loading"} for entry in ready_before_bases)
        assert not any(entry["stem"] == "popup" for entry in ready_before_bases)
        passed.append("popups wait for their actual base before generation")

        illegal_result = run(
            JOB_SCRIPT,
            "configure",
            manifest_path,
            "--stem",
            "illegal",
            "--kind",
            "modal_panel",
            "--base-stem",
            "popup",
            "--semantic-changed-region",
            "0,0,8,8",
            "--note",
            "Add only the foreground modal while preserving the lower screen.",
        )
        expect_failure(illegal_result, "overlay-to-overlay base", "must use a full-screen base")
        passed.append("overlay-to-overlay base is rejected while overlay state variants work")

        (prompt_dir / "popup.md").write_text("# popup\n\nChanged exact popup state.\n", encoding="utf-8")
        (prompt_dir / "state2.md").write_text("# state2\n\nChanged exact follow-up state.\n", encoding="utf-8")
        single_sync = run(
            JOB_SCRIPT, "sync-prompt", manifest_path, "--stem", "popup"
        )
        expect_failure(single_sync, "single sync with two changed hashes", "hash changed")
        batch_sync = run(JOB_SCRIPT, "sync-prompts", manifest_path, "--changed")
        expect_success(batch_sync, "batch prompt sync")
        manifest = read_manifest(manifest_path)
        for stem in ("popup", "state2"):
            assert item_by_stem(manifest, stem)["status"] == "prompt_ready"
        passed.append("multiple changed prompt hashes sync atomically")

        lock_path = manifest_path.with_name(f"{manifest_path.name}.lock")
        lock_path.write_text("pid=adversarial-test\n", encoding="utf-8")
        locked_result = run(
            JOB_SCRIPT, "configure", manifest_path, "--stem", "variant", "--state", "locked"
        )
        expect_failure(locked_result, "concurrent manifest writer", "locked by another writer")
        lock_path.unlink()
        passed.append("concurrent manifest writers are blocked")

        replacement_manifest = root / "replacement.json"
        replacement_lock = replacement_manifest.with_name(f"{replacement_manifest.name}.lock")
        with manifest_lock(replacement_manifest):
            replacement_lock.unlink()
            replacement_lock.write_text("pid=replacement-writer\n", encoding="utf-8")
        assert replacement_lock.read_text(encoding="utf-8") == "pid=replacement-writer\n"
        replacement_lock.unlink()
        passed.append("a writer never removes a replacement lock it does not own")

        candidate = candidate_dir / "base.candidate-v1.png"
        shutil.copy2(source_dir / "base.png", candidate)
        anchors = ["warm gold edging", "rounded blue controls", "soft layered shading"]
        no_style_ref = verification_command(
            candidate,
            candidate_dir,
            None,
            CORE_CHECKS,
            anchors,
            "Checked that source gray bevels and old dark-metal framing do not remain.",
            manifest_path,
            "base",
        )
        expect_failure(
            run(VERIFY_SCRIPT, *no_style_ref), "missing style reference", "requires --style-ref"
        )
        passed.append("AI verification requires a bound style reference")

        missing_fidelity = [check for check in CORE_CHECKS if check != "style_reference_fidelity"]
        expect_failure(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    candidate,
                    candidate_dir,
                    style_ref,
                    missing_fidelity,
                    anchors,
                    "Checked that source gray bevels and old dark-metal framing do not remain.",
                    manifest_path,
                    "base",
                ),
            ),
            "missing style fidelity check",
            "style_reference_fidelity",
        )
        passed.append("style-reference fidelity is an independent hard check")

        expect_failure(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    [],
                    "Checked that source gray bevels and old dark-metal framing do not remain.",
                    manifest_path,
                    "base",
                ),
            ),
            "missing observed style anchors",
            "at least one observed style anchor",
        )
        passed.append("empty style observations are rejected")

        expect_failure(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    anchors,
                    "   ",
                    manifest_path,
                    "base",
                ),
            ),
            "empty style residue check",
            "style risk must record an observation",
        )
        passed.append("blank residue checks are rejected without a word-count gate")

        missing_icon_evidence = verification_command(
            candidate,
            candidate_dir,
            style_ref,
            CORE_CHECKS,
            anchors,
            "Checked that source gray bevels and old dark-metal framing do not remain.",
            manifest_path,
            "base",
        )
        icon_evidence_index = missing_icon_evidence.index("--redesign-evidence-icons")
        del missing_icon_evidence[icon_evidence_index : icon_evidence_index + 2]
        expect_failure(
            run(VERIFY_SCRIPT, *missing_icon_evidence),
            "missing component redesign evidence",
            "component redesign evidence is missing for: icons",
        )
        passed.append("every current-layer component category requires redesign evidence")

        valid_report = candidate_dir / "base.review.json"
        expect_success(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    anchors,
                    "Checked that source gray bevels and old dark-metal framing do not remain.",
                    manifest_path,
                    "base",
                    valid_report,
                ),
            ),
            "complete style evidence",
        )
        receipt = json.loads(valid_report.read_text(encoding="utf-8"))
        assert receipt["verification_schema_version"] == 6
        assert receipt["metrics"]["style_ref"] == str(style_ref.resolve())
        assert set(receipt["visual_review"]["component_redesign_evidence"]) == {
            "background_or_surface",
            "subjects_and_props",
            "icons",
            "text_styling",
            "frames_and_slots",
            "buttons_and_controls",
            "effects_and_decoration",
        }
        passed.append("complete style evidence produces a schema-6 receipt")

        assert receipt["machine_checks"]["status"] == "passed"
        assert receipt["visual_review"]["status"] == "passed"
        assert receipt["visual_review"]["basis"] == "reviewer_observation"
        assert receipt["project_validation"]["status"] == "not_tested"
        passed.append("image receipts distinguish machine, reviewer, and untested project evidence")

        # These synthetic images test receipt mechanics, not artistic quality.
        concise = verification_command(candidate, candidate_dir, style_ref, CORE_CHECKS,
            ["圆角金边"], "未发现", manifest_path, "base")
        concise[concise.index("--review-note") + 1] = "标题与数值一致"
        concise[concise.index("--redesign-evidence-subjects") + 1] = "不适用：本层无角色或道具"
        concise[concise.index("--redesign-evidence-background") + 1] = "继承底图：背景"
        expect_success(run(VERIFY_SCRIPT, *concise), "concise applicable observations")
        passed.append("concise Chinese observations, explicit absence and inheritance are accepted")
        blank = list(concise)
        blank[blank.index("--redesign-evidence-icons") + 1] = "   "
        expect_failure(run(VERIFY_SCRIPT, *blank), "blank category", "evidence is missing for: icons")
        passed.append("not-applicable support does not allow blank category evidence")

        for protected_path in (candidate, source_dir / "base.png", prompt_dir / "base.md", manifest_path, style_ref):
            protected_bytes = protected_path.read_bytes()
            collision = list(concise) + ["--report", protected_path]
            expect_failure(run(VERIFY_SCRIPT, *collision), "report overwrites input", "must not overwrite")
            assert protected_path.read_bytes() == protected_bytes
        passed.append("verification report cannot overwrite candidate, source, prompt, manifest or reference")

        import copy
        candidate_item = copy.deepcopy(item_by_stem(read_manifest(manifest_path), "base"))
        candidate_item["output"] = artifact(candidate)
        for section, replacement, message in (
            ("machine_checks", {"status": "failed"}, "machine checks did not pass"),
            ("machine_checks", [], "machine checks did not pass"),
            ("machine_checks", {"status": "passed", "failures": ["dimension mismatch"]}, "machine checks did not pass"),
            ("visual_review", {**receipt["visual_review"], "status": "failed"}, "visual review did not pass"),
            ("project_validation", {"status": "passed"}, "cannot certify project validation"),
        ):
            invalid = copy.deepcopy(receipt)
            invalid[section] = replacement
            tampered = candidate_dir / "tampered.review.json"
            tampered.write_text(json.dumps(invalid), encoding="utf-8")
            expect_failure(run(JOB_SCRIPT, "mark", manifest_path, "--stem", "base", "--status", "accepted",
                "--promote-from", candidate, "--verification", tampered), section, message)
            assert not (output_dir / "base.png").exists()
        passed.append("new promotion rejects failed sections and false project certification")

        legacy = copy.deepcopy(receipt)
        legacy["verification_schema_version"] = 5
        legacy_path = candidate_dir / "legacy.review.json"
        legacy_path.write_text(json.dumps(legacy), encoding="utf-8")
        validate_verification_report(candidate_item, artifact(legacy_path), set(), read_manifest(manifest_path)["style_ref"])
        expect_failure(run(JOB_SCRIPT, "mark", manifest_path, "--stem", "base", "--status", "accepted",
            "--promote-from", candidate, "--verification", legacy_path), "legacy new promotion", "legacy review schema")
        passed.append("valid legacy receipts remain readable but cannot authorize a new promotion")

        receipt["metrics"]["style_ref_sha256"] = "0" * 64
        valid_report.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        wrong_style_hash = run(
            JOB_SCRIPT,
            "mark",
            manifest_path,
            "--stem",
            "base",
            "--status",
            "accepted",
            "--promote-from",
            candidate,
            "--verification",
            valid_report,
        )
        expect_failure(wrong_style_hash, "stale style reference hash", "style reference hash is stale")
        assert not (output_dir / "base.png").exists()
        assert item_by_stem(read_manifest(manifest_path), "base")["status"] == "prompt_ready"
        passed.append("promotion rejects receipts bound to a stale style reference")

        wrong_size = candidate_dir / "base-wrong-size.candidate-v1.png"
        Image.new("RGB", (7, 8), (20, 20, 20)).save(wrong_size)
        wrong_size_report = candidate_dir / "base-wrong-size.review.json"
        wrong_size_result = run(
            VERIFY_SCRIPT,
            *verification_command(
                wrong_size,
                candidate_dir,
                style_ref,
                CORE_CHECKS,
                anchors,
                "Checked old source styling and confirmed that it does not remain.",
                manifest_path,
                "base",
                wrong_size_report,
            ),
        )
        expect_failure(wrong_size_result, "wrong exact canvas size", "manifest expected_size")
        passed.append("wrong canvas dimensions fail before promotion")

        fake_png = candidate_dir / "fake.candidate-v1.png"
        Image.new("RGB", (8, 8)).save(fake_png, format="JPEG")
        fake_command = verification_command(fake_png, candidate_dir, style_ref, CORE_CHECKS,
            anchors, "未发现", manifest_path, "base")
        expect_failure(run(VERIFY_SCRIPT, *fake_command), "fake PNG encoding", "real encoded PNG")
        passed.append("JPEG bytes renamed PNG fail file validation")

        (prompt_dir / "base.md").write_text(
            "# base\n\nPrompt changed after the verification receipt was issued.\n",
            encoding="utf-8",
        )
        stale_prompt_result = run(
            JOB_SCRIPT,
            "mark",
            manifest_path,
            "--stem",
            "base",
            "--status",
            "accepted",
            "--promote-from",
            candidate,
            "--verification",
            valid_report,
        )
        expect_failure(stale_prompt_result, "changed prompt after verification", "prompt hash changed")
        assert not (output_dir / "base.png").exists()
        passed.append("promotion rejects a prompt changed after verification")
        expect_success(
            run(JOB_SCRIPT, "sync-prompt", manifest_path, "--stem", "base"),
            "sync changed base prompt",
        )

        expect_success(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    anchors,
                    "Checked that source gray bevels and old dark-metal framing do not remain.",
                    manifest_path,
                    "base",
                    valid_report,
                ),
            ),
            "regenerate valid base receipt",
        )
        expect_success(
            run(
                JOB_SCRIPT,
                "mark",
                manifest_path,
                "--stem",
                "base",
                "--status",
                "accepted",
                "--promote-from",
                candidate,
                "--verification",
                valid_report,
            ),
            "accept valid base",
        )

        current = read_manifest(manifest_path)
        assert item_by_stem(current, "other-base")["status"] == "prompt_ready"
        ready_after_base = json.loads(run(JOB_SCRIPT, "ready", manifest_path).stdout)["ready"]
        assert {"popup", "variant", "other-base"} <= {entry["stem"] for entry in ready_after_base}
        assert ready_after_base[0]["base_stem"] == "base"
        assert "state2" not in {entry["stem"] for entry in ready_after_base}
        passed.append("accepted base unlocks its dependents while unrelated bases remain pending")
        staged_policy = copy.deepcopy(current)
        staged_policy["decisions"]["generation_policy"] = "all_stages"
        assert not generation_phase_ready(staged_policy, item_by_stem(staged_policy, "popup"))
        assert not {"popup", "variant"} & {entry["stem"] for entry in ready_items(staged_policy)}
        passed.append("explicit all_stages retains batch-wide stage gating")
        premature = candidate_dir / "state2.candidate-v1.png"
        shutil.copy2(candidate, premature)
        expect_failure(run(JOB_SCRIPT, "mark", manifest_path, "--stem", "state2", "--status", "generated",
            "--output", premature), "premature dependent", "before dependencies were accepted")
        assert item_by_stem(read_manifest(manifest_path), "state2")["status"] == "prompt_ready"
        passed.append("dependency policy does not permit bypassing the immediate unaccepted base")

        variant_candidate = candidate_dir / "variant.candidate-v1.png"
        shutil.copy2(output_dir / "base.png", variant_candidate)
        variant_report = candidate_dir / "variant.review.json"
        expect_success(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    variant_candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    anchors,
                    "Checked that unchanged base chrome stays stable and source styling does not return.",
                    manifest_path,
                    "variant",
                    variant_report,
                    output_dir / "base.png",
                ),
            ),
            "variant verification",
        )
        stale_binding = json.loads(variant_report.read_text(encoding="utf-8"))
        stale_binding["review_inputs"]["spec_sha256"] = "0" * 64
        variant_report.write_text(json.dumps(stale_binding, indent=2) + "\n", encoding="utf-8")
        stale_spec_result = run(
            JOB_SCRIPT,
            "mark",
            manifest_path,
            "--stem",
            "variant",
            "--status",
            "accepted",
            "--promote-from",
            variant_candidate,
            "--verification",
            variant_report,
        )
        expect_failure(stale_spec_result, "stale bound screen spec", "spec hash is stale")
        assert not (output_dir / "variant.png").exists()
        passed.append("promotion rejects receipts bound to a stale screen spec")

        expect_success(
            run(
                VERIFY_SCRIPT,
                *verification_command(
                    variant_candidate,
                    candidate_dir,
                    style_ref,
                    CORE_CHECKS,
                    anchors,
                    "Checked that unchanged base chrome stays stable and source styling does not return.",
                    manifest_path,
                    "variant",
                    variant_report,
                    output_dir / "base.png",
                ),
            ),
            "regenerate valid variant receipt",
        )
        expect_success(
            run(
                JOB_SCRIPT,
                "mark",
                manifest_path,
                "--stem",
                "variant",
                "--status",
                "accepted",
                "--promote-from",
                variant_candidate,
                "--verification",
                variant_report,
            ),
            "accept documented variant",
        )
        passed.append("documented same-family delta can be promoted")

        drift = candidate_dir / "drift.candidate-v1.png"
        Image.new("RGB", (8, 8), (220, 20, 10)).save(drift)
        drift_command = verification_command(drift, candidate_dir, style_ref, CORE_CHECKS,
            anchors, "未发现", manifest_path, "variant", base=output_dir / "base.png")
        diagnostic_result = run(VERIFY_SCRIPT, *drift_command)
        expect_success(diagnostic_result, "diagnostic pixel drift")
        diagnostic_receipt = json.loads(diagnostic_result.stdout)
        assert diagnostic_receipt["warnings"] and diagnostic_receipt["machine_checks"]["status"] == "passed"
        expect_failure(run(VERIFY_SCRIPT, *drift_command, "--pixel-policy", "exact"),
            "exact pixel policy", "outside change ratio")
        passed.append("pixel drift warns diagnostically and fails only under explicit exact policy")
        different_canvas = candidate_dir / "different-canvas.candidate-v1.png"
        Image.new("RGB", (9, 8)).save(different_canvas)
        different_command = verification_command(different_canvas, candidate_dir, style_ref, CORE_CHECKS,
            anchors, "未发现", manifest_path, "variant", base=output_dir / "base.png")
        expect_failure(run(VERIFY_SCRIPT, *different_command), "different base dimensions", "dimensions must match")
        passed.append("diagnostic policy cannot excuse mismatched complete-canvas dimensions")

        popup_candidate = candidate_dir / "popup.candidate-v1.png"
        shutil.copy2(output_dir / "base.png", popup_candidate)
        expect_success(
            run(
                JOB_SCRIPT, "mark", manifest_path, "--stem", "popup", "--status", "generated",
                "--output", popup_candidate,
            ),
            "record generated popup candidate",
        )
        ready_with_candidate = json.loads(run(JOB_SCRIPT, "ready", manifest_path).stdout)["ready"]
        assert [entry["stem"] for entry in ready_with_candidate] == ["popup"]
        assert ready_with_candidate[0]["phase"] == "review_output"
        passed.append("resume prioritizes review of existing candidates before new generation")

        expect_success(
            run(JOB_SCRIPT, "mark", manifest_path, "--stem", "other-base", "--status", "blocked"),
            "terminalize second base before dependent generation",
        )
        expect_success(
            run(JOB_SCRIPT, "mark", manifest_path, "--stem", "illegal", "--status", "blocked"),
            "terminalize unused base before dependent generation",
        )
        expect_success(
            run(JOB_SCRIPT, "mark", manifest_path, "--stem", "empty-variant", "--status", "blocked"),
            "terminalize invalid variant before dependent generation",
        )

        for stem, status in (("popup", "rejected"), ("state2", "blocked")):
            arguments: list[object] = [JOB_SCRIPT, "mark", manifest_path, "--stem", stem, "--status", status]
            if stem == "popup":
                arguments.extend(("--output", popup_candidate))
            expect_success(run(Path(arguments[0]), *arguments[1:]), f"terminalize {stem}")
        expect_success(run(JOB_SCRIPT, "can-finish", manifest_path), "terminal completion mode")
        expect_failure(
            run(JOB_SCRIPT, "can-finish", manifest_path, "--require-all-accepted"),
            "strict all-accepted completion mode",
            "not accepted",
        )
        passed.append("strict completion rejects blocked or rejected items")

        expect_success(run(JOB_SCRIPT, "check", manifest_path), "final isolated manifest check")

    from workflow_self_test import run_tests
    passed.extend(run_tests())
    print(f"PASS: {len(passed)} adversarial checks")
    for check in passed:
        print(f"- {check}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
