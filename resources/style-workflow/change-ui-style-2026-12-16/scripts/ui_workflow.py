"""schema-5 调用、预算、恢复和组件交付门禁；不调用任何生图工具。"""
from __future__ import annotations

import json
import os
import shutil
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image
import ui_style_job as j


AI_METHODS = {"full_screen_generate", "full_canvas_edit"}
ROUTES = {
    "first_redraw": {"full_screen_generate"},
    "family_extension": {"full_canvas_edit"},
    "semantic_repair": {"full_canvas_edit"},
    "geometric_fix": {"full_canvas_edit", "deterministic_geometry"},
    "exact_copy": {"exact_copy"},
}
OPEN_STATUSES = {"generating", "returned", "components_pending"}


def now():
    return datetime.now(timezone.utc).isoformat()


def image_size(path):
    with Image.open(path) as image:
        return list(image.size)


def contract_hash(item):
    return j.canonical_json_sha256({key: item.get(key) for key in (
        "kind", "family", "base_stem", "depends_on", "surface", "semantic_changed_regions",
        "expected_size", "coordinate_space", "source_size", "origin", "requirement_version")})


def require_modern(value):
    if value.get("schema_version") != 5 or value["decisions"]["delivery"] == "prompt":
        raise j.JobError("this operation requires a schema-5 image/project batch; legacy files are not migrated")


def call_for(value, call_id):
    found = [call for call in value.get("calls", []) if call["id"] == call_id]
    if len(found) != 1:
        raise j.JobError(f"unknown or duplicate call ID: {call_id}")
    return found[0]


def guard_active(value, item, allow_results=False):
    if value.get("schema_version", 0) < 5:
        return
    if any(c["item_id"] == item["stem"] and c["status"] == "submitted" for c in value["calls"]):
        raise j.JobError("unresolved call: recover or verify the original submission before any new work")
    active = call_for(value, item["active_call"]) if item.get("active_call") else None
    if not allow_results and (item["status"] in {"returned", "components_pending"}
            or (active and active["status"] in {"returned", "reviewed"})):
        raise j.JobError("review/synchronize the existing result before changing inputs")


def current_inputs(value, item):
    inputs = {key: dict(item[key]) for key in ("source", "prompt")}
    inputs["style_ref"] = value.get("style_ref")
    inputs["decisions"] = dict(value["decisions"])
    inputs["spec"] = item["spec"]
    inputs["contract_sha256"] = contract_hash(item)
    inputs["dependencies"] = {dep: dict(j.find_item(value, dep)["output"])
                              for dep in j.item_dependencies(item)}
    return inputs


def check_call_inputs(value, item, call):
    if call["inputs"] != current_inputs(value, item):
        raise j.JobError("call inputs are stale; source/prompt/spec/base/contract changed")
    for key in ("source", "prompt", "style_ref"):
        record = call["inputs"].get(key)
        if record and record.get("sha256"):
            j.validate_file(record, f"call.{key}", True, set())
    for dep, record in call["inputs"]["dependencies"].items():
        if j.find_item(value, dep)["status"] != "accepted":
            raise j.JobError(f"call base is no longer accepted: {dep}")
        j.validate_file(record, f"call.dependency.{dep}", True, set())
    # 编辑对象、辅助风格和获准复制件也不能在调用后静默改变。
    for record in call["images"].values():
        j.validate_file(record, "call.image", True, set())


