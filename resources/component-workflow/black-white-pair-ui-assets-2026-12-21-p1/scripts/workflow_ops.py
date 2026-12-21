"""两步任务的本地保存自检、暂停、续跑和已绑定 PNG 权限修复；不调用生图。"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import time
import uuid

try:
    from . import workflow_guard as g, two_stage_workflow as t, result_receipt as r
except ImportError:
    import workflow_guard as g
    import two_stage_workflow as t
    import result_receipt as r


def access_info(path):
    """记录 ACL 事实，不把当前沙箱可读或继承开启冒充桌面用户打开成功。"""
    if os.name != "nt":
        return dict(platform=os.name, mode=oct(Path(path).stat().st_mode & 0o777))
    literal = str(path).replace("'", "''")
    script = """$ErrorActionPreference='Stop'; $a=[System.IO.File]::GetAccessControl('%s');
@{protected=$a.AreAccessRulesProtected; sddl=$a.Sddl;
rules=@($a.Access | ForEach-Object { @{sid=$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value; inherited=$_.IsInherited; type=$_.AccessControlType.ToString(); rights=[int64]$_.FileSystemRights} })} | ConvertTo-Json -Depth 4 -Compress""" % literal
    encoded = base64.b64encode(script.encode("utf-16le")).decode()
    proc = subprocess.run([str(Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"),
                           "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
                          capture_output=True, check=True, timeout=30,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    return json.loads(proc.stdout.decode("utf-8-sig"))


def preflight(parent):
    """在目标父目录创建唯一诊断夹具并保留报告，不创建生产账本或工具回执。"""
    from PIL import Image
    parent = t._root(parent)
    if not parent.is_dir():
        raise g.GuardError("自检父目录必须已存在")
    root = parent / (".ui-assets-preflight-" + uuid.uuid4().hex)
    root.mkdir(mode=0o777)
    report = dict(schema="local-save-preflight-v2", directory=str(root), imagegen_calls=0,
                  storage={"status": "fail"},
                  reader_access={"status": "unknown", "target_account": None,
                                 "reason": "未以目标桌面账户验证有效读取权限"},
                  desktop_open={"status": "unverified"})
    try:
        canvas = Image.new("RGBA", (12, 12), (0, 0, 0, 0))
        canvas.paste((230, 120, 30, 255), (3, 3, 9, 9))
        stream = io.BytesIO(); canvas.save(stream, format="PNG")
        payload = stream.getvalue()
        digest = g.hashlib.sha256(payload).hexdigest()
        candidate, final = root / "temp/C01.preflight.candidate.png", root / "fixture.png"
        r._install_candidate(candidate, url=r.PREFIX + base64.b64encode(payload).decode(),
                             local=None, digest=digest, max_bytes=10000)
        g.commit_candidate(candidate, final, output_mode="透明PNG")
        acl = access_info(final)
        if g.sha256_file(final) != digest or g.sha256_file(candidate) != digest:
            raise g.GuardError("自检保存链路改变了原字节")
        if os.name == "nt" and (acl["protected"] or not any(
                x["inherited"] and x["type"] == "Allow" and x["rights"] & 1 for x in acl["rules"])):
            raise g.GuardError("自检 PNG 未继承读取规则")
        report.update(storage=dict(status="pass", sha256=digest, bytes_unchanged=True), acl=acl)
        report["reader_access"]["observed_inherited_read_sids"] = [x["sid"] for x in acl.get("rules", [])
            if x["inherited"] and x["type"] == "Allow" and x["rights"] & 1]
    except Exception as exc:
        report["error"] = str(exc)
        raise
    finally:
        g.atomic_write_json(root / "report.json", report)
    return report


def pause(output, *, owner, run_id, fencing_token):
    with t.operation_guard(output):
        return _pause_locked(output, owner=owner, run_id=run_id, fencing_token=fencing_token)


def _pause_locked(output, *, owner, run_id, fencing_token):
    """先阻止新预留；保留所有调用状态和锁，允许同一持锁者收尾返回结果。"""
    output, contract = t._contract(output)
    lock_path = output / ".workflow.lock"
    with g._mutation_guard(lock_path):
        g._assert_active_lock(lock_path, owner, run_id, fencing_token)
        marker = output / "workflow-paused.json"
        if marker.exists():
            previous = t._read(marker)
            if previous.get("parent_contract_sha256") != contract["contract_sha256"]:
                raise g.GuardError("暂停记录与当前契约不匹配")
            return previous
        report = dict(schema="workflow-pause-v1", parent_contract_sha256=contract["contract_sha256"],
                      owner=owner, run_id=run_id, created_at=int(time.time()), summary=t.status(output))
        g.atomic_write_json(marker, report)
    return report


def _claim(path, owner, run_id):
    if not path.exists():
        return g.acquire_lock(path, owner, run_id, 1800)
    old = g._read_lock(path)
    if old["owner"] == owner and old["run_id"] == run_id and old["lease_until"] >= int(time.time()):
        return g.refresh_lock(path, owner, run_id, old["fencing_token"], 1800)
    return g.takeover_expired_lock(path, old["owner"], old["run_id"], owner, run_id, 1800)


def resume(output, *, owner, run_id, circuit_reset_reason=None):
    with t.operation_guard(output):
        return _resume_locked(output, owner=owner, run_id=run_id, circuit_reset_reason=circuit_reset_reason)


def _resume_locked(output, *, owner, run_id, circuit_reset_reason=None):
    """确认旧执行者已结束后调用；仅获取合法锁、输出安全动作，不预留或重发。"""
    output, contract = t._contract(output)
    summary = t.status(output)
    marker = output / "workflow-paused.json"
    if marker.exists() and t._read(marker).get("parent_contract_sha256") != contract["contract_sha256"]:
        raise g.GuardError("暂停记录与当前契约不匹配")
    parent = _claim(output / ".workflow.lock", owner, run_id)
    target = summary["next"]
    stage = None
    if target and (Path(target["directory"]) / "component-progress.json").exists():
        stage = _claim(Path(target["directory"]) / ".workflow.lock", owner, run_id)
    # 被跳过的原调用仍可收到回执，需要与父任务一同续租或接管。
    for item in summary.get("blocked", []):
        if item["state"] == "blocked_infrastructure":
            _claim(Path(item["directory"]) / ".workflow.lock", owner, run_id)
    # 任一步失败均保留暂停标记；成功后再次完整对账，旧预留仍只能恢复同一结果。
    summary = t.status(output)
    with g._mutation_guard(output / ".workflow.lock"):
        g._assert_active_lock(output / ".workflow.lock", owner, run_id, parent["fencing_token"])
        if circuit_reset_reason is not None:
            if (not t._direct_first(contract) or not summary.get("circuit_open")
                    or not isinstance(circuit_reset_reason, str) or len(circuit_reset_reason.strip()) < 8):
                raise g.GuardError("重置熔断仅用于已熔断的新路线，须记录实际核对及明确续跑依据")
            reset = output / "timeout-circuit-reset.json"
            report = dict(parent_contract_sha256=contract["contract_sha256"],
                through_sequence=summary["reserved_calls"], reason=circuit_reset_reason.strip(),
                previous=t._read(reset) if reset.exists() else None)
            g.atomic_write_json(reset, report)
        if marker.exists():
            # 留存暂停证据，不删历史。
            archive = output / ("workflow-pause-" + uuid.uuid4().hex + ".json")
            if archive.exists():
                raise g.GuardError("暂停归档路径已存在，保留现场")
            marker.rename(archive)
    summary = t.status(output)
    return dict(parent_lock=parent, stage_lock=stage, summary=summary, imagegen_calls=0)


def repair_access(output, *, apply=False):
    """仅修复父契约与阶段审核历史绑定的 PNG；默认只读，不扫描未知图片。"""
    output, contract = t._contract(output)
    t.status(output)
    bound = {}
    def add(path, digest):
        path = t._root(path)
        if not path.is_relative_to(output) or path.suffix.lower() != ".png":
            raise g.GuardError("绑定 PNG 超出任务目录")
        if path in bound and bound[path] != digest:
            raise g.GuardError("同一路径的证据摘要冲突")
        bound[path] = digest
    for row in contract["rows"]:
        for phase in t.all_stages(row, contract):
            p = t._load_stage(output, contract, row, phase)
            if not p:
                continue
            c = p["components"][0]
            for item in [c, *c.get("rejection_history", [])]:
                if item.get("candidate_path"):
                    add(item["candidate_path"], item["candidate_sha256"])
            if c.get("output_sha256"):
                add(output / "stages" / row["组件编号"] / phase / (row["组件英文名"] + ".png"), c["output_sha256"])
                final = output / (row["组件英文名"] + ".png")
                if phase == t.status(output).get("final_phases", {}).get(row["组件编号"], t._stages(row, contract)[-1]) and final.exists():
                    add(final, c["output_sha256"])
    # 先核对所有目标，避免后面才发现摘要不符时已修改前面的文件。
    for path, digest in bound.items():
        if not path.is_file() or g.sha256_file(path) != digest:
            raise g.GuardError("绑定 PNG 缺失或摘要改变，禁止修复：" + str(path))
        g.assert_png_link_scope(path, bound)
    results = []
    for path, digest in bound.items():
        before = access_info(path)
        if apply:
            g.ensure_png_directory_access(path, allowed_links=bound)
        if g.sha256_file(path) != digest:
            raise g.GuardError("修复期间 PNG 内容改变：" + str(path))
        results.append(dict(path=str(path), sha256=digest, before=before, after=access_info(path) if apply else before))
    return dict(applied=apply, files=results, desktop_open_verified=False, imagegen_calls=0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("preflight", "status", "pause", "resume", "repair-access"):
        cmd = sub.add_parser(name)
        cmd.add_argument("path", type=Path)
        if name in {"pause", "resume"}:
            cmd.add_argument("--owner", required=True)
            cmd.add_argument("--run-id", required=True)
        if name == "pause":
            cmd.add_argument("--fencing-token", required=True)
        if name == "resume":
            cmd.add_argument("--circuit-reset-reason")
        if name == "repair-access":
            cmd.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.command in {"pause", "resume"}:
        kw = dict(owner=args.owner, run_id=args.run_id)
        if args.command == "pause": kw["fencing_token"] = args.fencing_token
        if args.command == "resume": kw["circuit_reset_reason"] = args.circuit_reset_reason
        result = globals()[args.command](args.path, **kw)
    elif args.command == "repair-access": result = repair_access(args.path, apply=args.apply)
    elif args.command == "status": result = t.status(args.path)
    else: result = preflight(args.path)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
