"""隔离的 schema-5 行为回归；合成图片只验证流程，不代表美术验收。"""
import json
import shutil
import tempfile
from pathlib import Path

from PIL import Image
import ui_style_job as j
from verify_ui_output import convert_regions, outside_change_ratio
from adversarial_self_test import (
    run, expect_success, expect_failure, write_image, verification_command,
    CORE_CHECKS, JOB_SCRIPT, VERIFY_SCRIPT,
)


def run_tests():
    passed = []
    with tempfile.TemporaryDirectory(prefix="ui-workflow-") as temp:
        root = Path(temp)
        source, prompts, final, candidate = [root / name for name in ("source", "prompts", "final", "candidate")]
        style = root / "style.png"
        write_image(style, (60, 90, 120))
        for stem in ("group-a/same", "group-b/same", "repair", "extra"):
            write_image(source / f"{stem}.png", (20, 30, 40))
            prompt = prompts / f"{stem}.md"
            prompt.parent.mkdir(parents=True, exist_ok=True)
            prompt.write_text("保留当前页文字与状态，只修改指定区域。", encoding="utf-8")
        manifest = root / "job.json"

        def ok(*args):
            result = run(JOB_SCRIPT, *args)
            expect_success(result, str(args[0]))
            return result.stdout

        def fail(text, *args):
            expect_failure(run(JOB_SCRIPT, *args), str(args[0]), text)

        def load():
            return json.loads(manifest.read_text(encoding="utf-8"))

        def item(stem):
            return j.find_item(load(), stem)

        def plan(stem, **updates):
            value = {"route": "first_redraw", "method": "full_screen_generate",
                "edit_object": str(source / f"{stem}.png"), "scope": "当前层首次风格重绘",
                "tool": "image_gen", "base_compatibility": "已核对原图，布局和未变化状态一致"}
            value.update(updates)
            path = root / "plan.json"
            path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
            return path

        def begin(stem, **updates):
            output = ok("begin", manifest, "--stem", stem, "--plan", plan(stem, **updates))
            return json.loads(output)

        def component_file(stem):
            state = item(stem)
            path = root / "components.json"
            path.write_text(json.dumps({"schema_version": 1, "item_id": stem,
                "image_sha256": state["output"]["sha256"], "source_sha256": state["source"]["sha256"],
                "spec_sha256": j.canonical_json_sha256(state["spec"]), "coordinate_space": "source",
                "canvas_size": state["source_size"], "components": [
                    {"id": "C01", "name": "状态入口", "role": "button", "state": "禁用", "bounds": [0, 0, 2, 2]}],
                "review_note": "对照当前候选逐项同步，入口状态保持。"}, ensure_ascii=False), encoding="utf-8")
            return path

        def promote(stem, receipt):
            return ok("mark", manifest, "--stem", stem, "--status", "accepted",
                      "--promote-from", item(stem)["output"]["path"], "--verification", receipt)

        def verify(stem, base=None):
            state = item(stem)
            receipt = Path(state["output"]["path"]).with_suffix(".review.json")
            args = verification_command(Path(state["output"]["path"]), candidate, style,
                CORE_CHECKS, ["圆角与材质一致"], "未发现", manifest, stem, receipt, base)
            result = run(VERIFY_SCRIPT, *args)
            expect_success(result, "schema-7 verification")
            ok("review", manifest, "--call-id", state["active_call"], "--verification", receipt)
            return receipt

        ok("init", "--source-dir", source, "--manifest", manifest, "--recursive",
           "--style-ref", style, "--prompt-dir", prompts, "--output-dir", final,
           "--candidate-dir", candidate, "--batch-limit", 5, "--budget-note", "用户明确授权整批最多5次",
           "--decision", "delivery=image", "--decision", "target=keep", "--decision", "layout=in_place",
           "--decision", "language=original", "--decision", "style=reference")
        assert {i["stem"] for i in load()["items"]} == {"group-a/same", "group-b/same", "repair", "extra"}
        passed.append("recursive IDs preserve same filenames in separate directories")

        copied = json.loads(ok("copy-final", manifest, "--stem", "group-a/same",
            "--source", source / "group-a/same.png", "--authorization", "用户要求这张定稿原样复制",
            "--review-note", "定稿与目标页内容和状态一致"))
        assert j.sha256(Path(copied["result"]["path"])) == j.sha256(source / "group-a/same.png")
        fail("component list", "mark", manifest, "--stem", "group-a/same", "--status", "accepted",
             "--promote-from", copied["result"]["path"], "--verification", copied["verification"])
        assert json.loads(ok("summary", manifest))["accepted"] == 0
        ok("sync-components", manifest, "--stem", "group-a/same", "--file", component_file("group-a/same"))
        promote("group-a/same", copied["verification"])
        assert item("group-a/same")["origin"] == "exact_copy"
        assert j.sha256(final / "group-a/same.png") == j.sha256(source / "group-a/same.png")
        expect_success(run(VERIFY_SCRIPT, "--input", final / "group-a/same.png",
            "--role", "final", "--output-dir", final, "--stem", "group-a/same"),
            "recursive stable ID final verification")
        assert json.loads(ok("summary", manifest))["calls"]["ai_submissions"] == 0
        passed.append("approved exact copy passes hash acceptance without consuming AI budget")
        passed.append("image approval without synchronized components never counts as complete")

        ok("configure", manifest, "--stem", "group-b/same", "--kind", "same_family_variant",
           "--base-stem", "group-a/same", "--state", "入口状态从可用变为禁用",
           "--semantic-changed-region", "0,0,2,2")
        call = begin("group-b/same", route="family_extension", method="full_canvas_edit",
                     edit_object=str(final / "group-a/same.png"), scope="只改变指定入口状态")
        fail("unresolved call", "begin", manifest, "--stem", "group-b/same",
             "--plan", plan("group-b/same"))
        # 模拟原始结果已保存、但清单返回登记前中断。
        shutil.copy2(final / "group-a/same.png", call["raw_path"])
        ok("recover", manifest, "--call-id", call["id"])
        ok("recover", manifest, "--call-id", call["id"])
        assert len(load()["calls"]) == 2 and item("group-b/same")["status"] == "returned"
        assert json.loads(ok("ready", manifest))["ready"][0]["phase"] == "review_output"
        passed.append("interrupted return recovers owned raw bytes idempotently without another call")

        receipt = verify("group-b/same", final / "group-a/same.png")
        assert json.loads(receipt.read_text(encoding="utf-8"))["verification_schema_version"] == 7
        reusable = run(VERIFY_SCRIPT, "--input", call["raw_path"], "--manifest", manifest,
            "--manifest-stem", "group-b/same", "--method", "full_canvas_edit",
            "--style-ref", style, "--base", final / "group-a/same.png", "--region", "0,0,2,2",
            "--reuse-review", receipt)
        expect_success(reusable, "unchanged evidence reuse")
        passed.append("unchanged image and bound inputs can reuse observed review evidence")
        ok("sync-components", manifest, "--stem", "group-b/same", "--file", component_file("group-b/same"))
        component = Path(item("group-b/same")["components"]["path"])
        saved_component = component.read_bytes()
        component.write_text("{}", encoding="utf-8")
        fail("hash changed", "mark", manifest, "--stem", "group-b/same", "--status", "accepted",
             "--promote-from", call["raw_path"], "--verification", receipt)
        component.write_bytes(saved_component)
        base = final / "group-a/same.png"
        saved_base = base.read_bytes()
        write_image(base, (90, 80, 70))
        fail("hash changed", "mark", manifest, "--stem", "group-b/same", "--status", "accepted",
             "--promote-from", call["raw_path"], "--verification", receipt)
        base.write_bytes(saved_base)
        promote("group-b/same", receipt)
        passed.append("copied final unlocks cross-directory dependents; stale base/list blocks promotion")

        for _ in range(2):
            call = begin("repair")
            ok("return-result", manifest, "--call-id", call["id"], "--result", source / "repair.png")
            ok("review", manifest, "--call-id", call["id"], "--defect", "progress-fill",
               "--outcome", "no_improvement", "--note", "填充长度未向目标改善")
        changed_prompt = prompts / "repair.md"
        changed_prompt.write_text("换一种措辞描述同一个修正。", encoding="utf-8")
        ok("sync-prompt", manifest, "--stem", "repair")
        fail("stop-loss", "begin", manifest, "--stem", "repair", "--plan", plan("repair"))
        fail("stop-loss", "begin", manifest, "--stem", "repair",
             "--plan", plan("repair", diagnosis="精度不稳定", substantive_change="只是再次强调"))
        fail("stop-loss", "begin", manifest, "--stem", "repair",
             "--plan", plan("repair", scope="仅重绘当前层风格",
                          diagnosis="尚未改善", substantive_change="仅改写范围描述，实际范围不变"))
        ok("configure", manifest, "--stem", "repair", "--semantic-changed-region", "0,0,2,2")
        call = begin("repair", route="geometric_fix", method="full_canvas_edit",
            scope="仅修复进度填充区域，保护已验收文字",
            diagnosis="整屏重绘改变已通过内容，改为局部编辑",
            substantive_change="从整屏生成改为编辑已有候选",
            edit_object=item("repair")["output"]["path"] if item("repair")["output"]["sha256"] else str(source / "repair.png"))
        ok("return-result", manifest, "--call-id", call["id"], "--result", source / "repair.png")
        ok("review", manifest, "--call-id", call["id"], "--defect", "progress-fill",
           "--outcome", "improved", "--note", "填充有改善，但仍未达标")
        fail("budget exhausted", "begin", manifest, "--stem", "repair", "--plan", plan("repair"))
        passed.append("two unchanged failures require diagnosis and a substantive route/input/scope change")
        passed.append("prompt rewrites do not reset page/version call budget")

        ok("new-version", manifest, "--stem", "repair", "--version", "v2", "--limit", 2,
           "--authorization", "用户明确批准返工v2最多2次")
        call = begin("repair")
        ok("recover", manifest, "--call-id", call["id"], "--resolution", "failed",
           "--note", "工具明确返回失败，没有产物")
        fail("batch budget exhausted", "begin", manifest, "--stem", "extra", "--plan", plan("extra"))
        summary = json.loads(ok("summary", manifest))
        assert summary["accepted"] == 2
        assert summary["calls"]["ai_submissions"] == 5
        assert sum(summary["status"].values()) == len(load()["items"])
        assert summary["handoff"] == [{"id": i["stem"], "status": i["status"],
            "active_call": i.get("active_call"), "reason": i.get("blocked_reason"),
            "dependencies": j.item_dependencies(i)} for i in load()["items"]]
        passed.append("new authorized version retains total batch usage; progress and handoff share state")

        fail("requires --cascade", "reopen", manifest, "--stem", "group-a/same")
        ok("reopen", manifest, "--stem", "group-a/same", "--cascade")
        assert item("group-a/same")["status"] == item("group-b/same")["status"] == "prompt_ready"
        assert json.loads(ok("summary", manifest))["accepted"] == 0
        assert not (final / "group-a/same.components.json").exists()
        assert json.loads(ok("summary", manifest))["calls"]["ai_submissions"] == 5
        passed.append("reopen cascades image/list invalidation without resetting call history")

        call = begin("group-a/same", route="exact_copy", method="exact_copy",
            tool="filesystem-copy", authorization="用户要求继续原样复制",
            tool_rule="只复制原始字节", scope="原样复制已确认定稿")
        shutil.copy2(source / "group-a/same.png", call["raw_path"])
        ok("recover", manifest, "--call-id", call["id"])
        assert item("group-a/same")["status"] == "components_pending"
        ok("recover", manifest, "--call-id", call["id"])
        assert item("group-a/same")["status"] == "components_pending"
        passed.append("exact-copy interruption restores hash review without a second copy operation")

        ok("budget", manifest, "--batch-limit", 8, "--authorization", "用户追加批次总额度至8次")
        assert json.loads(ok("summary", manifest))["calls"]["ai_submissions"] == 5
        for defect in ("fill", "mask"):
            call = begin("extra")
            ok("return-result", manifest, "--call-id", call["id"], "--result", source / "extra.png")
            ok("review", manifest, "--call-id", call["id"], "--defect", defect,
               "--outcome", "regression", "--note", "修复一项但破坏另一项")
        fail("stop-loss", "begin", manifest, "--stem", "extra", "--plan", plan("extra"))
        fail("authorization", "begin", manifest, "--stem", "extra",
             "--plan", plan("extra", route="geometric_fix", method="deterministic_geometry"))
        passed.append("repeated fix-A/break-B triggers stop-loss; deterministic work requires authorization")
        passed.append("explicit batch extension preserves all existing usage")

        ok("new-version", manifest, "--stem", "repair", "--version", "v3", "--limit", 2,
           "--authorization", "用户授权验证中断后恢复")
        call_a = begin("repair")
        ok("recover", manifest, "--call-id", call_a["id"], "--resolution", "unrecoverable",
           "--note", "已向原工具核实，当前无法取得结果")
        ok("budget", manifest, "--batch-limit", 9, "--authorization", "用户允许本批次累计9次")
        call_b = begin("repair")
        ok("return-result", manifest, "--call-id", call_a["id"], "--result", source / "repair.png",
           "--note", "原调用迟到结果已找回")
        state = item("repair")
        assert state["active_call"] == call_b["id"] and state["status"] == "generating"
        recovered = j.call_for(load(), call_a["id"])
        assert recovered["historical_return"] is True and Path(recovered["result"]["path"]).is_file()
        assert json.loads(ok("summary", manifest))["calls"]["ai_submissions"] == 9
        passed.append("late historical returns are preserved without replacing the current call")

        ok("budget", manifest, "--batch-limit", 10, "--authorization", "用户授权保留一次输入角色检查额度")
        ok("configure", manifest, "--stem", "extra", "--semantic-changed-region", "0,0,2,2")
        fail("explicitly registered accepted base", "begin", manifest, "--stem", "extra",
             "--plan", plan("extra", route="family_extension", method="full_canvas_edit",
                           edit_object=str(style)))
        fail("not a style image", "begin", manifest, "--stem", "extra",
             "--plan", plan("extra", route="semantic_repair", method="full_canvas_edit",
                           edit_object=str(style)))
        passed.append("style references cannot masquerade as family bases or standalone content canvases")
        call = begin("extra", route="geometric_fix", method="deterministic_geometry",
            tool="authorized_processor", authorization="用户明确允许机械几何修正",
            tool_rule="当前工具允许这项测试操作", operation="只调整指定区域填充",
            diagnosis="整屏编辑引入回归", substantive_change="改用有明确范围的确定性操作")
        changed = root / "all-changed.png"
        write_image(changed, (200, 120, 50))
        ok("return-result", manifest, "--call-id", call["id"], "--result", changed)
        ok("mark", manifest, "--stem", "extra", "--status", "blocked", "--reason", "等待人工核对")
        fail("existing result", "begin", manifest, "--stem", "extra", "--plan", plan("extra"))
        ok("recover", manifest, "--call-id", call["id"], "--note", "继续审查已有返回结果")
        assert item("extra")["status"] == "returned"
        passed.append("blocking an unreviewed result cannot hide it to permit another submission")
        receipt = root / "oversized-region.review.json"
        args = verification_command(Path(call["raw_path"]), candidate, style, CORE_CHECKS,
            ["测试材质"], "未发现", manifest, "extra", receipt, source / "extra.png")
        args[args.index("--method") + 1] = "deterministic_geometry"
        args[args.index("--region") + 1] = "0,0,8,8"
        args += ["--pixel-policy", "exact"]
        expect_success(run(VERIFY_SCRIPT, *args), "standalone oversized diagnostic report")
        fail("regions must match", "review", manifest, "--call-id", call["id"], "--verification", receipt)
        assert item("extra")["status"] == "returned"
        passed.append("standalone geometry cannot widen registered edit regions to fake exact preservation")

        # 归一映射验证使用独立算得的期望边界，不复述实现。
        assert convert_regions([(4, 2, 4, 2)], [8, 8], [16, 24]) == [(8, 6, 8, 6)]
        assert convert_regions([(1, 1, 1, 1)], [3, 3], [8, 8]) == [(2, 2, 4, 4)]
        try:
            convert_regions([(7, 0, 2, 1)], [8, 8], [16, 16])
        except ValueError:
            pass
        else:
            raise AssertionError("source bounds overflow must fail")
        passed.append("source-coordinate regions scale correctly and reject out-of-range constraints")
        assert outside_change_ratio(Image.new("RGBA", (8, 8), (10, 20, 30, 0)),
            Image.new("RGBA", (8, 8), (10, 20, 30, 255)), [(0, 0, 2, 2)], 0) == 1.0
        passed.append("exact outside-region comparison includes transparency changes")
    return passed


if __name__ == "__main__":
    results = run_tests()
    print(f"PASS: {len(results)} workflow checks")
    print("\n".join(f"- {result}" for result in results))