def validate_components(path, item, image_hash):
    data = j.load_verification_report(path)
    expected = {"schema_version": 1, "item_id": item["stem"],
        "image_sha256": image_hash, "source_sha256": item["source"]["sha256"],
        "spec_sha256": j.canonical_json_sha256(item["spec"]),
        "coordinate_space": "source", "canvas_size": item["source_size"]}
    if any(data.get(k) != v for k, v in expected.items()):
        raise j.JobError("component list binding is stale or uses the wrong source coordinate space")
    rows = data.get("components")
    if not isinstance(rows, list) or not rows:
        raise j.JobError("component list requires non-empty components")
    ids = set()
    for row in rows:
        if not isinstance(row, dict) or any(not isinstance(row.get(k), str) or not row[k].strip()
                                           for k in ("id", "name", "role")):
            raise j.JobError("each component requires non-empty id, name and role")
        if row["id"] in ids:
            raise j.JobError("duplicate component ID")
        ids.add(row["id"])
        if "bounds" in row:
            bounds = row["bounds"]
            if not isinstance(bounds, list) or len(bounds) != 4 or not all(type(n) is int for n in bounds):
                raise j.JobError("component bounds require source-canvas x,y,w,h integers")
            x, y, w, h = bounds
            if min(x, y) < 0 or min(w, h) <= 0 or x+w > item["source_size"][0] or y+h > item["source_size"][1]:
                raise j.JobError("component bounds exceed source canvas")
    if not isinstance(data.get("review_note"), str) or not data["review_note"].strip():
        raise j.JobError("component list requires observed synchronization evidence")
    return data


def validate_copy_report(item, report):
    if item.get("origin") != "exact_copy" or report.get("verification_schema_version") != 7:
        raise j.JobError("exact_copy requires separately recorded provenance and schema-7 evidence")
    original = report.get("copy_source")
    j.validate_file(original, "copy source", True, set())
    if report["input_sha256"] != original["sha256"]:
        raise j.JobError("exact copy source/target hash mismatch")
    with Image.open(item["output"]["path"]) as image:
        image.load()
        if image.format != "PNG":
            raise j.JobError("exact-copy output must be a real encoded PNG")
    if not report.get("authorization") or not report.get("review_note"):
        raise j.JobError("exact copy requires authorization and source-state review")
    if report.get("review_inputs") != {
        "source": item["source"], "spec_sha256": j.canonical_json_sha256(item["spec"]),
        "contract_sha256": contract_hash(item)}:
        raise j.JobError("copy review inputs are stale")
    if image_size(Path(item["output"]["path"])) != report.get("metrics", {}).get("size"):
        raise j.JobError("copy dimensions do not match receipt")
    if item.get("expected_size") and item["expected_size"] != report["metrics"]["size"]:
        raise j.JobError("copy does not satisfy expected size")


def validate_call_review(item, call, report):
    if report.get("method") != call["method"]:
        raise j.JobError("review method does not match call provenance")
    if call["method"] not in {"full_canvas_edit", "deterministic_geometry"}:
        return
    metrics = report.get("metrics", {})
    edit = call["images"]["edit_object"]
    if (metrics.get("base") != edit["path"] or metrics.get("base_sha256") != edit["sha256"]):
        raise j.JobError("edit review base must match the actual call edit_object")
    expected_regions = [list(j.parse_region(r)) for r in item["semantic_changed_regions"]]
    if metrics.get("regions") != expected_regions or metrics.get("coordinate_space") != "source":
        raise j.JobError("edit review regions must match the source-coordinate contract")
    if call["method"] == "deterministic_geometry":
        if (report.get("pixel_policy") != "exact" or metrics.get("pixel_tolerance") != 0
                or metrics.get("max_outside_change") != 0 or metrics.get("outside_change_ratio") != 0):
            raise j.JobError("deterministic geometry requires exact zero-tolerance preservation outside its regions")


def validate_workflow(value):
    if value["decisions"]["delivery"] == "prompt":
        return
    budget = value.get("budget", {})
    if type(budget.get("page_limit")) is not int or budget["page_limit"] < 0:
        raise j.JobError("invalid page budget")
    if budget.get("batch_limit") is not None and (type(budget["batch_limit"]) is not int or budget["batch_limit"] < 0):
        raise j.JobError("invalid batch budget")
    calls = value.get("calls")
    if not isinstance(calls, list):
        raise j.JobError("schema-5 calls must be an array")
    ids = set()
    sequences = Counter()
    for call in calls:
        if not isinstance(call, dict) or not isinstance(call.get("id"), str) or call["id"] in ids:
            raise j.JobError("call IDs must be unique")
        ids.add(call["id"])
        owner = j.find_item(value, call["item_id"])
        if call.get("version") not in owner["versions"]:
            raise j.JobError("call has unknown requirement version")
        key = (call["item_id"], call["version"])
        sequences[key] += 1
        if call.get("sequence") != sequences[key]:
            raise j.JobError("call sequence does not match authoritative ledger")
        if call.get("status") not in {"submitted", "returned", "needs_repair", "reviewed", "accepted", "failed", "unrecoverable"}:
            raise j.JobError("invalid call status")
        expected_raw = j.resolve_path(value["candidate_dir"]) / "calls" / call["id"] / "raw.png"
        if j.resolve_path(call["raw_path"]) != expected_raw:
            raise j.JobError("call result ownership/path mismatch")
        if call.get("result"):
            j.validate_file(call["result"], "raw result", True, set())
        if call.get("snapshot"):
            j.validate_file(call["snapshot"], "input snapshot", True, set())
    for item in value["items"]:
        if item.get("coordinate_space") != "source" or item.get("source_size") != image_size(Path(item["source"]["path"])):
            raise j.JobError("source coordinate space/size is stale")
        if item.get("origin") not in {"ai", "exact_copy", "deterministic"}:
            raise j.JobError("invalid artifact origin")
        if item.get("active_call"):
            call = call_for(value, item["active_call"])
            if call["item_id"] != item["stem"]:
                raise j.JobError("active call belongs to another item")
            if item["status"] in {"returned", "needs_repair", "components_pending", "accepted"}:
                if not call.get("result") or item["output"]["sha256"] != call["result"]["sha256"]:
                    raise j.JobError("output is not owned by the active call")
        elif item["status"] in OPEN_STATUSES | {"needs_repair", "accepted"}:
            raise j.JobError("state requires a recorded active call")
        if item["status"] in {"returned", "needs_repair", "components_pending"}:
            j.validate_file(item["output"], "candidate", True, set())
            if not j.is_within(j.resolve_path(item["output"]["path"]), j.resolve_path(value["candidate_dir"])):
                raise j.JobError("unaccepted output must stay in candidate_dir")
        if item["status"] == "accepted":
            call = call_for(value, item["active_call"])
            check_call_inputs(value, item, call)
            j.validate_file(item.get("components"), "accepted component list", True, set())
            validate_components(Path(item["components"]["path"]), item, item["output"]["sha256"])
            if Path(item["components"]["path"]) != Path(item["output"]["path"]).with_suffix(".components.json"):
                raise j.JobError("formal image and component list must have matching names")
            report = j.load_verification_report(Path(item["verification"]["path"]))
            validate_call_review(item, call, report)
            if report.get("components_sha256") != item["components"]["sha256"]:
                raise j.JobError("accepted component list is not bound to its verification")


def call_counts(value):
    ai = [c for c in value["calls"] if c["method"] in AI_METHODS]
    return {"total": len(value["calls"]), "ai_submissions": len(ai),
            "by_return_status": dict(Counter(c["status"] for c in value["calls"])),
            "batch_limit": value["budget"]["batch_limit"]}


def budget_problem(value, item):
    calls = [c for c in value["calls"] if c["method"] in AI_METHODS]
    limit = value["budget"]["batch_limit"]
    if limit is not None and len(calls) >= limit:
        return "batch budget exhausted"
    used = sum(c["item_id"] == item["stem"] and c["version"] == item["requirement_version"] for c in calls)
    if used >= item["versions"][item["requirement_version"]]["limit"]:
        return "page/version budget exhausted"
    return None


def stop_reason(value, item):
    reviews = [c["review"] for c in value["calls"]
               if c["item_id"] == item["stem"] and c.get("review")]
    if len(reviews) < 2:
        return None
    first, second = reviews[-2:]
    if first.get("outcome") == second.get("outcome") == "no_improvement" and first.get("defect") == second.get("defect"):
        return "same defect failed twice without improvement"
    if first.get("outcome") == second.get("outcome") == "regression":
        return "repeated fix-A/break-B regression"
    return None


def workflow_ready(value):
    result = []
    for item in value["items"]:
        unresolved = any(c["item_id"] == item["stem"] and c["status"] == "submitted" for c in value["calls"])
        status = item["status"]
        if unresolved:
            phase = "recover_call"
        elif status in {"accepted", "blocked", "rejected"}:
            continue
        elif status == "returned":
            phase = "review_output"
        elif status == "components_pending":
            phase = "promote" if item.get("components") else "sync_components"
        elif not all(j.find_item(value, dep)["status"] == "accepted" for dep in j.item_dependencies(item)):
            continue
        elif status == "needs_repair" and stop_reason(value, item):
            phase = "diagnose"
        elif budget_problem(value, item) and item.get("origin") == "ai":
            phase = "budget_exhausted"
        else:
            phase = "write_prompt" if status == "pending" else "generate"
        if j.generation_phase_ready(value, item):
            result.append({"stem": item["stem"], "status": status, "phase": phase,
                           "active_call": item.get("active_call")})
    priority = {"recover_call": 0, "review_output": 1, "sync_components": 1, "promote": 1}
    return sorted(result, key=lambda row: (priority.get(row["phase"], 2), row["stem"]))


def load_job(args, validate=True):
    path = j.resolve_path(args.manifest)
    value = j.load_manifest(path)
    require_modern(value)
    if validate:
        j.validate_manifest(value)
    return path, value


def begin_call(value, item, plan):
    guard_active(value, item)
    if item["status"] not in {"pending", "prompt_ready", "needs_repair", "blocked"}:
        raise j.JobError("item is not ready for a new call")
    if not all(j.find_item(value, dep)["status"] == "accepted" for dep in j.item_dependencies(item)):
        raise j.JobError("actual dependencies must be accepted")
    if not j.generation_phase_ready(value, item):
        raise j.JobError("earlier configured stages are not terminal")
    if j.requires_meaningful_spec(item) and not j.has_meaningful_spec(item):
        raise j.JobError("dependent item requires an exact delta spec")
    method = plan.get("method")
    if method not in ROUTES.get(plan.get("route"), set()):
        raise j.JobError("route and method do not match")
    if plan["route"] == "family_extension" and not item.get("base_stem"):
        raise j.JobError("family_extension requires an explicitly registered accepted base")
    if item["kind"] in j.DEPENDENT_KINDS and method == "full_screen_generate":
        raise j.JobError("dependent page must use its accepted canvas")
    if item.get("origin") == "exact_copy" and method != "exact_copy" and not plan.get("authorization"):
        raise j.JobError("an approved exact-copy page requires explicit rework authorization before editing")
    for field in ("scope", "tool", "base_compatibility"):
        if not isinstance(plan.get(field), str) or not plan[field].strip():
            raise j.JobError(f"plan requires {field}")
    if method in AI_METHODS:
        reason = budget_problem(value, item)
        if reason:
            raise j.JobError(reason)
        j.validate_file(item["prompt"], "prompt", True, set())
    else:
        for field in ("authorization", "tool_rule"):
            if not isinstance(plan.get(field), str) or not plan[field].strip():
                raise j.JobError(f"non-AI route requires explicit {field}")
    if method in {"full_canvas_edit", "deterministic_geometry"} and not item.get("semantic_changed_regions"):
        raise j.JobError("edits require bounded semantic_changed_regions in source coordinates")
    if method == "deterministic_geometry" and not plan.get("operation"):
        raise j.JobError("deterministic geometry requires an operation description")
    if not isinstance(plan.get("edit_object"), str) or not Path(plan["edit_object"]).is_file():
        raise j.JobError("plan requires an existing unique edit_object")
    images = {"edit_object": j.artifact(j.resolve_path(plan["edit_object"])),
              "content": dict(item["source"])}
    if plan["route"] == "first_redraw" and images["edit_object"]["sha256"] != item["source"]["sha256"]:
        raise j.JobError("first redraw must edit the target source, not the style reference")
    if value.get("style_ref"):
        images["style"] = dict(value["style_ref"])
    previous = [c for c in value["calls"] if c["item_id"] == item["stem"]]
    if item.get("base_stem"):
        base = j.find_item(value, item["base_stem"])["output"]
        images["base"] = dict(base)
        allowed = {base["sha256"]}
        allowed.update(c["result"]["sha256"] for c in previous if c.get("result"))
        if method != "exact_copy" and images["edit_object"]["sha256"] not in allowed:
            raise j.JobError("edit object must be the accepted base or this item's recorded candidate")
    elif method in {"full_canvas_edit", "deterministic_geometry"}:
        allowed = {item["source"]["sha256"]}
        allowed.update(c["result"]["sha256"] for c in previous if c.get("result"))
        if images["edit_object"]["sha256"] not in allowed:
            raise j.JobError("standalone edit object must be this item's source or recorded candidate, not a style image")
    if previous and previous[-1]["plan"].get("tool") != plan["tool"] and not plan.get("authorization"):
        raise j.JobError("tool/model route change requires explicit authorization")
    signature = {"images": {k: v["sha256"] for k, v in images.items()},
                 "regions": [list(j.parse_region(r)) for r in item.get("semantic_changed_regions", [])],
                 "expected_size": item.get("expected_size"), "method": method, "tool": plan["tool"]}
    reason = stop_reason(value, item)
    if reason and (not plan.get("diagnosis") or not plan.get("substantive_change") or
                   signature == previous[-1]["signature"]):
        raise j.JobError(f"stop-loss: {reason}; diagnose and change input/scope/method, not just prompt wording")
    item["origin"] = "ai" if method in AI_METHODS else ("exact_copy" if method == "exact_copy" else "deterministic")
    call_id = uuid.uuid4().hex
    folder = j.resolve_path(value["candidate_dir"]) / "calls" / call_id
    folder.mkdir(parents=True)
    call = {"id": call_id, "item_id": item["stem"], "version": item["requirement_version"],
        "sequence": 1 + sum(c["item_id"] == item["stem"] and c["version"] == item["requirement_version"] for c in value["calls"]),
        "method": method, "plan": plan, "signature": signature, "images": images,
        "inputs": current_inputs(value, item), "status": "submitted", "created_at": now(),
        "handle": None, "raw_path": str(folder / "raw.png"), "result": None,
        "prompt_text": Path(item["prompt"]["path"]).read_text(encoding="utf-8") if item["prompt"]["sha256"] else None}
    snapshot_path = folder / "inputs.json"
    j.atomic_write_json(snapshot_path, call)
    call["snapshot"] = j.artifact(snapshot_path)
    value["calls"].append(call)
    item.update(status="generating", active_call=call_id, components=None, verification=None)
    item.pop("blocked_reason", None)
    return call


def command_begin(args):
    path, value = load_job(args)
    plan = j.load_verification_report(j.resolve_path(args.plan))
    call = begin_call(value, j.find_item(value, args.stem), plan)
    j.validate_manifest(value)
    j.atomic_write_json(path, value)
    print(json.dumps(call, ensure_ascii=False, indent=2))


def save_return(value, call, source, recovery_note=None):
    item = j.find_item(value, call["item_id"])
    is_current = item.get("active_call") == call["id"]
    raw = Path(call["raw_path"])
    source = j.resolve_path(source)
    if not source.is_file():
        raise j.JobError("returned artifact is missing")
    if call.get("result"):
        if j.sha256(source) != call["result"]["sha256"]:
            raise j.JobError("call already has a different result; do not overwrite raw output")
        if is_current and item["status"] == "blocked" and recovery_note and call["status"] in {"returned", "reviewed"}:
            check_call_inputs(value, item, call)
            item["status"] = "returned" if call["status"] == "returned" else "components_pending"
            item.pop("blocked_reason", None)
        return  # 幂等恢复不退回已经完成的审查或晋级。
    if call["status"] not in {"submitted", "unrecoverable"}:
        raise j.JobError("call is not awaiting a result")
    if call["status"] == "unrecoverable" and not recovery_note:
        raise j.JobError("a late recovered result requires a recovery note")
    if raw.exists() and j.sha256(raw) != j.sha256(source):
        raise j.JobError("owned raw result already exists with different bytes")
    if not raw.exists():
        # 原始字节先落盘；清单写入前中断后，recover 从固定归属路径重新登记。
        temporary = raw.with_name(f".raw-{uuid.uuid4().hex}.tmp")
        try:
            shutil.copy2(source, temporary)
            if j.sha256(temporary) != j.sha256(source):
                raise j.JobError("returned source changed while saving; recover the original result")
            os.replace(temporary, raw)
        finally:
            if temporary.exists():
                temporary.unlink()
    call.update(result=j.artifact(raw), status="returned", returned_at=now(), recovery_note=recovery_note)
    if not is_current:
        call["historical_return"] = True
        return  # 迟到结果仍须保全并登记，但不覆盖该页当前调用、状态或候选。
    item.update(output=j.artifact(raw), status="returned", components=None, verification=None)
    try:
        check_call_inputs(value, item, call)
    except j.JobError as exc:
        item.update(status="blocked", blocked_reason=str(exc))


def command_return(args):
    # 即使输入已变化也先保全返回结果；验收和晋级仍严格检查失效输入。
    path, value = load_job(args, validate=False)
    call = call_for(value, args.call_id)
    if args.handle:
        call["handle"] = args.handle
    save_return(value, call, args.result, args.note)
    j.atomic_write_json(path, value)
    print(f"{call['id']}: {call['status']}; saved {call['raw_path']}")


def command_recover(args):
    path, value = load_job(args, validate=False)
    call = call_for(value, args.call_id)
    if args.handle:
        call["handle"] = args.handle
    if args.result or Path(call["raw_path"]).is_file():
        save_return(value, call, args.result or call["raw_path"], args.note)
        if (call["method"] == "exact_copy" and call["status"] == "returned"
                and j.find_item(value, call["item_id"]).get("active_call") == call["id"]):
            complete_copy_review(value, call)
    elif args.resolution:
        if not (args.note or "").strip():
            raise j.JobError("resolution requires evidence in --note")
        if call["status"] != "submitted":
            raise j.JobError("only an unresolved submission can be resolved")
        call.update(status=args.resolution, resolution_note=args.note, resolved_at=now())
        item = j.find_item(value, call["item_id"])
        item.update(status="blocked", blocked_reason=args.note)
    elif not args.handle:
        print(json.dumps({"call": call, "action": "verify original tool call; do not resubmit"}, ensure_ascii=False, indent=2))
        return
    j.atomic_write_json(path, value)
    print(f"{call['id']}: {call['status']}")


def command_review(args):
    path, value = load_job(args)
    call = call_for(value, args.call_id)
    item = j.find_item(value, call["item_id"])
    if item.get("active_call") != call["id"] or item["status"] != "returned":
        raise j.JobError("review requires this item's current returned result")
    check_call_inputs(value, item, call)
    if args.verification:
        report_path = j.resolve_path(args.verification)
        report = j.load_verification_report(report_path)
        if report.get("verification_schema_version") != 7:
            raise j.JobError("schema-5 calls require schema-7 verification")
        if report.get("method") != call["method"]:
            raise j.JobError("review method does not match call provenance")
        validate_call_review(item, call, report)
        j.validate_verification_report(item, j.artifact(report_path), set(), value.get("style_ref"), True)
        call.update(verification=j.artifact(report_path), status="reviewed",
                    review={"outcome": "passed", "at": now()})
        item["status"] = "components_pending"
    else:
        if not args.defect or not args.note or not args.outcome:
            raise j.JobError("failed review requires --defect, --outcome and --note")
        call.update(status="needs_repair", review={"defect": args.defect,
                    "outcome": args.outcome, "note": args.note, "at": now()})
        item["status"] = "needs_repair"
        item["blocked_reason"] = stop_reason(value, item) or budget_problem(value, item)
    j.atomic_write_json(path, value)
    print(f"{item['stem']}: {item['status']}")


def command_components(args):
    path, value = load_job(args)
    item = j.find_item(value, args.stem)
    if item["status"] != "components_pending":
        raise j.JobError("sync-components requires a passed image review")
    call = call_for(value, item["active_call"])
    check_call_inputs(value, item, call)
    source = j.resolve_path(args.file)
    validate_components(source, item, item["output"]["sha256"])
    target = Path(call["raw_path"]).with_suffix(".components.json")
    if source != target:
        if target.exists() and j.sha256(source) != j.sha256(target):
            raise j.JobError("existing component snapshot differs; use the owned candidate file for an explicit revision")
        shutil.copy2(source, target)
    item["components"] = j.artifact(target)
    j.atomic_write_json(path, value)
    print(f"{item['stem']}: components synchronized, awaiting promotion")


def prepare_promotion(value, item, candidate_path, verification_path):
    # command_mark 已临时设置 accepted；原状态通过已审查调用和绑定清单共同证明。
    call = call_for(value, item.get("active_call"))
    if call["status"] != "reviewed":
        raise j.JobError("promotion requires a passed review of the current call")
    check_call_inputs(value, item, call)
    if j.artifact(candidate_path) != call["result"]:
        raise j.JobError("promote only the registered raw result; conversions need their own authorized operation")
    j.validate_file(call["verification"], "call verification", True, set())
    if j.artifact(verification_path) != call["verification"]:
        raise j.JobError("promotion verification is not the reviewed receipt")
    j.validate_file(item.get("components"), "component list", True, set())
    validate_components(Path(item["components"]["path"]), item, call["result"]["sha256"])
    report = j.load_verification_report(verification_path)
    if report.get("verification_schema_version") != 7 or report.get("method") != call["method"]:
        raise j.JobError("promotion requires matching schema-7 provenance")
    validate_call_review(item, call, report)
    if call["method"] in AI_METHODS and report.get("pixel_policy") == "exact":
        raise j.JobError("AI full-canvas generation cannot certify deterministic exact-pixel preservation")


def complete_copy_review(value, call):
    item = j.find_item(value, call["item_id"])
    check_call_inputs(value, item, call)
    original = Path(call["images"]["edit_object"]["path"])
    report = {"verification_schema_version": 7, "ok": True, "method": "exact_copy",
        "input": call["raw_path"], "input_sha256": call["result"]["sha256"],
        "copy_source": j.artifact(original), "authorization": call["plan"]["authorization"],
        "review_note": call["plan"]["base_compatibility"], "project_validation": {"status": "not_tested"},
        "machine_checks": {"status": "passed", "failures": []},
        "review_inputs": {"source": item["source"], "spec_sha256": j.canonical_json_sha256(item["spec"]),
                         "contract_sha256": contract_hash(item)},
        "metrics": {"size": image_size(original)}}
    if item.get("base_stem"):
        base = j.find_item(value, item["base_stem"])["output"]
        report["metrics"].update(base=base["path"], base_sha256=base["sha256"],
            regions=[list(j.parse_region(r)) for r in item["semantic_changed_regions"]])
    report_path = Path(call["raw_path"]).with_suffix(".review.json")
    j.atomic_write_json(report_path, report)
    j.validate_verification_report(item, j.artifact(report_path), set(), value.get("style_ref"), True)
    call.update(verification=j.artifact(report_path), status="reviewed", review={"outcome": "passed", "at": now()})
    item["status"] = "components_pending"
    return report_path


def command_copy(args):
    path, value = load_job(args)
    item = j.find_item(value, args.stem)
    original = j.resolve_path(args.source)
    with Image.open(original) as image:
        if image.format != "PNG":
            raise j.JobError("exact-copy formal output requires a real PNG; conversion is not an exact copy")
    plan = {"route": "exact_copy", "method": "exact_copy", "edit_object": str(original),
            "scope": "byte-for-byte approved final copy", "tool": "filesystem-copy",
            "base_compatibility": args.review_note, "authorization": args.authorization,
            "tool_rule": "byte copy; no image editing"}
    call = begin_call(value, item, plan)
    j.validate_manifest(value)
    j.atomic_write_json(path, value)
    save_return(value, call, original)
    j.atomic_write_json(path, value)
    report_path = complete_copy_review(value, call)
    j.atomic_write_json(path, value)
    print(json.dumps({"call_id": call["id"], "result": call["result"], "verification": str(report_path),
                      "status": item["status"]}, ensure_ascii=False, indent=2))


def command_new_version(args):
    path, value = load_job(args)
    item = j.find_item(value, args.stem)
    guard_active(value, item)
    if item["status"] == "accepted":
        raise j.JobError("reopen accepted output before an authorized rework version")
    if args.version in item["versions"] or args.limit < 0 or not args.authorization.strip():
        raise j.JobError("new version requires a unique version, non-negative limit and explicit authorization")
    item["versions"][args.version] = {"limit": args.limit, "authorization": args.authorization}
    item["requirement_version"] = args.version
    # 批次上限、失败历史均不重置。
    j.atomic_write_json(path, value)
    print(f"{item['stem']}: new authorized requirement version {args.version}")


def command_budget(args):
    path, value = load_job(args)
    if args.batch_limit < call_counts(value)["ai_submissions"] or not args.authorization.strip():
        raise j.JobError("new total budget must cover existing usage and have explicit authorization")
    value.setdefault("budget_changes", []).append({
        "previous": dict(value["budget"]), "new_total": args.batch_limit,
        "authorization": args.authorization, "at": now()})
    value["budget"]["batch_limit"] = args.batch_limit
    value["budget"]["authorization"] = args.authorization
    j.atomic_write_json(path, value)
    print(f"batch total limit: {args.batch_limit}; historical usage preserved")


def add_workflow_parsers(subparsers):
    specs = [
        ("begin", command_begin, "reserve one call ID and budget before invoking the authorized tool"),
        ("return-result", command_return, "immediately save raw result and register its call ownership"),
        ("recover", command_recover, "recover the original call; never submits a new generation"),
        ("review", command_review, "register image review or a specific failure"),
        ("sync-components", command_components, "validate and bind the matching component list"),
        ("copy-final", command_copy, "copy an explicitly approved PNG byte-for-byte into candidate review"),
        ("new-version", command_new_version, "record explicitly authorized rework; keeps all prior calls and batch usage"),
        ("budget", command_budget, "update explicitly authorized total batch limit without resetting usage"),
    ]
    for name, handler, help_text in specs:
        parser = subparsers.add_parser(name, help=help_text)
        parser.add_argument("manifest")
        parser.set_defaults(handler=handler, mutates_manifest=True)
        if name in {"begin", "sync-components", "copy-final", "new-version"}:
            parser.add_argument("--stem", required=True, help="stable source-relative item ID")
        elif name != "budget":
            parser.add_argument("--call-id", required=True)
        if name == "begin":
            parser.add_argument("--plan", required=True, help="JSON input roles, route, scope and tool; see workflow-state.md")
        elif name in {"return-result", "recover"}:
            parser.add_argument("--result", required=name == "return-result")
            parser.add_argument("--handle", help="actual tool handle if available; never invent one")
            parser.add_argument("--note", help="recovery or resolution evidence")
            if name == "recover":
                parser.add_argument("--resolution", choices=("failed", "unrecoverable"))
        elif name == "review":
            parser.add_argument("--verification")
            parser.add_argument("--defect", help="stable defect class/ID across retries")
            parser.add_argument("--outcome", choices=("improved", "no_improvement", "regression"))
            parser.add_argument("--note")
        elif name == "sync-components":
            parser.add_argument("--file", required=True)
        elif name == "copy-final":
            parser.add_argument("--source", required=True)
            parser.add_argument("--authorization", required=True)
            parser.add_argument("--review-note", required=True, help="observed source-state compatibility of the approved final")
        elif name == "new-version":
            parser.add_argument("--version", required=True)
            parser.add_argument("--limit", type=int, default=3)
            parser.add_argument("--authorization", required=True)
        elif name == "budget":
            parser.add_argument("--batch-limit", type=int, required=True)
            parser.add_argument("--authorization", required=True)
