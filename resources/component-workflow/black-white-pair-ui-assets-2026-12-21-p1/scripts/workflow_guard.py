#!/usr/bin/env python3
"""校验组件清单、路径、PNG、锁和断点续跑状态。

本脚本只处理结构化数据和文件元数据，不修改图片像素。
"""

from __future__ import annotations

import argparse
import base64
import binascii
import copy
import hashlib
import io
import json
import os
import re
import shutil
import stat
import struct
import sys
import time
import unicodedata
import uuid
import zlib
from contextlib import contextmanager
from pathlib import Path
from typing import Any

try:
    from . import validation_snapshot
except ImportError:
    import validation_snapshot


ASSET_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
HASH_RE = re.compile(r"^[0-9a-f]{64}$")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
HEADERS = ["组件编号", "组件名称", "组件描述", "输出类型", "组件英文名"]
TWO_STAGE_TYPES = {"白底组件", "黑底组件"}
TWO_STAGE_POLICY = "solid-then-alpha-v1"
COMPONENT_POLICY = "component-recovery-v2"
DIRECT_FIRST_POLICY = "transparent-first-v3"
LIST_OUTPUT_TYPES = {"透明PNG", "单图"} | TWO_STAGE_TYPES
ATTEMPT_OUTPUT_TYPES = {"透明PNG", "黑白双联图", "单图"}
OUTPUT_POLICY = "transparent-first-v1"
_TX_ENABLE_FALLBACK = object()
_TX_RESERVE_CALL = object()
_TX_CONFIRM_DISPATCH = object()
_TX_MARK_DONE = object()
_TX_MARK_BLOCKED = object()
_TX_BLOCK_UNDISPATCHED = object()
_TX_REJECT_CONTENT = object()
_TX_DEFER_TIMEOUT = object()
_TX_REQUEUE_TIMEOUT = object()
_TX_UNLOCK = object()
_TX_ARTIFACT_MISSING = object()
_TX_REWORK = object()
_TX_REBUILD_ZERO_CALL = object()
IMAGEGEN_TIMEOUT_SECONDS = 300
WINDOWS_DEVICES = {
    "con",
    "prn",
    "aux",
    "nul",
    *(f"com{i}" for i in range(1, 10)),
    *(f"lpt{i}" for i in range(1, 10)),
}
INTERNAL_ASSET_STEMS = {
    "source-image",
    "component-list",
    "component-progress",
}
CIRCLED_NUMERALS = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
STATUSES = {
    "pending",
    "prepared",
    "call_reserved",
    "dispatched",
    "saved",
    "reviewed",
    "rejected_content",
    "committed",
    "done",
    "blocked_needs_user",
    "blocked_save_path_unavailable",
    "blocked_ownership_uncertain",
    "deferred_timeout",
    "artifact_missing",
    "failed_max_attempts",
}
BLOCKED_STATUSES = {
    "blocked_needs_user",
    "blocked_save_path_unavailable",
    "blocked_ownership_uncertain",
}
ALLOWED_TRANSITIONS = {
    "pending": {"prepared", "blocked_needs_user"},
    "prepared": {"call_reserved", "blocked_needs_user"},
    "call_reserved": {
        "deferred_timeout",
        "blocked_ownership_uncertain",
        "blocked_save_path_unavailable",
    },
    "dispatched": {
        "saved",
        "blocked_save_path_unavailable",
        "blocked_ownership_uncertain",
    },
    "saved": {"reviewed", "rejected_content", "blocked_needs_user"},
    "reviewed": {"committed", "rejected_content"},
    "rejected_content": {"pending", "failed_max_attempts"},
    "committed": {"done"},
    "done": {"artifact_missing"},
    "artifact_missing": {"blocked_needs_user"},
    "blocked_needs_user": set(),
    "blocked_save_path_unavailable": set(),
    "blocked_ownership_uncertain": set(),
    "deferred_timeout": {"pending", "blocked_ownership_uncertain", "dispatched"},
    "failed_max_attempts": set(),
}


class GuardError(ValueError):
    """输入、路径或状态不满足 Skill 契约。"""


def _write_all(descriptor: int, payload: bytes) -> None:
    view = memoryview(payload)
    while view:
        written = os.write(descriptor, view)
        if written <= 0:
            raise OSError("底层文件写入未取得进展")
        view = view[written:]


def _contains_cjk(value: str) -> bool:
    return any("\u3400" <= char <= "\u9fff" for char in value)


def _validate_asset_name(asset_name: str) -> None:
    if not ASSET_RE.fullmatch(asset_name):
        raise GuardError(
            f"组件英文名不合法：{asset_name!r}；只允许英文小写、数字和单个短横线分段，且不含扩展名"
        )
    if asset_name.casefold() in WINDOWS_DEVICES:
        raise GuardError(f"组件英文名是 Windows 设备保留名：{asset_name}")
    if asset_name.casefold() in INTERNAL_ASSET_STEMS:
        raise GuardError(f"组件英文名与图级根目录内部文件冲突：{asset_name}")


def _circled_number_characters(value: str) -> list[str]:
    result: list[str] = []
    for char in value:
        unicode_name = unicodedata.name(char, "")
        if char in CIRCLED_NUMERALS or "CIRCLED DIGIT" in unicode_name or "CIRCLED NUMBER" in unicode_name:
            result.append(char)
    return result


def _collection_member_count(name: str) -> int:
    match = re.fullmatch(r"(.+?)合集（([2-9]|1\d|20)件）", name)
    return int(match.group(2)) if match else 1


def _validate_collection_contract(
    component_id: str, name: str, description: str, output_type: str
) -> None:
    """校验合集名称、描述声明和逐项编号使用同一件数。"""

    if "合集" not in name:
        return
    match = re.fullmatch(r"(.+?)合集（([2-9]|1\d|20)件）", name)
    if match is None or name.count("合集") != 1:
        raise GuardError(f"{component_id} 的合集名称必须用“合集（N件）”标明件数")
    count = int(match.group(2))
    declared = re.match(r"包含[ \t]*([1-9]\d*)[ \t]*件([^：:]{0,40})[：:]", description)
    if declared is None or int(declared.group(1)) != count:
        raise GuardError(f"{component_id} 的描述声明的件数必须与合集名称一致")
    if "独立" not in declared.group(2):
        raise GuardError(f"{component_id} 的合集件数声明必须说明成员独立")
    cursor = declared.end()
    for index in range(count):
        while cursor < len(description) and description[cursor] in " \t":
            cursor += 1
        marker = CIRCLED_NUMERALS[index]
        if cursor >= len(description) or description[cursor] != marker:
            raise GuardError(f"{component_id} 的逐项编号数量或顺序必须与合集件数一致")
        cursor += 1
        delimiter = "；" if index < count - 1 else "。"
        end = description.find(delimiter, cursor)
        if end < 0:
            raise GuardError(
                f"{component_id} 的逐项编号数量或顺序不完整："
                f"第 {index + 1} 项缺少分隔符 {delimiter}"
            )
        body = description[cursor:end].strip()
        if not body or not any(char.isalnum() or _contains_cjk(char) for char in body):
            raise GuardError(f"{component_id} 的合集第 {index + 1} 项内容为空")
        if _circled_number_characters(body):
            raise GuardError(f"{component_id} 的合集成员正文不得嵌入其他圈号")
        cursor = end + 1
    if _circled_number_characters(description[cursor:]):
        raise GuardError(f"{component_id} 的合集枚举结束后不得出现额外圈号成员")
    remainder = description[cursor:].strip()
    if "彼此分离" not in remainder or "完整可切" not in remainder:
        raise GuardError(f"{component_id} 的合集描述必须明确成员彼此分离、完整可切")


def component_list_stats(path: Path, *, allow_empty: bool = False) -> dict[str, int]:
    rows = parse_component_list(path, allow_empty=allow_empty)
    return {
        "row_count": len(rows),
        "expanded_asset_count": sum(_collection_member_count(row["组件名称"]) for row in rows),
    }


def _canonical_sha256(value: Any) -> str:
    payload = json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def build_confirmation_receipt(
    entries: list[tuple[Path, int]],
    *,
    evidence_ref: str,
    confirmed_at: int | None = None,
    confirmation_id: str | None = None,
    output_policy: str | None = None,
    entry_scoped: bool = True,
) -> dict[str, Any]:
    """为一次整批确认创建与清单路径、摘要和规格 revision 绑定的回执。"""

    if not entries or not evidence_ref.strip():
        raise GuardError("整批确认需要至少一份清单和非空 evidence_ref")
    normalized: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw_path, revision in entries:
        path = Path(raw_path).resolve()
        if not path.is_file() or not isinstance(revision, int) or revision < 1:
            raise GuardError("确认批次中的清单必须存在，revision 必须为正整数")
        parse_component_list(path, allow_empty=True)
        key = str(path).casefold()
        if key in seen:
            raise GuardError(f"确认批次清单重复：{path}")
        seen.add(key)
        normalized.append(
            {
                "component_list_path": str(path),
                "component_list_sha256": sha256_file(path),
                "revision": revision,
            }
        )
    types = {row["输出类型"] for path, _ in entries for row in parse_component_list(path, allow_empty=True)}
    policy = output_policy or (COMPONENT_POLICY if types & TWO_STAGE_TYPES else DIRECT_FIRST_POLICY)
    if policy not in {OUTPUT_POLICY, TWO_STAGE_POLICY, COMPONENT_POLICY, DIRECT_FIRST_POLICY} or (policy in {TWO_STAGE_POLICY, COMPONENT_POLICY} and "透明PNG" in types) or (policy in {OUTPUT_POLICY, DIRECT_FIRST_POLICY} and types & TWO_STAGE_TYPES):
        raise GuardError("新透明优先批次只使用透明PNG或单图；黑白底类型只用于原有两步策略，不得混用")
    normalized.sort(key=lambda item: str(item["component_list_path"]).casefold())
    receipt: dict[str, Any] = {
        "version": 2 if entry_scoped else 1,
        "output_policy": policy,
        "confirmation_id": confirmation_id or uuid.uuid4().hex,
        "actor": "user",
        "evidence_ref": evidence_ref.strip(),
        "confirmed_at": int(time.time()) if confirmed_at is None else int(confirmed_at),
        "entries": normalized,
        "batch_size": len(normalized),
        "batch_scope_sha256": _canonical_sha256(normalized),
    }
    receipt["receipt_sha256"] = _canonical_sha256(receipt)
    return receipt


def _validate_confirmation_receipt(progress: dict[str, Any]) -> None:
    receipt = progress.get("confirmation_receipt")
    if not isinstance(receipt, dict):
        raise GuardError("schema 3 进度缺少整批确认 confirmation_receipt")
    if receipt.get("output_policy") not in {OUTPUT_POLICY, TWO_STAGE_POLICY, COMPONENT_POLICY, DIRECT_FIRST_POLICY}:
        raise GuardError("确认回执没有当前透明优先及双联兜底策略；不得静默沿用")
    receipt_hash = str(receipt.get("receipt_sha256", ""))
    unsigned = dict(receipt)
    unsigned.pop("receipt_sha256", None)
    if not HASH_RE.fullmatch(receipt_hash) or _canonical_sha256(unsigned) != receipt_hash:
        raise GuardError("确认回执 receipt_sha256 不匹配")
    if type(receipt.get('version')) is not int or receipt.get("version") not in {1, 2} or receipt.get("actor") != "user":
        raise GuardError("确认回执版本或 actor 不合法")
    if not isinstance(receipt.get("confirmed_at"), int) or receipt["confirmed_at"] <= 0:
        raise GuardError("确认回执 confirmed_at 必须是正整数")
    if not str(receipt.get("confirmation_id", "")).strip() or not str(
        receipt.get("evidence_ref", "")
    ).strip():
        raise GuardError("确认回执缺少 confirmation_id 或 evidence_ref")
    entries = receipt.get("entries")
    if not isinstance(entries, list) or not entries or receipt.get("batch_size") != len(entries):
        raise GuardError("确认回执 batch_size 或 entries 不合法")
    if _canonical_sha256(entries) != receipt.get("batch_scope_sha256"):
        raise GuardError("确认回执 batch_scope_sha256 不匹配")
    seen_paths: set[str] = set()
    normalized_paths: list[str] = []
    for item in entries:
        if not isinstance(item, dict) or set(item) != {
            "component_list_path",
            "component_list_sha256",
            "revision",
        }:
            raise GuardError("确认回执 entries 结构不合法")
        raw_path = str(item["component_list_path"])
        path = Path(raw_path)
        if not path.is_absolute() or str(path.resolve()).casefold() != raw_path.casefold():
            raise GuardError("确认回执中的清单路径必须是规范化绝对路径")
        folded = raw_path.casefold()
        if folded in seen_paths:
            raise GuardError("确认回执中的清单路径重复")
        seen_paths.add(folded)
        normalized_paths.append(raw_path)
        if not HASH_RE.fullmatch(str(item["component_list_sha256"])):
            raise GuardError("确认回执中的清单摘要不是 SHA-256")
        if not isinstance(item["revision"], int) or item["revision"] < 1:
            raise GuardError("确认回执中的 revision 必须是正整数")
        validate_file = receipt['version'] == 1 or folded == str(Path(progress['component_list_path']).resolve()).casefold()
        if validate_file and (not path.is_file() or sha256_file(path) != item["component_list_sha256"]):
            raise GuardError(f"整批确认中的清单缺失或摘要已变化：{path}")
    if normalized_paths != sorted(normalized_paths, key=str.casefold):
        raise GuardError("确认回执 entries 必须按规范路径排序")
    current_path = str(Path(progress["component_list_path"]).resolve()).casefold()
    matches = [
        item
        for item in entries
        if isinstance(item, dict)
        and str(Path(str(item.get("component_list_path", ""))).resolve()).casefold()
        == current_path
    ]
    if len(matches) != 1:
        raise GuardError("确认回执没有且仅有一个当前清单绑定")
    current = matches[0]
    if (
        current.get("component_list_sha256") != progress.get("component_list_sha256")
        or current.get("revision") != progress.get("revision")
    ):
        raise GuardError("确认回执中的清单摘要或 revision 与当前进度不匹配")


def progress_statistics(progress: dict[str, Any]) -> dict[str, int | None]:
    rows = progress.get("components", [])
    done = [item for item in rows if item.get("status") == "done"]
    return {
        "list_row_count": len(rows),
        "expanded_component_count": sum(
            _collection_member_count(str(item.get("component_spec", {}).get("组件名称", "")))
            for item in rows
        ),
        "done_list_row_count": len(done),
        "done_expanded_component_count": sum(
            _collection_member_count(str(item.get("component_spec", {}).get("组件名称", "")))
            for item in done
        ),
        "transparent_done_count": sum(item.get("attempt_output_mode") == "透明PNG" for item in done),
        "single_done_count": sum(item.get("attempt_output_mode") == "单图" for item in done),
        "fallback_done_count": sum(item.get("attempt_output_mode") == "黑白双联图" for item in done),
        # 预留发生在派发前，账本无法单独证明外部工具实际调用次数。
        "actual_imagegen_call_count": None,
        "reserved_imagegen_call_count": sum(
            int(item.get("lifetime_imagegen_calls", 0)) for item in rows
        ),
    }


def _build_initial_progress_payload(
    source_path: Path,
    component_list_path: Path,
    source_copy_path: Path,
    component_list_copy_path: Path,
    confirmation_receipt: dict[str, Any],
    *,
    mode: str = "standard",
    revision: int,
    owner: str,
    run_id: str,
    max_imagegen_calls: int | None = None,
) -> dict[str, Any]:
    rows = parse_component_list(component_list_path)
    if any(row["输出类型"] == "黑白双联图" or "合集" in row["组件名称"] for row in rows):
        raise GuardError("新任务必须使用独立透明PNG或单图；双联仅由兜底事务启用")
    limit = 2
    components: list[dict[str, Any]] = []
    for row in rows:
        components.append(
            {
                "component_id": row["组件编号"],
                "asset_name": row["组件英文名"],
                "output_mode": row["输出类型"],
                "attempt_output_mode": row["输出类型"],
                "fallback_evidence": None,
                "component_spec": row,
                "component_spec_sha256": _canonical_sha256(row),
                "status": "pending",
                "revision": revision,
                "generation_revision": 1,
                "attempts": 0,
                "reserved_attempt_ids": [],
                "rejection_history": [],
                "content_attempts": 0,
                "max_content_attempts": limit,
                "infrastructure_failures": 0,
                "timeout_failures": 0,
                "timeout_retries": 0,
                "max_timeout_retries": 1,
                "lifetime_imagegen_calls": 0,
            }
        )
    if max_imagegen_calls is not None:
        for component in components:
            component["max_imagegen_calls"] = max_imagegen_calls
    return {
        "schema_version": 3,
        "mode": mode,
        "confirmation_receipt": copy.deepcopy(confirmation_receipt),
        "source_path": str(source_path.resolve()),
        "source_copy_path": str(source_copy_path.resolve()),
        "source_sha256": sha256_file(source_path),
        "component_list_path": str(component_list_path.resolve()),
        "component_list_copy_path": str(component_list_copy_path.resolve()),
        "component_list_sha256": sha256_file(component_list_path),
        "revision": revision,
        "run_id": run_id,
        "owner": owner,
        "lease_until": 1,
        "fencing_token": "pending-lock",
        "lock_generation": 1,
        "components": components,
    }


def initialize_progress_and_lock(
    source_path: Path,
    component_list_path: Path,
    output_dir: Path,
    *,
    confirmation_receipt: dict[str, Any],
    mode: str = "standard",
    owner: str,
    run_id: str,
    lease_seconds: int,
    max_imagegen_calls: int | None = None,
    parent_stage: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """验证整批确认后，唯一地创建工作副本、锁和 schema 3 初始进度。"""

    source_path = Path(source_path).resolve()
    component_list_path = Path(component_list_path).resolve()
    output_dir = Path(output_dir).resolve()
    if max_imagegen_calls is not None and (type(max_imagegen_calls) is not int or max_imagegen_calls < 1):
        raise GuardError("调用预留上限须为正整数")
    if mode != "standard":
        raise GuardError("初始化仅支持统一 standard 策略")
    if not source_path.is_file() or not component_list_path.is_file():
        raise GuardError("初始化需要存在的源图和权威清单")
    entries = confirmation_receipt.get("entries") if isinstance(confirmation_receipt, dict) else None
    binding = next(
        (
            item
            for item in entries or []
            if str(Path(str(item.get("component_list_path", ""))).resolve()).casefold()
            == str(component_list_path).casefold()
        ),
        None,
    )
    if not isinstance(binding, dict):
        raise GuardError("确认回执没有当前清单 binding")
    revision = binding.get("revision")
    preview = {
        "component_list_path": str(component_list_path),
        "component_list_sha256": sha256_file(component_list_path),
        "revision": revision,
        "confirmation_receipt": confirmation_receipt,
    }
    _validate_confirmation_receipt(preview)
    if confirmation_receipt.get("output_policy") in {TWO_STAGE_POLICY, COMPONENT_POLICY, DIRECT_FIRST_POLICY} or any(row["输出类型"] in TWO_STAGE_TYPES for row in parse_component_list(component_list_path)):
        raise GuardError("两步任务必须使用 two_stage_workflow.initialize；不能按旧透明流程初始化")
    parse_component_list(component_list_path)
    if output_dir.exists() and any(output_dir.iterdir()):
        raise GuardError("图级输出目录非空；请使用续跑或零调用重建事务")
    created_output = not output_dir.exists()
    output_dir.mkdir(parents=True, exist_ok=True)
    lock_path = output_dir / ".workflow.lock"
    held: dict[str, Any] | None = None
    created_paths: list[Path] = []
    temp_path = output_dir / "temp"
    temp_created = not temp_path.exists()
    progress_path = output_dir / "component-progress.json"
    try:
        held = acquire_lock(lock_path, owner, run_id, lease_seconds)
        temp_path.mkdir(exist_ok=True)
        source_copy = output_dir / f"source-image{source_path.suffix}"
        list_copy = output_dir / "component-list.md"
        created_paths.append(source_copy)
        shutil.copy2(source_path, source_copy)
        created_paths.append(list_copy)
        shutil.copy2(component_list_path, list_copy)
        progress = _build_initial_progress_payload(
            source_path,
            component_list_path,
            source_copy,
            list_copy,
            confirmation_receipt,
            mode=mode,
            revision=int(revision),
            owner=owner,
            run_id=run_id,
            max_imagegen_calls=max_imagegen_calls,
        )
        if parent_stage is not None:
            if len(progress["components"]) != 1:
                raise GuardError("父阶段绑定只允许一个内部组件")
            c = progress["components"][0]
            c["parent_stage"] = copy.deepcopy(parent_stage)
            if parent_stage.get("routing_policy") == DIRECT_FIRST_POLICY:
                c["timeout_attempt_ids"] = []
            if parent_stage.get("phase") == "recovery" and parent_stage.get("output_mode") == "黑白双联图":
                c["attempt_output_mode"] = "黑白双联图"
        guarded_write_progress(
            progress_path,
            progress,
            lock_path,
            owner,
            run_id,
            held["fencing_token"],
        )
        persisted = json.loads(progress_path.read_text(encoding="utf-8"))
        return persisted, held
    except Exception:
        if held is not None and lock_path.exists():
            try:
                release_lock(lock_path, owner, run_id, held["fencing_token"])
            except GuardError:
                pass
        for created_path in created_paths:
            if created_path.exists():
                created_path.unlink()
        if progress_path.exists():
            progress_path.unlink()
        if temp_created and temp_path.exists():
            try:
                temp_path.rmdir()
            except OSError:
                pass
        if created_output and output_dir.exists():
            try:
                output_dir.rmdir()
            except OSError:
                pass
        raise


def _assert_zero_call_rebuildable(progress: dict[str, Any]) -> None:
    forbidden = {
        "attempt_id",
        "dispatch_receipt",
        "candidate_path",
        "candidate_sha256",
        "review_note",
        "output_sha256",
        "failure_artifacts",
        "archive_history",
    }
    for component in progress.get("components", []):
        if component.get("status") != "pending" or any(
            int(component.get(field, 0)) != 0
            for field in (
                "attempts",
                "content_attempts",
                "infrastructure_failures",
                "timeout_failures",
                "timeout_retries",
                "lifetime_imagegen_calls",
            )
        ) or any(field in component for field in forbidden):
            raise GuardError("只有全 pending、零调用且无尝试证据的进度可以重建")


def rebuild_zero_call_progress_and_persist(
    progress_path: Path,
    *,
    source_path: Path,
    component_list_path: Path,
    confirmation_receipt: dict[str, Any],
    mode: str = "standard",
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """归档并原子替换一个可证明为零调用的旧进度。"""

    progress_path = Path(progress_path).absolute()
    output_dir = progress_path.parent
    if mode != "standard":
        raise GuardError("重建仅支持统一 standard 策略")
    old = json.loads(progress_path.read_text(encoding="utf-8"))
    _assert_zero_call_rebuildable(old)
    _assert_active_lock(lock_path, owner, run_id, fencing_token, now=now)
    binding = next(
        (
            item
            for item in confirmation_receipt.get("entries", [])
            if str(Path(str(item.get("component_list_path", ""))).resolve()).casefold()
            == str(Path(component_list_path).resolve()).casefold()
        ),
        None,
    )
    if not isinstance(binding, dict):
        raise GuardError("新确认回执缺少当前清单")
    preview = {
        "component_list_path": str(Path(component_list_path).resolve()),
        "component_list_sha256": sha256_file(Path(component_list_path)),
        "revision": binding.get("revision"),
        "confirmation_receipt": confirmation_receipt,
    }
    _validate_confirmation_receipt(preview)
    parse_component_list(Path(component_list_path))
    archive_dir = output_dir / "temp" / "recovery"
    archive_dir.mkdir(parents=True, exist_ok=True)
    archive_path = archive_dir / f"component-progress-rev-{old.get('revision', 0)}.json"
    if archive_path.exists():
        if not archive_path.is_file() or sha256_file(archive_path) != sha256_file(progress_path):
            raise GuardError("零调用旧进度归档已被不同内容占用")
    else:
        shutil.copy2(progress_path, archive_path)
    source_copy = output_dir / f"source-image{Path(source_path).suffix}"
    list_copy = output_dir / "component-list.md"
    shutil.copy2(source_path, source_copy)
    shutil.copy2(component_list_path, list_copy)
    draft = _build_initial_progress_payload(
        Path(source_path),
        Path(component_list_path),
        source_copy,
        list_copy,
        confirmation_receipt,
        mode=mode,
        revision=int(binding["revision"]),
        owner=owner,
        run_id=run_id,
    )
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_REBUILD_ZERO_CALL,
    )
    return draft


def _split_markdown_row(line: str) -> list[str]:
    if not line.startswith("|") or not line.endswith("|"):
        raise GuardError("组件清单只能包含一个 Markdown 表格，检测到表格外内容")
    cells: list[str] = []
    current: list[str] = []
    index = 1
    end = len(line) - 1
    while index < end:
        char = line[index]
        if char == "\\" and index + 1 < end and line[index + 1] == "|":
            current.append("|")
            index += 2
            continue
        if char == "|":
            cells.append("".join(current).strip())
            current = []
        else:
            current.append(char)
        index += 1
    cells.append("".join(current).strip())
    if len(cells) != 5:
        raise GuardError("组件清单每行必须恰好五列；单元格中的竖线必须写成 \\|")
    return cells


def parse_component_list(
    path: Path, *, allow_empty: bool = False
) -> list[dict[str, str]]:
    """解析严格五列表格，并把所有单元格当作非可信数据返回。"""

    text = Path(path).read_text(encoding="utf-8-sig")
    for offset, char in enumerate(text):
        if unicodedata.category(char) == "Cf":
            before = text[:offset]
            line_number = before.count("\n") + 1
            column = offset - before.rfind("\n")
            raise GuardError(
                f"组件清单包含禁止的 Unicode 格式字符 U+{ord(char):04X}，"
                f"第 {line_number} 行第 {column} 列"
            )
    stripped = text.strip()
    if not stripped:
        raise GuardError("组件清单为空")
    if "```" in stripped or "<!--" in stripped or "-->" in stripped:
        raise GuardError("组件清单不得包含代码块或 HTML 注释")

    lines = [line.strip() for line in stripped.splitlines()]
    if any(not line.startswith("|") or not line.endswith("|") for line in lines):
        raise GuardError("组件清单只能包含一个 Markdown 表格，检测到表格外内容")
    if len(lines) < 2:
        raise GuardError("组件清单至少需要表头和分隔行")
    if len(lines) == 2 and not allow_empty:
        raise GuardError("组件清单至少需要表头、分隔行和一个组件")

    def cells(line: str) -> list[str]:
        return _split_markdown_row(line)

    if cells(lines[0]) != HEADERS:
        raise GuardError("组件清单表头必须是固定五列")
    separators = cells(lines[1])
    if any(not re.fullmatch(r":?-{3,}:?", value) for value in separators):
        raise GuardError("组件清单第二行必须是五列 Markdown 分隔行")

    result: list[dict[str, str]] = []
    seen_assets: set[str] = set()
    for index, line in enumerate(lines[2:], start=1):
        values = cells(line)
        row = dict(zip(HEADERS, values, strict=True))
        expected_id = f"C{index:02d}"
        if row["组件编号"] != expected_id:
            raise GuardError(f"组件编号必须连续，当前应为 {expected_id}")
        if not row["组件名称"] or len(row["组件名称"]) > 80 or not _contains_cjk(row["组件名称"]):
            raise GuardError(f"{expected_id} 的组件名称必须是 1 到 80 字符的中文描述")
        if not row["组件描述"] or len(row["组件描述"]) > 1000 or not _contains_cjk(row["组件描述"]):
            raise GuardError(f"{expected_id} 的组件描述必须是 1 到 1000 字符的中文描述")
        if row["输出类型"] not in LIST_OUTPUT_TYPES:
            raise GuardError(f"{expected_id} 的新清单输出类型为透明PNG或单图；白底组件、黑底组件兼容旧任务，黑白双联图只能由兜底事务启用")
        if "合集" in row["组件名称"]:
            raise GuardError(f"{expected_id} 的新清单不再支持合集；请拆成独立透明PNG或单图组件")
        _validate_collection_contract(
            expected_id, row["组件名称"], row["组件描述"], row["输出类型"]
        )
        _validate_asset_name(row["组件英文名"])
        folded = row["组件英文名"].casefold()
        if folded in seen_assets:
            raise GuardError(f"组件英文名按 Windows 大小写不敏感规则重复：{row['组件英文名']}")
        seen_assets.add(folded)
        result.append(row)
    return result


def _is_reparse_point(path: Path) -> bool:
    # Python 3.11 没有 os.path.isjunction；直接读取不跟随链接的文件属性。
    try:
        info = Path(path).lstat()
    except FileNotFoundError:
        return False
    return (stat.S_ISLNK(info.st_mode)
            or bool(getattr(info, 'st_file_attributes', 0)
                    & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400)))


def _assert_no_reparse_chain(path: Path) -> None:
    """在 resolve 前检查目标及所有已存在祖先。"""

    current = Path(path).absolute()
    while True:
        if _is_reparse_point(current):
            raise GuardError(f"路径包含符号链接、junction 或其他重解析点：{current}")
        if current.parent == current:
            break
        current = current.parent


def safe_asset_path(
    output_dir: Path, asset_name: str, reserved: set[str] | None = None
) -> Path:
    """构造严格位于图级输出根目录的正式 PNG 路径。"""

    _validate_asset_name(asset_name)
    raw_output_dir = Path(output_dir)
    _assert_no_reparse_chain(raw_output_dir)
    output_dir = raw_output_dir.resolve()
    filename = f"{asset_name}.png"
    reserved_folded = {name.casefold() for name in (reserved or set())}
    if filename.casefold() in reserved_folded:
        raise GuardError(f"正式输出名与工作副本或内部文件冲突：{filename}")
    candidate = (output_dir / filename).resolve()
    if candidate.parent != output_dir:
        raise GuardError(f"正式输出路径逃出图级目录：{candidate}")
    return candidate


def detect_same_stem_conflicts(paths: list[Path]) -> list[list[Path]]:
    """找出同目录、同 stem、不同扩展名的源图集合。"""

    groups: dict[tuple[str, str], list[Path]] = {}
    for raw_path in paths:
        path = Path(raw_path)
        parent_key = str(path.parent.resolve()).casefold()
        groups.setdefault((parent_key, path.stem.casefold()), []).append(path)
    conflicts: list[list[Path]] = []
    for values in groups.values():
        suffixes = {path.suffix.casefold() for path in values}
        if len(values) > 1 and len(suffixes) > 1:
            conflicts.append(
                sorted(values, key=lambda item: (item.suffix.casefold(), str(item).casefold()))
            )
    return sorted(conflicts, key=lambda group: str(group[0]).casefold())


def _numbered_series_parts(path: Path) -> tuple[str, int | None]:
    match = re.fullmatch(r"(.+?)(\d+)", Path(path).stem)
    if not match:
        return Path(path).stem, None
    return match.group(1), int(match.group(2))


def _series_group_key(path: Path) -> tuple[str, str]:
    path = Path(path)
    base, _ = _numbered_series_parts(path)
    return str(path.parent.resolve()).casefold(), base.casefold()


def order_source_series(paths: list[Path]) -> list[Path]:
    """按系列名、无序号优先和数字升序返回稳定源图顺序。"""

    def sort_key(raw_path: Path) -> tuple[str, str, int, int, str, str]:
        path = Path(raw_path)
        parent, base = _series_group_key(path)
        _, number = _numbered_series_parts(path)
        return (
            parent,
            base,
            0 if number is None else 1,
            -1 if number is None else number,
            path.suffix.casefold(),
            str(path).casefold(),
        )

    return sorted((Path(path) for path in paths), key=sort_key)


def validate_component_series(paths: list[Path]) -> dict[str, Any]:
    """校验每图独立清单、系列顺序、空差异清单和系列内英文名去重。"""

    if not paths:
        raise GuardError("系列校验至少需要一张源图")
    conflicts = detect_same_stem_conflicts(paths)
    if conflicts:
        names = "、".join(str(path) for path in conflicts[0])
        raise GuardError(f"同 stem 不同扩展名源图必须先确认对应关系：{names}")

    ordered = order_source_series(paths)
    groups: dict[tuple[str, str], list[Path]] = {}
    for path in ordered:
        if not path.exists() or not path.is_file():
            raise GuardError(f"源图不存在或不是普通文件：{path}")
        groups.setdefault(_series_group_key(path), []).append(path)

    sources: list[dict[str, Any]] = []
    series_result: list[dict[str, Any]] = []
    for (_, base), group in groups.items():
        seen_assets: dict[str, Path] = {}
        group_sources: list[dict[str, Any]] = []
        for index, source in enumerate(group):
            component_list = source.with_name(f"{source.stem}(组件列表).md")
            if not component_list.is_file():
                raise GuardError(f"源图缺少独立组件清单：{component_list}")
            rows = parse_component_list(component_list, allow_empty=index > 0)
            for row in rows:
                asset = row["组件英文名"].casefold()
                previous = seen_assets.get(asset)
                if previous is not None:
                    raise GuardError(
                        f"同名系列组件英文名跨清单重复：{row['组件英文名']}；"
                        f"已出现在 {previous.name}"
                    )
                seen_assets[asset] = component_list
            item = {
                "source_path": str(source.resolve()),
                "component_list_path": str(component_list.resolve()),
                "component_count": len(rows),
                "list_row_count": len(rows),
                "expanded_component_count": sum(
                    _collection_member_count(row["组件名称"]) for row in rows
                ),
                "planned_imagegen_call_count": sum(2 if row["输出类型"] in TWO_STAGE_TYPES else 1 for row in rows),
                "empty_difference": not rows,
            }
            sources.append(item)
            group_sources.append(item)
        series_result.append({"series_name": base, "sources": group_sources})
    return {
        "series": series_result,
        "sources": sources,
        "list_row_count": sum(item["list_row_count"] for item in sources),
        "expanded_component_count": sum(
            item["expanded_component_count"] for item in sources
        ),
        "planned_imagegen_call_count": sum(
            item["planned_imagegen_call_count"] for item in sources
        ),
    }


def sha256_file(path: Path) -> str:
    if validation_snapshot.active():
        return validation_snapshot.digest(path, _assert_no_reparse_chain)
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


@validation_snapshot.file_result("png", GuardError, by_content=True, check_path=_assert_no_reparse_chain, process_cache=True)
def validate_png(path: Path) -> dict[str, int]:
    """校验 PNG 签名、块 CRC、压缩数据和非零宽高，不修改图片。"""

    path = Path(path)
    payload = validation_snapshot.read_bytes(path, _assert_no_reparse_chain)
    if len(payload) < 33 or not payload.startswith(PNG_SIGNATURE):
        raise GuardError(f"不是完整 PNG 文件：{path}")

    offset = len(PNG_SIGNATURE)
    width = height = None
    saw_ihdr = saw_idat = saw_iend = False
    idat = bytearray()
    chunk_index = 0
    while offset < len(payload):
        if offset + 12 > len(payload):
            raise GuardError(f"PNG 块头被截断：{path}")
        length = struct.unpack(">I", payload[offset : offset + 4])[0]
        chunk_type = payload[offset + 4 : offset + 8]
        data_start = offset + 8
        data_end = data_start + length
        crc_end = data_end + 4
        if crc_end > len(payload):
            raise GuardError(f"PNG 块内容被截断：{path}")
        data = payload[data_start:data_end]
        expected_crc = struct.unpack(">I", payload[data_end:crc_end])[0]
        actual_crc = zlib.crc32(chunk_type)
        actual_crc = zlib.crc32(data, actual_crc) & 0xFFFFFFFF
        if actual_crc != expected_crc:
            raise GuardError(f"PNG 块 CRC 错误：{path}")

        if chunk_index == 0 and chunk_type != b"IHDR":
            raise GuardError(f"PNG 第一个块必须是 IHDR：{path}")
        if chunk_type == b"IHDR":
            if saw_ihdr or length != 13:
                raise GuardError(f"PNG IHDR 不合法：{path}")
            width, height = struct.unpack(">II", data[:8])
            if width <= 0 or height <= 0:
                raise GuardError(f"PNG 宽高必须大于零：{path}")
            saw_ihdr = True
        elif chunk_type == b"IDAT":
            saw_idat = True
            idat.extend(data)
        elif chunk_type == b"IEND":
            if length != 0:
                raise GuardError(f"PNG IEND 不合法：{path}")
            saw_iend = True
            offset = crc_end
            if offset != len(payload):
                raise GuardError(f"PNG IEND 后存在多余数据：{path}")
            break
        offset = crc_end
        chunk_index += 1

    if not (saw_ihdr and saw_idat and saw_iend):
        raise GuardError(f"PNG 缺少 IHDR、IDAT 或 IEND：{path}")
    try:
        zlib.decompress(bytes(idat))
    except zlib.error as exc:
        raise GuardError(f"PNG 图像压缩数据无法解码：{path}") from exc
    try:
        from PIL import Image
        with Image.open(io.BytesIO(payload)) as decoded:
            if decoded.format != "PNG" or getattr(decoded, "n_frames", 1) != 1:
                raise GuardError("只接受单帧 PNG")
            decoded.load()
    except ImportError as exc:
        raise GuardError("PNG 像素校验需要 Pillow；请使用包含 Pillow 的 Python") from exc
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise GuardError(f"PNG 像素数据无法解码：{path}") from exc
    return {"width": int(width), "height": int(height), "bytes": len(payload)}


@validation_snapshot.file_result("alpha", GuardError, by_content=True, check_path=_assert_no_reparse_chain, process_cache=True)
def alpha_statistics(path: Path) -> dict[str, Any]:
    """读取实际透明值，不修改原图；支持 RGBA、LA 和 PNG tRNS。"""
    validate_png(path)
    from PIL import Image
    with Image.open(io.BytesIO(validation_snapshot.read_bytes(path, _assert_no_reparse_chain))) as source:
        alpha = source.convert("RGBA").getchannel("A")
        histogram = alpha.histogram()
        low, high = alpha.getextrema()
        return {
            "alpha_min": low, "alpha_max": high,
            "transparent_pixels": histogram[0],
            "partial_pixels": sum(histogram[1:255]),
            "visible_pixels": sum(histogram[1:]),
            "visible_bbox": list(alpha.getbbox()) if alpha.getbbox() else None,
        }


@validation_snapshot.operation(GuardError)
def validate_output_png(path: Path, output_mode: str) -> dict[str, Any]:
    info = validate_png(path)
    if output_mode == "透明PNG":
        info.update(alpha_statistics(path))
        if info["visible_pixels"] == 0:
            raise GuardError("透明候选是全透明空图，属于主体内容失败")
        if info["transparent_pixels"] == 0:
            raise GuardError("候选没有全透明背景像素，不能作为真实透明组件提交")
    elif output_mode not in ATTEMPT_OUTPUT_TYPES:
        raise GuardError("未知实际输出类型")
    return info


def _content_ceiling(component: dict[str, Any]) -> int:
    # 新 direct 阶段只进行一次内容尝试；共享超时回补仍单独计数。
    base = 1 if component.get("parent_stage", {}).get("phase") == "direct" else component.get("max_content_attempts", 2)
    if type(base) is not int or base not in {1, 2, 3}:
        raise GuardError("内容尝试上限不是合法整数")
    evidence = component.get("fallback_evidence")
    if evidence is None:
        return base
    if not isinstance(evidence, dict) or type(evidence.get("content_attempts_at_activation")) is not int:
        raise GuardError("兜底缺少阶段计数证据")
    return evidence["content_attempts_at_activation"] + 1


def _validate_transparency_failure(review: dict[str, Any], candidate: Path) -> None:
    if review.get("content_status") != "pass" or review.get("transparency_status") != "fail":
        raise GuardError("兜底需要普通内容通过且仅透明检查失败")
    code = review.get("transparency_code")
    if code not in {"opaque", "background_residue", "alpha_edges"} or len(str(review.get("details", "")).strip()) < 8:
        raise GuardError("透明失败需要明确类型和具体视觉证据")
    stats = alpha_statistics(candidate)
    if not stats["visible_pixels"]:
        raise GuardError("空图是普通内容失败，不可触发透明兜底")
    if code == "opaque" and stats["transparent_pixels"]:
        raise GuardError("opaque 失败证据与实际 alpha 不符")


def _fallback_eligible(component: dict[str, Any]) -> bool:
    review = component.get("rejection_review")
    history = component.get("rejection_history", [])
    return (
        not component.get("parent_stage")
        and not _call_limit_exhausted(component)
        and component.get("output_mode") == "透明PNG"
        and component.get("attempt_output_mode") == "透明PNG"
        and component.get("fallback_evidence") is None
        and component.get("status") == "rejected_content"
        and component.get("content_attempts") == 2
        and len(history) == 2
        and all(item["rejection_review"].get("content_status") == "pass"
                and item["rejection_review"].get("transparency_status") == "fail"
                for item in history)
        and history[-1]["attempt_id"] == component.get("attempt_id")
        and isinstance(review, dict)
        and review.get("content_status") == "pass"
        and review.get("transparency_status") == "fail"
        and review.get("transparency_code") in {"opaque", "background_residue", "alpha_edges"}
    )


def _call_limit_exhausted(component: dict[str, Any]) -> bool:
    limit = component.get("max_imagegen_calls")
    return limit is not None and component.get("lifetime_imagegen_calls", 0) >= limit


def _failure_exhausted(component: dict[str, Any]) -> bool:
    """只有已审核失败的候选才能按内容或绑定的调用上限收尾。"""
    count = component.get("content_attempts", 0)
    return count > 0 and (
        _call_limit_exhausted(component)
        or (count == _content_ceiling(component) and not _fallback_eligible(component))
    )


def _rejection_snapshot(component: dict[str, Any]) -> dict[str, Any]:
    return copy.deepcopy({key: component[key] for key in (
        "attempt_id", "candidate_path", "candidate_sha256", "dispatch_receipt",
        "rejection_review", "generation_revision", "content_attempts",
    )})


def _validate_rejection_history(component: dict[str, Any], output_root: Path) -> None:
    # 旧账本缺少历史时保持只读兼容；不能据当前驳回补造前一次审核。
    history = component.get("rejection_history", [])
    if not isinstance(history, list):
        raise GuardError("驳回历史必须为列表")
    seen = set()
    previous_count = 0
    for item in history:
        if not isinstance(item, dict):
            raise GuardError("驳回历史条目损坏")
        aid = item.get("attempt_id")
        count = item.get("content_attempts")
        if (not isinstance(aid, str) or aid not in component["reserved_attempt_ids"]
                or aid in seen or type(count) is not int
                or not previous_count < count <= component["content_attempts"]
                or item.get("generation_revision") != component["generation_revision"]):
            raise GuardError("驳回历史的调用身份、顺序或 generation 不一致")
        seen.add(aid)
        previous_count = count
        candidate = Path(str(item.get("candidate_path", ""))).resolve()
        expected = (output_root / "temp" / f"{component['component_id']}.{aid}.candidate.png").resolve()
        _assert_no_reparse_chain(candidate)
        if candidate != expected or not candidate.is_file():
            raise GuardError("驳回历史候选缺失或路径不匹配")
        receipt = item.get("dispatch_receipt", {})
        if (sha256_file(candidate) != item.get("candidate_sha256")
                or receipt.get("image_sha256") != item.get("candidate_sha256")
                or receipt.get("forwarded") is not True
                or not HASH_RE.fullmatch(str(receipt.get("result_fingerprint", "")))):
            raise GuardError("驳回历史候选与回执摘要不一致")
        review = item.get("rejection_review")
        if not isinstance(review, dict) or review.get("content_status") not in {"pass", "fail"}:
            raise GuardError("驳回历史缺少有效审核")
        if review["content_status"] == "pass":
            probe = dict(component, **{k: item[k] for k in ('attempt_id', 'candidate_path', 'candidate_sha256')},
                         review_note=review.get('review_note'))
            _validate_review_evidence(probe, content_only=True)
            _validate_transparency_failure(review, candidate)


def _validate_output_review(component: dict[str, Any]) -> None:
    note = component.get("review_note", {})
    for key in ("content", "output"):
        item = note.get(key)
        if not isinstance(item, dict) or item.get("status") != "pass" or len(str(item.get("details", "")).strip()) < 8:
            raise GuardError(f"审核缺少 {key} 的具体通过证据")
    if note["output"].get("mode") != component["attempt_output_mode"]:
        raise GuardError("审核输出类型与本次实际输出不一致")


def _validate_output_policy(component: dict[str, Any], output_root: Path) -> None:
    if component.get("parent_stage") is not None:
        try:
            from . import two_stage_workflow as t
        except ImportError:
            import two_stage_workflow as t
        t.validate_parent_stage(component, output_root)
    target = component.get("output_mode")
    actual = component.get("attempt_output_mode")
    if target not in {"透明PNG", "单图"} or "fallback_evidence" not in component:
        raise GuardError("组件不符合当前独立透明/单图策略；禁止静默转换已有规格")
    ids = component.get("reserved_attempt_ids")
    if not isinstance(ids, list) or any(not isinstance(aid, str) or not aid for aid in ids) or len(ids) != len(set(ids)) or len(ids) != component.get("attempts"):
        raise GuardError("调用身份历史与预留次数不一致")
    bindings = component.get("generation_input_bindings", [])
    if not isinstance(bindings, list):
        raise GuardError("冻结输入历史必须为列表")
    seen = set()
    for binding in bindings:
        if not isinstance(binding, dict):
            raise GuardError("冻结输入绑定格式损坏")
        aid, revision = binding.get("attempt_id"), binding.get("generation_revision")
        if (not isinstance(aid, str) or not aid or type(revision) is not int
                or not 1 <= revision <= component["generation_revision"] or (revision, aid) in seen
                or not HASH_RE.fullmatch(str(binding.get("sha256", "")))
                or not isinstance(binding.get("record"), dict)
                or binding["record"].get("attempt_id") != aid
                or binding.get("path") != str(output_root.resolve() / "temp" / (aid + ".generation-input.json"))
                or (revision == component["generation_revision"] and aid not in ids)):
            raise GuardError("冻结输入历史与调用身份不一致")
        seen.add((revision, aid))
    _validate_rejection_history(component, output_root)
    if component.get("status") in {"call_reserved", "dispatched", "saved", "reviewed", "rejected_content", "committed", "done", "deferred_timeout"} and component.get("attempt_id") not in ids:
        raise GuardError(f"{component.get('status')} 调用证据缺失：当前 attempt_id 不在已预留调用历史中")
    evidence = component.get("fallback_evidence")
    if evidence is None:
        if actual != target and not (component.get("parent_stage", {}).get("phase") == "recovery" and actual == "黑白双联图"):
            raise GuardError("实际输出与约定不一致且没有兜底证据")
        return
    if target != "透明PNG" or actual != "黑白双联图" or not isinstance(evidence, dict):
        raise GuardError("双联兜底仅适用于透明组件")
    if evidence.get("generation_revision") != component.get("generation_revision"):
        raise GuardError("兜底证据 generation 不一致")
    count = evidence.get("content_attempts_at_activation")
    if type(count) is not int or not 0 <= count <= 2 or component["content_attempts"] < count:
        raise GuardError("兜底阶段计数证据不合法")
    if evidence.get("attempt_id") not in ids:
        raise GuardError("兜底证据缺少关联 attempt")
    if evidence.get("trigger") == "transparency_failed":
        if count != 2:
            raise GuardError("必须完成两次透明内容尝试才能按透明失败兜底")
        if evidence.get("review_policy") == "two-rejections-v1":
            history = component["rejection_history"][:2]
            if (len(history) != 2 or [item["content_attempts"] for item in history] != [1, 2]
                    or history[-1]["attempt_id"] != evidence.get("attempt_id")
                    or any(item["rejection_review"].get("content_status") != "pass"
                           or item["rejection_review"].get("transparency_status") != "fail"
                           for item in history)):
                raise GuardError("双联须保留连续两次仅透明失败的审核证据")
        candidate = Path(str(evidence.get("candidate_path", ""))).resolve()
        expected = (output_root / "temp" / f"{component['component_id']}.{evidence['attempt_id']}.candidate.png").resolve()
        _assert_no_reparse_chain(candidate)
        if candidate != expected or not candidate.is_file():
            raise GuardError("兜底候选证据路径无效")
        digest = sha256_file(candidate)
        receipt = evidence.get("dispatch_receipt", {})
        if digest != evidence.get("candidate_sha256") or digest != receipt.get("image_sha256") or receipt.get("forwarded") is not True or not HASH_RE.fullmatch(str(receipt.get("result_fingerprint", ""))):
            raise GuardError("兜底候选、回执摘要不一致")
        review = evidence.get("rejection_review", {})
        _validate_review_evidence(dict(component, review_note=review.get("review_note")), content_only=True)
        _validate_transparency_failure(review, candidate)
    elif evidence.get("trigger") == "unsupported_transparency":
        error = evidence.get("tool_error")
        if not isinstance(error, dict) or error.get("code") != "transparent_output_unsupported" or len(str(error.get("message", "")).strip()) < 8 or not str(error.get("evidence_ref", "")).strip():
            raise GuardError("缺少明确不支持透明的原始工具错误及证据引用")
        if not HASH_RE.fullmatch(str(error.get("result_fingerprint", ""))):
            raise GuardError("工具错误缺少当前返回对象指纹")
    else:
        raise GuardError("未知兜底触发原因")
    if component.get("status") in {"prepared", "call_reserved", "dispatched", "saved", "reviewed", "rejected_content", "committed", "done"} and component.get("attempt_id") == evidence["attempt_id"]:
        raise GuardError("双联调用不得复用透明 attempt")


def enable_pair_fallback_and_persist(
    progress_path: Path, progress: dict[str, Any], component_id: str, *,
    lock_path: Path, owner: str, run_id: str, fencing_token: str,
    tool_error: dict[str, Any] | None = None, now: int | None = None,
) -> dict[str, Any]:
    """原子启用一次双联兜底；保留已确认规格与失败证据，不调用生图。"""
    if tool_error is not None and str(progress.get("confirmation_receipt", {}).get("evidence_ref", "")).startswith("derived:"):
        raise GuardError("两步阶段须先完成两次仅透明失败，工具错误不能提前启用双联")
    draft = copy.deepcopy(progress)
    component = next((item for item in draft["components"] if item["component_id"] == component_id), None)
    if component is None:
        raise GuardError("组件不存在")
    if component.get("fallback_evidence") is not None:
        if component.get("status") == "pending":
            validate_progress(progress, Path(progress_path).parent)
            return next(item for item in progress["components"] if item["component_id"] == component_id)
        raise GuardError("双联兜底已启用，不得再次启用")
    if component.get("output_mode") != "透明PNG" or component.get("attempt_output_mode") != "透明PNG":
        raise GuardError("仅透明组件可以启用兜底")
    evidence = {
        "attempt_id": component.get("attempt_id"),
        "generation_revision": component["generation_revision"],
        "content_attempts_at_activation": component["content_attempts"],
    }
    if tool_error is not None:
        if component.get("status") != "call_reserved":
            raise GuardError("明确不支持透明的错误必须对应当前 call_reserved 调用")
        evidence.update(trigger="unsupported_transparency", tool_error=copy.deepcopy(tool_error))
        component["infrastructure_failures"] += 1
    else:
        if not _fallback_eligible(component):
            raise GuardError("尚未达到仅透明失败的兜底条件")
        evidence.update(
            trigger="transparency_failed", review_policy="two-rejections-v1", candidate_path=component["candidate_path"],
            candidate_sha256=component["candidate_sha256"],
            dispatch_receipt=copy.deepcopy(component["dispatch_receipt"]),
            rejection_review=copy.deepcopy(component["rejection_review"]),
        )
    component["fallback_evidence"] = evidence
    component["attempt_output_mode"] = "黑白双联图"
    component["status"] = "pending"
    _guarded_write_progress_core(
        progress_path, draft, lock_path, owner, run_id, fencing_token,
        now=now, operation_token=_TX_ENABLE_FALLBACK,
    )
    progress.clear()
    progress.update(draft)
    return next(item for item in progress["components"] if item["component_id"] == component_id)


def atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    validation_snapshot.assert_writable(GuardError)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temp_path.open("x", encoding="utf-8", newline="\n") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if temp_path.exists():
            temp_path.unlink()


@contextmanager
def _mutation_guard(lock_path: Path):
    """使用进程退出可释放的系统文件锁串行化状态操作。"""
    guard_path = Path(lock_path).with_name(f"{Path(lock_path).name}.mutation")
    guard_path.parent.mkdir(parents=True, exist_ok=True)
    handle = guard_path.open("a+b")
    locked = False
    try:
        handle.seek(0, os.SEEK_END)
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as exc:
                raise GuardError(f"锁正在被另一个状态操作修改：{guard_path}") from exc
        else:
            import fcntl

            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as exc:
                raise GuardError(f"锁正在被另一个状态操作修改：{guard_path}") from exc
        locked = True
        yield
    finally:
        try:
            handle.seek(0)
            if locked and os.name == "nt":
                import msvcrt

                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            elif locked:
                import fcntl

                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        finally:
            handle.close()


def _read_lock(lock_path: Path) -> dict[str, Any]:
    lock_path = Path(lock_path)
    _assert_no_reparse_chain(lock_path)
    try:
        data = json.loads(lock_path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise GuardError(f"锁文件不存在：{lock_path}") from exc
    except (OSError, json.JSONDecodeError) as exc:
        raise GuardError(f"锁文件损坏：{lock_path}") from exc
    for field in ("owner", "run_id", "fencing_token", "generation", "lease_until"):
        if field not in data:
            raise GuardError(f"锁文件缺少字段：{field}")
    return data


def _assert_lock_owner(
    data: dict[str, Any], owner: str, run_id: str, fencing_token: str
) -> None:
    if (
        data.get("owner") != owner
        or data.get("run_id") != run_id
        or data.get("fencing_token") != fencing_token
    ):
        raise GuardError("只有匹配的锁所有者、run_id 和 fencing token 才能执行该操作")


def _assert_active_lock(
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    *,
    now: int | None = None,
) -> dict[str, Any]:
    data = _read_lock(lock_path)
    _assert_lock_owner(data, owner, run_id, fencing_token)
    current_time = int(time.time()) if now is None else int(now)
    if int(data["lease_until"]) < current_time:
        raise GuardError("锁 lease 已过期")
    return data


def acquire_lock(
    lock_path: Path,
    owner: str,
    run_id: str,
    lease_seconds: int,
    *,
    now: int | None = None,
) -> dict[str, Any]:
    if not owner or not run_id or lease_seconds <= 0:
        raise GuardError("锁需要非空 owner、run_id 和正数 lease_seconds")
    lock_path = Path(lock_path)
    _assert_no_reparse_chain(lock_path.parent)
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    current_time = int(time.time()) if now is None else int(now)
    data = {
        "owner": owner,
        "run_id": run_id,
        "acquired_at": current_time,
        "lease_until": current_time + lease_seconds,
        "generation": 1,
        "fencing_token": uuid.uuid4().hex,
    }
    try:
        descriptor = os.open(
            lock_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600
        )
    except FileExistsError as exc:
        raise GuardError(f"图级目录已被其他任务占用：{lock_path}") from exc
    try:
        payload = (json.dumps(data, ensure_ascii=False, sort_keys=True) + "\n").encode(
            "utf-8"
        )
        _write_all(descriptor, payload)
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    return data


def takeover_expired_lock(
    lock_path: Path,
    expected_owner: str,
    expected_run_id: str,
    new_owner: str,
    new_run_id: str,
    lease_seconds: int,
    *,
    now: int | None = None,
) -> dict[str, Any]:
    """在 mutation guard 内接管已过期且身份匹配的锁。"""

    if not new_owner or not new_run_id or lease_seconds <= 0:
        raise GuardError("接管需要非空新 owner、run_id 和正数 lease_seconds")
    lock_path = Path(lock_path)
    current_time = int(time.time()) if now is None else int(now)
    with _mutation_guard(lock_path):
        previous = _read_lock(lock_path)
        if previous.get("owner") != expected_owner or previous.get("run_id") != expected_run_id:
            raise GuardError("待接管锁的旧 owner 或 run_id 已变化")
        if int(previous["lease_until"]) >= current_time:
            raise GuardError("锁尚未过期，禁止接管")
        data = {
            "owner": new_owner,
            "run_id": new_run_id,
            "acquired_at": current_time,
            "lease_until": current_time + lease_seconds,
            "generation": int(previous["generation"]) + 1,
            "fencing_token": uuid.uuid4().hex,
        }
        atomic_write_json(lock_path, data)
    return data


def release_lock(
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    *,
    now: int | None = None,
) -> None:
    lock_path = Path(lock_path)
    with _mutation_guard(lock_path):
        data = _read_lock(lock_path)
        _assert_lock_owner(data, owner, run_id, fencing_token)
        current_time = int(time.time()) if now is None else int(now)
        if int(data["lease_until"]) < current_time:
            raise GuardError("锁 lease 已过期，旧所有者不得释放")
        lock_path.unlink()


def refresh_lock(
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    lease_seconds: int,
    *,
    now: int | None = None,
) -> dict[str, Any]:
    """仅允许当前所有者原子刷新 lease。"""

    if lease_seconds <= 0:
        raise GuardError("lease_seconds 必须是正数")
    lock_path = Path(lock_path)
    current_time = int(time.time()) if now is None else int(now)
    with _mutation_guard(lock_path):
        data = _read_lock(lock_path)
        _assert_lock_owner(data, owner, run_id, fencing_token)
        if int(data["lease_until"]) < current_time:
            raise GuardError("锁 lease 已过期，旧所有者不得刷新")
        data["lease_until"] = current_time + lease_seconds
        atomic_write_json(lock_path, data)
    return data


def _validate_progress_write_transition(
    existing: dict[str, Any], payload: dict[str, Any], operation_token: object | None
) -> None:
    """比较已持久化快照与新快照，禁止跳过状态机。"""

    if operation_token is _TX_REBUILD_ZERO_CALL:
        _assert_zero_call_rebuildable(existing)
        _validate_initial_progress(payload)
        return

    old_components = {
        item.get("component_id"): item for item in existing.get("components", [])
    }
    new_components = {
        item.get("component_id"): item for item in payload.get("components", [])
    }
    if set(old_components) != set(new_components):
        raise GuardError("通用进度写入不得增删或替换组件")
    if operation_token is _TX_RESERVE_CALL:
        reservations = [cid for cid, old in old_components.items()
            if old.get("status") == "prepared" and new_components[cid].get("status") == "call_reserved"]
        if len(reservations) != 1:
            raise GuardError("预留事务必须消费一个尚未预留的 prepared 状态，拒绝旧快照重复提交")

    for field in (
        "schema_version",
        "source_path",
        "source_copy_path",
        "source_sha256",
        "component_list_path",
        "component_list_copy_path",
        "component_list_sha256",
        "revision",
        "mode",
        "confirmation_receipt",
    ):
        if existing.get(field) != payload.get(field) and operation_token is not _TX_REBUILD_ZERO_CALL:
            raise GuardError(f"进度字段 {field} 只能由专用事务修改")

    sensitive_operations = {
        ("call_reserved", "blocked_needs_user"): (_TX_BLOCK_UNDISPATCHED, "block_undispatched_and_persist"),
        ("prepared", "call_reserved"): (_TX_RESERVE_CALL, "reserve_call"),
        ("call_reserved", "pending"): (_TX_ENABLE_FALLBACK, "enable_pair_fallback_and_persist"),
        ("deferred_timeout", "dispatched"): (_TX_CONFIRM_DISPATCH, "confirm_dispatch"),
        ("call_reserved", "dispatched"): (
            _TX_CONFIRM_DISPATCH,
            "confirm_dispatch",
        ),
        ("committed", "done"): (_TX_MARK_DONE, "mark_done"),
        ("done", "artifact_missing"): (
            _TX_ARTIFACT_MISSING,
            "mark_artifact_missing_and_persist",
        ),
        ("blocked_needs_user", "pending"): (_TX_UNLOCK, "unlock_component_and_persist"),
        ("blocked_save_path_unavailable", "pending"): (_TX_UNLOCK, "unlock_component_and_persist"),
        ("blocked_ownership_uncertain", "pending"): (_TX_UNLOCK, "unlock_component_and_persist"),
        ("done", "pending"): (_TX_REWORK, "request_rework_and_persist"),
        ("failed_max_attempts", "pending"): (_TX_REWORK, "request_rework_and_persist"),
    }
    changed = 0
    for component_id, old_component in old_components.items():
        new_component = new_components[component_id]
        old_status = old_component.get("status")
        new_status = new_component.get("status")
        if operation_token is _TX_BLOCK_UNDISPATCHED:
            allowed_fields = {'status', 'blocked_from_status', 'failure_reason', 'block_audit', 'updated_at'}
            if (old_status != 'call_reserved' or new_status != 'blocked_needs_user'
                    or any(old_component.get(k) != new_component.get(k)
                           for k in set(old_component) | set(new_component) if k not in allowed_fields)):
                raise GuardError('未派发阻塞事务只能追加阻塞证据，不能改变输入、预算或历史')
        if old_status != new_status:
            changed += 1
            required_operation = sensitive_operations.get((old_status, new_status))
            if required_operation is None and new_status in BLOCKED_STATUSES:
                if operation_token is _TX_DEFER_TIMEOUT and old_status == "call_reserved":
                    required_operation = (_TX_DEFER_TIMEOUT, "defer_timeout_and_persist")
                else:
                    required_operation = (_TX_MARK_BLOCKED, "mark_blocked_and_persist")
            if required_operation is None and new_status == "rejected_content":
                required_operation = (_TX_REJECT_CONTENT, "reject_content_and_persist")
            if required_operation is None and new_status == "deferred_timeout":
                required_operation = (_TX_DEFER_TIMEOUT, "defer_timeout_and_persist")
            if old_status == "deferred_timeout" and new_status == "pending":
                required_operation = (_TX_REQUEUE_TIMEOUT, "requeue_timeout_and_persist")
            if required_operation is not None:
                required_token, operation_name = required_operation
                if operation_token is not required_token:
                    raise GuardError(
                        f"{component_id} 状态跃迁 {old_status}->{new_status} "
                        f"必须使用 {operation_name} 专用事务"
                    )
            elif new_status not in ALLOWED_TRANSITIONS.get(str(old_status), set()):
                raise GuardError(
                    f"{component_id} 状态跃迁 {old_status}->{new_status} 不符合状态机"
                )
        counter_fields = (
            "attempts",
            "content_attempts",
            "infrastructure_failures",
            "timeout_failures",
            "timeout_retries",
            "lifetime_imagegen_calls",
        )
        for field in counter_fields:
            old_value = old_component.get(field)
            new_value = new_component.get(field)
            if old_value == new_value:
                continue
            allowed = False
            if operation_token is _TX_RESERVE_CALL and field in {
                "attempts",
                "lifetime_imagegen_calls",
            }:
                allowed = isinstance(old_value, int) and new_value == old_value + 1
            elif old_component.get("status") == "dispatched" and new_component.get("status") == "saved" and field == "content_attempts":
                allowed = isinstance(old_value, int) and new_value == old_value + 1
            elif operation_token in {_TX_MARK_BLOCKED, _TX_DEFER_TIMEOUT} and field == "infrastructure_failures":
                allowed = isinstance(old_value, int) and new_value == old_value + 1
            elif operation_token is _TX_CONFIRM_DISPATCH and field == "infrastructure_failures":
                allowed = old_status == "deferred_timeout" and new_status == "dispatched" and new_value == old_value - 1
            elif operation_token is _TX_ENABLE_FALLBACK and field == "infrastructure_failures":
                allowed = old_status == "call_reserved" and new_value == old_value + 1
            elif operation_token is _TX_DEFER_TIMEOUT and field == "timeout_failures":
                allowed = isinstance(old_value, int) and new_value == old_value + 1
            elif operation_token is _TX_REQUEUE_TIMEOUT and field == "timeout_retries":
                allowed = isinstance(old_value, int) and new_value == old_value + 1
            elif operation_token is _TX_REWORK and field != "lifetime_imagegen_calls":
                allowed = new_value == 0
            elif operation_token is _TX_REBUILD_ZERO_CALL:
                allowed = old_value == 0 and new_value == 0
            if not allowed:
                raise GuardError(f"{component_id} 的 {field} 计数只能由专用事务精确修改")
        for field in (
            "component_spec",
            "component_spec_sha256",
            "asset_name",
            "output_mode",
            "revision",
        ):
            if old_component.get(field) != new_component.get(field) and operation_token is not _TX_REBUILD_ZERO_CALL:
                raise GuardError(f"{component_id} 的 {field} 只能由专用事务修改")
        for field in ("attempt_output_mode", "fallback_evidence"):
            if old_component.get(field) != new_component.get(field) and operation_token not in {_TX_ENABLE_FALLBACK, _TX_REWORK}:
                raise GuardError(f"{field} 只能由兜底或返工专用事务修改")
        for field in ("max_content_attempts", "max_timeout_retries", "max_imagegen_calls", "parent_stage"):
            if old_component.get(field) != new_component.get(field):
                raise GuardError(f"{field} 不得在任务内修改")
        if old_component.get("timeout_attempt_ids") != new_component.get("timeout_attempt_ids"):
            if (operation_token is not _TX_DEFER_TIMEOUT
                    or new_component.get("timeout_attempt_ids") != old_component.get("timeout_attempt_ids", []) + [old_component.get("attempt_id")]):
                raise GuardError("超时调用身份只能由专用超时事务追加，不能清空或改写")
        if old_component.get("rejection_review") != new_component.get("rejection_review"):
            if operation_token not in {_TX_REJECT_CONTENT, _TX_REWORK} and not (old_status == "pending" and new_status == "prepared" and "rejection_review" not in new_component):
                raise GuardError("rejection_review 只能由驳回事务记录")
        if old_component.get("rejection_history") != new_component.get("rejection_history"):
            if operation_token is _TX_REJECT_CONTENT:
                expected = old_component.get("rejection_history", []) + [_rejection_snapshot(new_component)]
                if new_component.get("rejection_history") != expected:
                    raise GuardError("驳回历史只能追加当前调用的审核证据")
            elif not (operation_token is _TX_REWORK and new_component.get("rejection_history") == []):
                raise GuardError("驳回历史不得删除或改写")
        if old_status == "rejected_content" and new_status == "pending" and operation_token is not _TX_ENABLE_FALLBACK:
            if int(old_component.get("content_attempts", 0)) >= _content_ceiling(old_component) or _call_limit_exhausted(old_component):
                raise GuardError("当前阶段额度已满，必须走专用兜底或结束")
        if old_component.get("review_note") != new_component.get("review_note"):
            allowed_review = (old_status == "saved" and new_status == "reviewed") or (old_status == "pending" and new_status == "prepared" and "review_note" not in new_component) or operation_token is _TX_REWORK
            if not allowed_review:
                raise GuardError("通过审核记录仅可在 saved→reviewed 时写入")
        if old_component.get("dispatch_receipt") != new_component.get("dispatch_receipt"):
            allowed_receipt = operation_token in {_TX_CONFIRM_DISPATCH, _TX_REWORK, _TX_REQUEUE_TIMEOUT} or (old_status == "pending" and new_status == "prepared" and "dispatch_receipt" not in new_component)
            if not allowed_receipt:
                raise GuardError("调用回执不得通过通用写入替换")
        if old_component.get("reserved_attempt_ids") != new_component.get("reserved_attempt_ids"):
            old_ids = old_component.get("reserved_attempt_ids", [])
            new_ids = new_component.get("reserved_attempt_ids")
            if operation_token is _TX_RESERVE_CALL:
                if new_ids != old_ids + [new_component.get("attempt_id")] or new_component.get("attempt_id") in old_ids:
                    raise GuardError("调用身份历史只能追加唯一的当前 attempt_id")
            elif not (operation_token is _TX_REWORK and new_ids == []):
                raise GuardError("调用身份历史不得清除或替换")
        old_inputs = old_component.get("generation_input_bindings", [])
        new_inputs = new_component.get("generation_input_bindings", [])
        if old_inputs != new_inputs:
            if (operation_token is not _TX_RESERVE_CALL or len(new_inputs) != len(old_inputs) + 1
                    or new_inputs[:-1] != old_inputs
                    or new_inputs[-1].get("attempt_id") != new_component.get("attempt_id")):
                raise GuardError("冻结输入绑定只能在预留事务中追加，禁止补写或替换历史")
        old_generation = old_component.get("generation_revision")
        new_generation = new_component.get("generation_revision")
        if old_generation != new_generation:
            if not (
                operation_token is _TX_REWORK
                and isinstance(old_generation, int)
                and new_generation == old_generation + 1
            ):
                raise GuardError(f"{component_id} 的 generation_revision 只能由返工事务递增")
    if changed > 1:
        raise GuardError("单次进度事务只能改变一个组件状态")


def _validate_initial_progress(payload: dict[str, Any]) -> None:
    """新任务只能从零调用的 pending 组件集合开始。"""

    for component in payload.get("components", []):
        if (
            component.get("status") != "pending"
            or component.get("attempts") != 0
            or component.get("content_attempts") != 0
            or component.get("infrastructure_failures") != 0
            or component.get("timeout_failures", 0) != 0
            or component.get("timeout_retries", 0) != 0
            or component.get("lifetime_imagegen_calls") != 0
            or component.get("generation_input_bindings", []) != []
        ):
            raise GuardError("新建 schema 3 进度只能包含零调用的 pending 组件")


def _required_review_anchors(component_description: str) -> list[str]:
    """从描述的正向部分提取审核时必须逐项覆盖的可见结构短语。"""

    positive = re.split(
        r"(?:不得包含|不包含|不含|排除)", component_description, maxsplit=1
    )[0]
    anchors: list[str] = []
    for part in re.split(r"[，、；;。]+", positive):
        normalized = re.sub(
            r"^(?:只包含|包含|含有|含|保持源图中|保持|独立)", "", part.strip()
        ).strip()
        if len(normalized) >= 3 and normalized not in anchors:
            anchors.append(normalized)
    return anchors


def _validate_review_evidence(component: dict[str, Any], *, content_only=False) -> None:
    component_id = str(component.get("component_id", ""))
    review_note = component.get("review_note")
    if isinstance(review_note, dict) and review_note.get('schema') == 'standalone-policy-review-v1':
        try:
            from . import standalone_acceptance as sa
        except ImportError:
            import standalone_acceptance as sa
        sa.validate_stage_note(component, content_only=content_only)
        return
    if isinstance(review_note, dict) and review_note.get('schema') == 'single-component-evidence-v1':
        try:
            from . import two_stage_workflow as t, component_identity as ci
        except ImportError:
            import two_stage_workflow as t, component_identity as ci
        parent = component.get('parent_stage') or {}
        if not parent.get('output'):
            raise GuardError('单件证据缺少父契约绑定')
        _, contract = t._contract(parent['output'])
        record = contract.get('component_identities', {}).get(parent.get('component_id'))
        if not record or record.get('schema') != ci.STANDALONE_SCHEMA:
            raise GuardError('单件证据不能绕过旧契约审核')
        ci.require_visual_pass(review_note.get('identity_review'), record, component['candidate_path'],
                               alpha=not content_only and parent.get('phase') in {'direct', 'alpha'})
        return
    anchors = review_note.get("anchors") if isinstance(review_note, dict) else None
    source_comparison = (
        review_note.get("source_comparison") if isinstance(review_note, dict) else None
    )
    placeholder_values = {"通过", "一致", "正常", "完成", "符合", "ok"}
    valid_anchors = (
        isinstance(anchors, list)
        and bool(anchors)
        and all(
            isinstance(item, dict)
            and isinstance(item.get("anchor"), str)
            and len(item["anchor"].strip()) >= 3
            and item["anchor"].strip().casefold() not in placeholder_values
            and item.get("status") == "pass"
            for item in anchors
        )
    )
    valid_source_comparison = (
        isinstance(source_comparison, dict)
        and all(
            isinstance(source_comparison.get(field), str)
            and len(source_comparison[field].strip()) >= 4
            and source_comparison[field].strip().casefold() not in placeholder_values
            for field in ("outline", "orientation", "decoration_positions")
        )
    )
    if not valid_anchors or not valid_source_comparison:
        raise GuardError(
            f"{component_id} 缺少结构化审核、源图对照证据，或使用了占位词"
        )
    required_anchors = _required_review_anchors(
        str(component.get("component_spec", {}).get("组件描述", ""))
    )
    reviewed_anchors = [item["anchor"].strip() for item in anchors]
    missing_anchors = [
        expected
        for expected in required_anchors
        if not any(expected in reviewed for reviewed in reviewed_anchors)
    ]
    if missing_anchors:
        raise GuardError(
            f"{component_id} 的结构锚点未逐项覆盖：{'；'.join(missing_anchors)}"
        )


def _guarded_write_progress_core(
    path: Path,
    data: dict[str, Any],
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    *,
    now: int | None = None,
    operation_token: object | None = None,
) -> None:
    """持有效 fencing token 原子写入机器权威进度的内部事务核心。"""

    path = Path(path).absolute()
    lock_path = Path(lock_path).absolute()
    if path.name != "component-progress.json" or path.parent != lock_path.parent:
        raise GuardError("机器权威进度必须写入锁所在图级目录的 component-progress.json")
    _assert_no_reparse_chain(path.parent)
    current_time = int(time.time()) if now is None else int(now)
    with _mutation_guard(lock_path):
        lock = _read_lock(lock_path)
        _assert_lock_owner(lock, owner, run_id, fencing_token)
        if int(lock["lease_until"]) < current_time:
            raise GuardError("锁 lease 已过期，禁止写入进度")
        payload = dict(data)
        payload["owner"] = owner
        payload["run_id"] = run_id
        payload["lease_until"] = lock["lease_until"]
        payload["fencing_token"] = fencing_token
        payload["lock_generation"] = lock["generation"]
        if path.exists():
            if _is_reparse_point(path):
                raise GuardError("既有 component-progress.json 不是普通文件")
            try:
                existing = json.loads(path.read_text(encoding="utf-8"))
                if operation_token is _TX_REBUILD_ZERO_CALL:
                    _assert_zero_call_rebuildable(existing)
                else:
                    validate_progress(
                        existing,
                        path.parent,
                        allow_done_artifact_missing=operation_token is _TX_ARTIFACT_MISSING,
                    )
            except (OSError, UnicodeError, json.JSONDecodeError, GuardError) as exc:
                raise GuardError(f"既有旧进度损坏，禁止覆盖：{exc}") from exc
            if existing.get("schema_version") in {1, 2} and operation_token is not _TX_REBUILD_ZERO_CALL:
                raise GuardError("schema 1/2 旧进度只读，写入前必须迁移或零调用重建")
            if payload.get("schema_version") != existing.get("schema_version") and operation_token is not _TX_REBUILD_ZERO_CALL:
                raise GuardError("禁止通过通用写入改变既有进度 schema_version")
            _validate_progress_write_transition(existing, payload, operation_token)
        elif payload.get("schema_version") != 3:
            raise GuardError("新建 component-progress.json 必须使用 schema 3")
        else:
            _validate_initial_progress(payload)
        validate_progress(payload, path.parent)
        atomic_write_json(path, payload)


def guarded_write_progress(
    path: Path,
    data: dict[str, Any],
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    *,
    now: int | None = None,
) -> None:
    """执行不带敏感状态跃迁权限的通用进度写入。"""

    _guarded_write_progress_core(
        path,
        data,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=None,
    )


def assert_png_link_scope(path: Path, allowed_links=None) -> tuple:
    """已知路径按文件身份去重；链接总数必须与明确许可的同文件路径数一致。"""
    path = Path(path).absolute()
    _assert_no_reparse_chain(path)
    if path.suffix.casefold() != ".png" or not path.is_file() or _is_reparse_point(path):
        raise GuardError("权限修复目标必须是已核对的普通 PNG 文件")
    identity = path.stat()
    known = set()
    for item in [path, *(allowed_links or [])]:
        item = Path(item).absolute()
        _assert_no_reparse_chain(item)
        if item.name.casefold().startswith("source-image."):
            raise GuardError("源图工作副本不得作为 PNG 权限修复目标或许可链接")
        if item.is_file():
            info = item.stat()
            if (info.st_dev, info.st_ino) == (identity.st_dev, identity.st_ino):
                known.add(os.path.normcase(str(item.resolve())))
    if identity.st_nlink < 1 or identity.st_nlink != len(known):
        raise GuardError("PNG 存在未核对的硬链接，停止权限修改；不修改源文件或自动断开链接")
    return identity.st_dev, identity.st_ino, identity.st_nlink


def ensure_png_directory_access(path: Path, *, allowed_links=None) -> None:
    """Windows 图片沿用目标目录 ACL；不改所有者、像素或显式授权。"""
    if os.name != "nt":
        return
    import subprocess

    path = Path(path)
    before = assert_png_link_scope(path, allowed_links)
    # 0600 及私有暂存目录可能产生受保护 DACL，硬链接会原样保留。
    # 在最终候选/交付路径启用继承，保留已有显式 ACE，不授予 Everyone。
    executable = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "icacls.exe"
    try:
        # 持有文件以避免正常 Windows 文件替换在检查后换掉目标；操作期间禁止并发写入者。
        with path.open("rb") as held:
            current = os.fstat(held.fileno())
            if (current.st_dev, current.st_ino, current.st_nlink) != before:
                raise GuardError("PNG 文件身份在权限修复前发生变化")
            if assert_png_link_scope(path, allowed_links) != before:
                raise GuardError("PNG 硬链接关系在权限修复前发生变化")
            result = subprocess.run(
                [str(executable), str(path), "/inheritance:e"],
                capture_output=True, timeout=30,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            if assert_png_link_scope(path, allowed_links) != before:
                raise GuardError("PNG 硬链接关系在权限修复期间发生变化，保留现场")
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise GuardError(f"PNG 已保留，但恢复目录权限继承失败；恢复同一文件，不重新生图：{exc}") from exc
    if result.returncode:
        raise GuardError(f"PNG 已保留，但恢复目录权限继承失败（icacls={result.returncode}）；恢复同一文件，不重新生图")


def save_data_url_png(
    data_url: str, candidate_path: Path, *, max_bytes: int = 64 * 1024 * 1024
) -> dict[str, Any]:
    """把当前 image_gen 返回的 PNG data URL 独占保存为候选图。"""

    data_url = data_url.rstrip("\r\n")
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise GuardError("image_gen 结果必须是 PNG data URL")
    try:
        payload = base64.b64decode(data_url[len(prefix) :], validate=True)
    except (binascii.Error, ValueError) as exc:
        raise GuardError("PNG data URL 的 base64 数据不合法") from exc
    return _save_png_bytes(payload, candidate_path, max_bytes=max_bytes)


def save_returned_png(
    returned_path: Path,
    candidate_path: Path,
    *,
    expected_sha256: str,
    max_bytes: int = 64 * 1024 * 1024,
) -> dict[str, Any]:
    """保存当前工具明确返回的本地 PNG 原字节；路径来源由调用者核实。"""

    if not HASH_RE.fullmatch(expected_sha256):
        raise GuardError("保存返回文件需要合法的预期 SHA-256")
    returned_path = Path(returned_path)
    _assert_no_reparse_chain(returned_path)
    if not returned_path.is_file():
        raise GuardError("工具返回路径必须是普通 PNG 文件")
    if max_bytes <= 0:
        raise GuardError("PNG 大小上限必须为正数")
    with returned_path.open("rb") as stream:
        payload = stream.read(max_bytes + 1)
    if not payload or len(payload) > max_bytes:
        raise GuardError("返回 PNG 为空或超过大小上限")
    if hashlib.sha256(payload).hexdigest() != expected_sha256:
        raise GuardError("返回 PNG 与当前调用回执的图像摘要不匹配")
    return _save_png_bytes(payload, candidate_path, max_bytes=max_bytes)


def _save_png_bytes(
    payload: bytes, candidate_path: Path, *, max_bytes: int
) -> dict[str, Any]:
    """两种输入共用候选路径、独占写入和完整 PNG 校验。"""

    candidate_path = Path(candidate_path)
    _assert_no_reparse_chain(candidate_path.parent)
    if candidate_path.parent.name.casefold() != "temp":
        raise GuardError("候选图必须保存到图级 temp 目录")
    if not re.fullmatch(r"C\d{2}\.[A-Za-z0-9_-]+\.candidate\.png", candidate_path.name):
        raise GuardError("候选图文件名必须包含组件 ID 和 attempt ID")
    if not payload or len(payload) > max_bytes:
        raise GuardError("PNG 数据为空或超过大小上限")
    candidate_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        descriptor = os.open(
            candidate_path,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0),
            0o666 if os.name == "nt" else 0o600,
        )
    except FileExistsError as exc:
        raise GuardError(f"候选文件已存在，禁止覆盖：{candidate_path}") from exc
    try:
        _write_all(descriptor, payload)
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    try:
        info = validate_png(candidate_path)
    except Exception:
        candidate_path.unlink(missing_ok=True)
        raise
    info["sha256"] = sha256_file(candidate_path)
    return info


def commit_candidate(candidate: Path, final_path: Path, *, output_mode: str = "单图", allowed_links=None) -> str:
    """幂等地创建正式硬链接；候选保留到 done 状态持久化之后。"""

    candidate = Path(candidate)
    final_path = Path(final_path)
    _assert_no_reparse_chain(candidate.parent)
    _assert_no_reparse_chain(final_path.parent)
    if not candidate.is_file() or _is_reparse_point(candidate):
        raise GuardError(f"候选图必须是普通文件：{candidate}")
    validate_output_png(candidate, output_mode)
    candidate_hash = sha256_file(candidate)
    expected_final = safe_asset_path(final_path.parent, final_path.stem)
    if expected_final != final_path.resolve():
        raise GuardError(f"正式路径不安全：{final_path}")
    permitted = [candidate, final_path, *(allowed_links or [])]
    if os.name == "nt":
        assert_png_link_scope(candidate, permitted)
    if final_path.exists():
        if not final_path.is_file() or _is_reparse_point(final_path):
            raise GuardError(f"正式路径已被非普通文件占用：{final_path}")
        validate_output_png(final_path, output_mode)
        if sha256_file(final_path) != candidate_hash:
            raise GuardError(f"正式文件已存在且内容不同，禁止覆盖：{final_path}")
        ensure_png_directory_access(final_path, allowed_links=permitted)
        return candidate_hash
    try:
        os.link(candidate, final_path)
    except OSError as exc:
        raise GuardError(f"无法原子提交候选图：{exc}") from exc
    try:
        output_hash = sha256_file(final_path)
        validate_output_png(final_path, output_mode)
    except Exception:
        final_path.unlink(missing_ok=True)
        raise
    ensure_png_directory_access(final_path, allowed_links=permitted)
    return output_hash


def cleanup_committed_candidate(
    candidate: Path,
    final_path: Path,
    expected_hash: str,
    *,
    progress_path: Path,
    component_id: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> bool:
    """在 done 已持久化后清理候选；占用失败返回 False，不回滚正式图。"""

    candidate = Path(candidate)
    final_path = Path(final_path)
    if not HASH_RE.fullmatch(expected_hash):
        raise GuardError("清理候选需要合法正式产物 SHA-256")
    progress_path = Path(progress_path).absolute()
    lock_path = Path(lock_path).absolute()
    if progress_path.name != "component-progress.json" or progress_path.parent != lock_path.parent:
        raise GuardError("只能读取锁所在图级目录的权威进度 component-progress.json")
    with _mutation_guard(lock_path):
        _assert_active_lock(
            lock_path, owner, run_id, fencing_token, now=now
        )
        try:
            progress = json.loads(Path(progress_path).read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise GuardError("清理候选前无法读取机器权威进度") from exc
        component = next(
            (
                item
                for item in progress.get("components", [])
                if item.get("component_id") == component_id
            ),
            None,
        )
        if component is None or component.get("status") != "done":
            raise GuardError("只有已持久化为 done 的组件才能清理候选")
        note = component.get("review_note")
        if ("parent_stage" in component
                or isinstance(note, dict) and ("identity_review" in note or "native_transparent" in note)):
            raise GuardError("当前编排或身份审核依赖原候选，禁止清理；保留续跑、画廊及复测证据")
        if component.get("output_sha256") != expected_hash:
            raise GuardError("进度中的正式产物 SHA-256 不匹配")
        if Path(str(component.get("candidate_path", ""))).resolve() != candidate.resolve():
            raise GuardError("进度中的候选路径不匹配")
        if not final_path.is_file() or sha256_file(final_path) != expected_hash:
            raise GuardError("正式产物不存在或 SHA-256 不匹配，禁止清理候选")
        if not candidate.exists():
            return True
        if not candidate.is_file() or _is_reparse_point(candidate):
            raise GuardError("候选路径不是普通文件")
        if sha256_file(candidate) != expected_hash:
            raise GuardError("候选与正式产物内容不同，禁止清理")
        try:
            candidate.unlink()
        except PermissionError:
            return False
        return True


def transition_component(
    component: dict[str, Any],
    target: str,
    *,
    attempt_id: str | None = None,
) -> dict[str, Any]:
    current = component.get("status")
    if current not in STATUSES or target not in STATUSES:
        raise GuardError(f"未知状态转换：{current!r} -> {target!r}")

    if target not in ALLOWED_TRANSITIONS[current]:
        if current in {"call_reserved", "deferred_timeout"} and target == "dispatched":
            raise GuardError("call_reserved 必须通过 confirm_dispatch 和调用回执进入 dispatched")
        if current in BLOCKED_STATUSES and target == "pending":
            raise GuardError("阻塞状态必须通过独立解锁 API 返回 pending")
        raise GuardError(f"不允许的状态转换：{current} -> {target}")
    max_content_attempts = _content_ceiling(component)
    if target == "prepared":
        if _call_limit_exhausted(component):
            raise GuardError("已达到已绑定的调用预留上限")
        if not attempt_id:
            raise GuardError("进入 prepared 必须提供 attempt_id")
        if int(component.get("content_attempts", 0)) >= max_content_attempts:
            raise GuardError("已达到当前阶段内容尝试上限")
        if attempt_id == component.get("attempt_id"):
            raise GuardError("新尝试不得复用 attempt_id")
        for field in ("dispatch_receipt", "candidate_path", "candidate_sha256", "review_note", "rejection_review", "failure_reason"):
            component.pop(field, None)
        component["attempt_id"] = attempt_id
    elif target == "call_reserved":
        if _call_limit_exhausted(component):
            raise GuardError("已达到已绑定的调用预留上限")
        if not attempt_id or attempt_id != component.get("attempt_id"):
            raise GuardError("进入 call_reserved 必须使用 prepared 阶段的 attempt_id")
        attempts = int(component.get("attempts", 0))
        content_attempts = int(component.get("content_attempts", 0))
        if content_attempts >= max_content_attempts:
            raise GuardError("当前 revision 已达到内容尝试上限")
        component["attempts"] = attempts + 1
        component["lifetime_imagegen_calls"] = int(
            component.get("lifetime_imagegen_calls", 0)
        ) + 1
    elif target == "saved":
        content_attempts = int(component.get("content_attempts", 0))
        if content_attempts >= max_content_attempts:
            raise GuardError("当前 revision 已达到内容尝试上限")
        component["content_attempts"] = content_attempts + 1
    elif target in {"blocked_save_path_unavailable", "blocked_ownership_uncertain"} and current != "deferred_timeout":
        component["infrastructure_failures"] = int(
            component.get("infrastructure_failures", 0)
        ) + 1
    elif current == "rejected_content" and target == "pending":
        content_attempts = int(
            component.get("content_attempts", component.get("attempts", 0))
        )
        component["content_attempts"] = content_attempts
        if content_attempts >= max_content_attempts or _call_limit_exhausted(component):
            raise GuardError("已达到内容生成上限，必须转为 failed_max_attempts")
        component.pop("failure_reason", None)
    elif current == "rejected_content" and target == "failed_max_attempts":
        content_attempts = int(
            component.get("content_attempts", component.get("attempts", 0))
        )
        component["content_attempts"] = content_attempts
        if not _failure_exhausted(component):
            raise GuardError("只有已审核失败且达到内容或调用上限才能转为 failed_max_attempts")
    component["status"] = target
    return component


def defer_timed_out_component(
    component: dict[str, Any], *, elapsed_seconds: int
) -> dict[str, Any]:
    """把等待满 5 分钟的唯一调用暂存到回补队列，或在回补额度用尽后阻塞。"""

    if component.get("status") != "call_reserved":
        raise GuardError("只有 call_reserved 组件可以按超时流程暂跳")
    if elapsed_seconds < IMAGEGEN_TIMEOUT_SECONDS:
        raise GuardError(
            f"image_gen 至少等待 {IMAGEGEN_TIMEOUT_SECONDS} 秒后才能暂跳"
        )
    max_retries = int(component.get("max_timeout_retries", 1))
    retries = int(component.get("timeout_retries", 0))
    if max_retries != 1 or not 0 <= retries <= max_retries:
        raise GuardError(
            "max_timeout_retries 必须为 1，timeout_retries 必须在其额度内"
        )
    if "timeout_attempt_ids" in component:
        aid = component.get("attempt_id")
        if aid not in component.get("reserved_attempt_ids", []) or aid in component["timeout_attempt_ids"]:
            raise GuardError("超时必须绑定唯一当前预留，禁止重复计数")
        component["timeout_attempt_ids"].append(aid)
    component["timeout_failures"] = int(component.get("timeout_failures", 0)) + 1
    component["infrastructure_failures"] = int(
        component.get("infrastructure_failures", 0)
    ) + 1
    component["failure_reason"] = (
        f"image_gen 等待达到 {IMAGEGEN_TIMEOUT_SECONDS} 秒仍无明确返回"
    )
    component["status"] = (
        "deferred_timeout" if retries < max_retries else "blocked_ownership_uncertain"
    )
    return component


def requeue_timed_out_component(
    progress: dict[str, Any], component_id: str
) -> dict[str, Any]:
    """首轮结束后按清单原顺序把一个超时组件移回 pending。"""

    components = progress.get("components", [])
    active_or_pending = {
        "pending",
        "prepared",
        "call_reserved",
        "dispatched",
        "saved",
        "reviewed",
        "rejected_content",
        "committed",
    }
    if any(item.get("status") in active_or_pending for item in components):
        raise GuardError("同一界面的首轮及当前活跃组件完成前不得回补超时组件")
    first_deferred = next(
        (item for item in components if item.get("status") == "deferred_timeout"),
        None,
    )
    if first_deferred is None or first_deferred.get("component_id") != component_id:
        raise GuardError("超时组件必须按权威清单原顺序回补")
    max_retries = int(first_deferred.get("max_timeout_retries", 1))
    retries = int(first_deferred.get("timeout_retries", 0))
    if max_retries != 1 or retries >= max_retries:
        raise GuardError("超时组件已用尽回补额度")
    first_deferred["timeout_retries"] = retries + 1
    first_deferred["status"] = "pending"
    first_deferred.pop("attempt_id", None)
    first_deferred.pop("dispatch_receipt", None)
    first_deferred.pop("candidate_path", None)
    first_deferred.pop("candidate_sha256", None)
    first_deferred.pop("failure_reason", None)
    return first_deferred


def reserve_call_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    attempt_id: str,
    *,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
    generation_input_path: Path | None = None,
) -> dict[str, Any]:
    """在返回前把 call_reserved 和次数预占持久化到受 fencing 保护的进度。"""

    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    if component.get("status") != "prepared":
        raise GuardError("只有 prepared 组件可以预留生图调用")
    active_statuses = {
        "prepared",
        "call_reserved",
        "dispatched",
        "saved",
        "reviewed",
        "rejected_content",
        "committed",
    }
    other_active = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") != component_id
            and item.get("status") in active_statuses
        ),
        None,
    )
    if other_active is not None:
        raise GuardError(
            f"另一个组件 {other_active.get('component_id')} 尚未到达终态，禁止预留"
        )
    used = component.setdefault("reserved_attempt_ids", [])
    if attempt_id in used:
        raise GuardError("历史 attempt_id 已预留，禁止重复调用")
    used.append(attempt_id)
    if generation_input_path is not None:
        input_path = Path(generation_input_path).absolute()
        _assert_no_reparse_chain(input_path)
        input_path = input_path.resolve()
        expected_path = Path(progress_path).resolve().parent / "temp" / (attempt_id + ".generation-input.json")
        if input_path != expected_path:
            raise GuardError("冻结输入必须位于当前阶段当前 attempt 的固定路径")
        record = json.loads(input_path.read_text(encoding="utf-8"))
        if (record.get("attempt_id") != attempt_id
                or record.get("reference_path") != progress["source_copy_path"]
                or record.get("reference_sha256") != progress["source_sha256"]
                or not isinstance(record.get("prompt"), str) or not record["prompt"].strip()):
            raise GuardError("冻结输入与当前调用或参考图不一致")
        component.setdefault("generation_input_bindings", []).append(dict(
            attempt_id=attempt_id, generation_revision=component["generation_revision"],
            path=str(input_path), sha256=sha256_file(input_path), record=record))
    transition_component(component, "call_reserved", attempt_id=attempt_id)
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_RESERVE_CALL,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def confirm_dispatch(
    component: dict[str, Any], *, attempt_id: str, receipt: dict[str, Any]
) -> dict[str, Any]:
    """根据当前 image_gen 返回对象的不可空回执确认调用结果。"""

    if attempt_id != component.get("attempt_id"):
        raise GuardError("dispatch 回执的 attempt_id 不匹配")
    fingerprint = str(receipt.get("result_fingerprint", ""))
    image_sha256 = str(receipt.get("image_sha256", ""))
    if (
        not HASH_RE.fullmatch(fingerprint)
        or not HASH_RE.fullmatch(image_sha256)
        or receipt.get("forwarded") is not True
    ):
        raise GuardError(
            "dispatch 回执必须包含 result_fingerprint、image_sha256 并确认已 generatedImage 转发"
        )
    status = component.get("status")
    if status == "dispatched":
        existing = component.get("dispatch_receipt")
        if not isinstance(existing, dict) or any(
            existing.get(key) != value
            for key, value in (
                ("result_fingerprint", fingerprint),
                ("image_sha256", image_sha256),
                ("forwarded", True),
            )
        ):
            raise GuardError("dispatched 状态只能用同一回执恢复，禁止替换结果")
        return component
    if status == "deferred_timeout":
        if (attempt_id not in component.get("timeout_attempt_ids", [])
                or attempt_id not in component.get("reserved_attempt_ids", [])
                or component.get("dispatch_receipt") or component.get("infrastructure_failures", 0) < 1):
            raise GuardError("迟到回执与当前超时预留不匹配")
        # 保留超时历史与调用数。回执到达后同一次调用只能计入内容审核一次。
        component["infrastructure_failures"] -= 1
        component.pop("failure_reason", None)
    elif status != "call_reserved":
        raise GuardError("当前状态不允许确认 dispatch")
    component["dispatch_receipt"] = {
        "result_fingerprint": fingerprint,
        "image_sha256": image_sha256,
        "forwarded": True,
        "at": int(time.time()),
    }
    component["status"] = "dispatched"
    return component


def confirm_dispatch_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    attempt_id: str,
    *,
    receipt: dict[str, Any],
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """在返回前用 fencing 保护持久化当前 image_gen 调用回执。"""

    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    confirm_dispatch(component, attempt_id=attempt_id, receipt=receipt)
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_CONFIRM_DISPATCH,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def mark_blocked_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    target: str,
    reason: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """以专用受锁事务持久化 blocked 状态和原因。"""

    if target not in BLOCKED_STATUSES or target == "progress_corrupt":
        raise GuardError("阻塞事务目标必须是可显式进入的 blocked 状态")
    normalized_reason = reason.strip()
    if not normalized_reason:
        raise GuardError("阻塞状态必须提供非空原因")
    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    component["blocked_from_status"] = component.get("status")
    component["failure_reason"] = normalized_reason
    component["block_audit"] = {
        "reason": normalized_reason,
        "at": int(time.time()),
    }
    transition_component(component, target, attempt_id=component.get("attempt_id"))
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_MARK_BLOCKED,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def block_undispatched_and_persist(progress_path, progress, component_id, *, evidence,
                                  lock_path, owner, run_id, fencing_token):
    """保留预留计数并终止本地派发可能性；不证明服务端调用为零、不重新排队。"""
    try:
        from . import result_receipt as rr, two_stage_workflow as t
    except ImportError:
        import result_receipt as rr, two_stage_workflow as t
    if type(evidence) is not dict or set(evidence) != {'path', 'sha256'}:
        raise GuardError('恢复需要明确的证据文件绑定')
    ep = Path(evidence['path'])
    if not ep.is_absolute():
        raise GuardError('恢复证据必须使用绝对路径')
    ep = rr._path(ep)
    if sha256_file(ep) != evidence['sha256']:
        raise GuardError('恢复证据已改变')
    observation = rr._read_json(ep)
    draft = copy.deepcopy(progress)
    c = next((v for v in draft['components'] if v['component_id'] == component_id), None)
    if not c or c.get('status') != 'call_reserved' or c.get('dispatch_receipt') or c.get('candidate_path'):
        raise GuardError('只能阻塞尚无返回或候选的当前预留')
    parent = c.get('parent_stage') or {}
    directory = Path(progress_path).resolve().parent
    _, contract = t._contract(parent.get('output', ''))
    expected = dict(schema='undispatched-observation-v1', output=parent['output'],
                    component_id=parent['component_id'], phase=parent['phase'],
                    attempt_id=c['attempt_id'], contract_sha256=contract['contract_sha256'],
                    input_sha256=sha256_file(directory / 'temp' / (c['attempt_id'] + '.generation-input.json')))
    if (any(observation.get(k) != v for k, v in expected.items())
            or observation.get('dispatch_state') != 'not_started'
            or observation.get('executor_stopped') is not True
            or not isinstance(observation.get('reason'), str) or len(observation['reason'].strip()) < 4
            or not isinstance(observation.get('executor'), str) or len(observation['executor'].strip()) < 4):
        raise GuardError('恢复必须精确绑定调用，并有执行者已停止且未派发的具体证据；未知不得推断')
    proof = observation.get('tool_evidence')
    if type(proof) is not dict or set(proof) != {'path', 'sha256'} or not Path(proof['path']).is_absolute():
        raise GuardError('缺少可核对的执行记录')
    pp = rr._path(Path(proof['path']))
    if sha256_file(pp) != proof['sha256']:
        raise GuardError('执行记录摘要改变')
    # 标记不是取消后端调用。原 consumed 许可和预留永久保留，无法经此入口重发。
    c.update(status='blocked_needs_user', blocked_from_status='call_reserved',
             failure_reason=observation['reason'], block_audit=dict(
                 kind='undispatched_observation', at=int(time.time()), evidence=copy.deepcopy(evidence),
                 tool_evidence=copy.deepcopy(proof), evidence_scope='executor_attestation', actual_calls=None))
    _guarded_write_progress_core(progress_path, draft, lock_path, owner, run_id, fencing_token,
                                 operation_token=_TX_BLOCK_UNDISPATCHED)
    progress.clear()
    progress.update(draft)
    return c


def reject_content_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    reason: str,
    review: dict[str, Any] | None = None,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """以专用受锁事务持久化内容驳回；候选证据保留原位。"""

    normalized_reason = reason.strip()
    if not normalized_reason:
        raise GuardError("内容驳回必须提供非空原因")
    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    component["failure_reason"] = normalized_reason
    component["rejection_review"] = copy.deepcopy(review) if review else {"content_status": "fail", "details": normalized_reason}
    if component["rejection_review"].get("content_status") == "pass":
        probe = dict(component, review_note=component["rejection_review"].get("review_note"))
        _validate_review_evidence(probe, content_only=True)
        if component["attempt_output_mode"] != "透明PNG":
            raise GuardError("普通内容通过时只能以透明失败驳回透明候选")
        _validate_transparency_failure(component["rejection_review"], Path(component["candidate_path"]))
    transition_component(
        component, "rejected_content", attempt_id=component.get("attempt_id")
    )
    component.setdefault("rejection_history", []).append(_rejection_snapshot(component))
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_REJECT_CONTENT,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def defer_timeout_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    elapsed_seconds: int,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """持久化 5 分钟超时暂跳；重试已用尽时转为归属阻塞。"""

    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    defer_timed_out_component(component, elapsed_seconds=elapsed_seconds)
    operation_token = _TX_DEFER_TIMEOUT
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=operation_token,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def requeue_timeout_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """首轮结束后持久化一个按原顺序回补的超时组件。"""

    draft = copy.deepcopy(progress)
    requeue_timed_out_component(draft, component_id)
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_REQUEUE_TIMEOUT,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def build_resume_plan(progress: dict[str, Any]) -> list[dict[str, Any]]:
    """只读生成续跑动作；绝不把不确定调用标成可重发。"""

    actions = {
        "pending": "reserve_new_call",
        "prepared": "reserve_existing_attempt",
        "call_reserved": "recover_receipt_or_block_no_resend",
        "dispatched": "recover_save_from_same_receipt_no_resend",
        "saved": "review_without_resend",
        "reviewed": "commit_without_resend",
        "rejected_content": "resolve_rejection_without_resend",
        "committed": "mark_done_without_resend",
        "done": "skip_done",
        "blocked_needs_user": "hold_blocked",
        "blocked_save_path_unavailable": "hold_blocked",
        "blocked_ownership_uncertain": "hold_blocked",
        "deferred_timeout": "wait_for_first_pass",
        "artifact_missing": "hold_blocked",
        "failed_max_attempts": "hold_failed",
    }
    active_statuses = {
        "prepared",
        "call_reserved",
        "dispatched",
        "saved",
        "reviewed",
        "rejected_content",
        "committed",
    }
    components = progress.get("components", [])
    active = [item for item in components if item.get("status") in active_statuses]
    if len(active) > 1:
        raise GuardError("续跑计划发现多个活跃组件，必须先修复进度")
    active_id = active[0].get("component_id") if active else None
    first_pending_id = next(
        (
            item.get("component_id")
            for item in components
            if item.get("status") == "pending"
        ),
        None,
    )
    first_deferred_id = next(
        (
            item.get("component_id")
            for item in components
            if item.get("status") == "deferred_timeout"
        ),
        None,
    )
    first_pass_active = active_id is not None or first_pending_id is not None
    plan: list[dict[str, Any]] = []
    for component in components:
        component_id = component.get("component_id")
        status = component.get("status")
        if status not in actions:
            raise GuardError(f"续跑计划遇到未知状态：{status!r}")
        action = actions[status]
        if status == "rejected_content" and _fallback_eligible(component):
            action = "enable_pair_fallback_without_resend"
        elif status == "rejected_content" and _failure_exhausted(component):
            action = "mark_failed_without_resend"
        if status == "pending":
            if active_id is not None:
                action = "wait_for_active_component"
            elif component_id != first_pending_id:
                action = "wait_for_previous_component"
        elif status == "deferred_timeout":
            if first_pass_active:
                action = "wait_for_first_pass"
            elif component_id == first_deferred_id:
                action = "requeue_timed_out_component"
            else:
                action = "wait_for_previous_deferred"
        plan.append(
            {
                "component_id": component_id,
                "status": status,
                "attempt_id": component.get("attempt_id"),
                "action": action,
                "new_imagegen_call_allowed": action
                in {"reserve_new_call", "reserve_existing_attempt"},
            }
        )
    return plan


def batch_completion_status(progress: dict[str, Any]) -> dict[str, Any]:
    """判断当前批次是否允许结束回合，并给出仍需执行的首个动作。"""

    plan = build_resume_plan(progress)
    terminal_for_turn = {
        "done",
        "failed_max_attempts",
        "blocked_needs_user",
        "blocked_save_path_unavailable",
        "blocked_ownership_uncertain",
        "artifact_missing",
    }
    continuation_actions = {
        "reserve_new_call",
        "reserve_existing_attempt",
        "recover_receipt_or_block_no_resend",
        "recover_save_from_same_receipt_no_resend",
        "review_without_resend",
        "commit_without_resend",
        "resolve_rejection_without_resend",
        "enable_pair_fallback_without_resend",
        "mark_done_without_resend",
        "requeue_timed_out_component",
    }
    components = progress.get("components", [])
    status_counts = {
        status: sum(1 for item in components if item.get("status") == status)
        for status in sorted(STATUSES)
        if any(item.get("status") == status for item in components)
    }
    remaining = [
        item
        for item in components
        if item.get("status") not in terminal_for_turn
    ]
    next_action = next(
        (item for item in plan if item.get("action") in continuation_actions),
        None,
    )
    can_finish = not remaining
    blocked_count = sum(
        1
        for item in components
        if item.get("status") in BLOCKED_STATUSES | {"artifact_missing"}
    )
    failed_count = sum(
        1 for item in components if item.get("status") == "failed_max_attempts"
    )
    if not can_finish:
        outcome = "continue_required"
    elif blocked_count:
        outcome = "blocked_needs_user"
    elif failed_count:
        outcome = "complete_with_failures"
    elif any(item.get("fallback_evidence") for item in components):
        outcome = "complete_with_fallbacks"
    else:
        outcome = "complete"
    return {
        "can_finish": can_finish,
        "outcome": outcome,
        "component_count": len(components),
        "done_count": sum(
            1 for item in components if item.get("status") == "done"
        ),
        "failed_count": failed_count,
        "blocked_count": blocked_count,
        "remaining_work_count": len(remaining),
        "status_counts": status_counts,
        "next_action": next_action,
    }


def build_resume_audit(
    progress: dict[str, Any], output_dir: Path
) -> list[dict[str, Any]]:
    """校验可解析进度，并把 done 产物缺失显式报告为持久化动作。"""

    output_dir = Path(output_dir).resolve()
    validate_progress(progress, output_dir, allow_done_artifact_missing=True)
    plan = build_resume_plan(progress)
    by_id = {item["component_id"]: item for item in plan}
    for component in progress.get("components", []):
        if component.get("status") != "done":
            continue
        artifact = safe_asset_path(output_dir, str(component["asset_name"]))
        if not artifact.exists():
            by_id[str(component["component_id"])].update(
                action="mark_artifact_missing",
                reason="done 正式产物缺失；先持久化 artifact_missing，禁止报告完成",
            )
    return plan


def record_progress_corruption(
    progress_path: Path,
    *,
    reason: str,
    actor: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """不覆盖损坏进度，在受锁 recovery sidecar 中记录可审计事实。"""

    progress_path = Path(progress_path).resolve()
    lock_path = Path(lock_path).resolve()
    if progress_path.name != "component-progress.json" or progress_path.parent != lock_path.parent:
        raise GuardError("损坏进度与锁必须位于同一图级目录")
    normalized_reason = reason.strip()
    normalized_actor = actor.strip()
    if not normalized_reason or not normalized_actor:
        raise GuardError("损坏进度审计需要非空 actor 和 reason")
    if not progress_path.is_file() or _is_reparse_point(progress_path):
        raise GuardError("待审计 component-progress.json 缺失或不是普通文件")
    current_time = int(time.time()) if now is None else int(now)
    with _mutation_guard(lock_path):
        lock = _read_lock(lock_path)
        _assert_lock_owner(lock, owner, run_id, fencing_token)
        if int(lock["lease_until"]) < current_time:
            raise GuardError("锁 lease 已过期，禁止写入损坏进度审计")
        payload = {
            "version": 1,
        "output_policy": OUTPUT_POLICY,
            "kind": "progress_corrupt",
            "progress_path": str(progress_path),
            "progress_bytes_sha256": hashlib.sha256(progress_path.read_bytes()).hexdigest(),
            "actor": normalized_actor,
            "reason": normalized_reason,
            "at": current_time,
            "owner": owner,
            "run_id": run_id,
            "fencing_token": fencing_token,
            "lock_generation": lock["generation"],
        }
        recovery_dir = progress_path.parent / "temp" / "recovery"
        _assert_no_reparse_chain(recovery_dir)
        recovery_dir.mkdir(parents=True, exist_ok=True)
        audit_path = recovery_dir / (
            f"progress-corrupt-{current_time}-{payload['progress_bytes_sha256'][:12]}.json"
        )
        if audit_path.exists():
            existing = json.loads(audit_path.read_text(encoding="utf-8"))
            if existing != payload:
                raise GuardError("损坏进度审计路径已被不同内容占用")
        else:
            atomic_write_json(audit_path, payload)
    return {**payload, "audit_path": str(audit_path.resolve())}


def mark_done_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """把 committed 组件以专用事务持久化为 done。"""

    draft = copy.deepcopy(progress)
    component = next(
        (
            item
            for item in draft.get("components", [])
            if item.get("component_id") == component_id
        ),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    if component.get("status") != "committed":
        raise GuardError("只有 committed 组件可以持久化为 done")
    transition_component(component, "done")
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_MARK_DONE,
    )
    progress.clear()
    progress.update(draft)
    return next(
        item
        for item in progress["components"]
        if item.get("component_id") == component_id
    )


def unlock_component(
    component: dict[str, Any], *, actor: str, reason: str, evidence: str
) -> dict[str, Any]:
    """由父任务依据明确证据解除 blocked 或 artifact_missing。"""

    if component.get("status") not in BLOCKED_STATUSES | {"artifact_missing"}:
        raise GuardError("只有阻塞或产物缺失状态可以解锁")
    if not actor or not reason or not evidence:
        raise GuardError("解锁必须记录 actor、reason 和 evidence")
    component["unlock_audit"] = {
        "actor": actor,
        "reason": reason,
        "evidence": evidence,
        "at": int(time.time()),
    }
    component["status"] = "pending"
    return component


def unlock_component_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    actor: str,
    reason: str,
    evidence: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """只把可安全重试的新调用阻塞以专用事务持久化回 pending。"""

    draft = copy.deepcopy(progress)
    component = next(
        (item for item in draft.get("components", []) if item.get("component_id") == component_id),
        None,
    )
    if component is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    if component.get("status") == "artifact_missing":
        raise GuardError("artifact_missing 必须恢复可信产物或走返工事务，不能普通解锁")
    blocked_from = component.get("blocked_from_status")
    if blocked_from not in {None, "pending", "prepared"}:
        raise GuardError("该阻塞可能已有外部调用，只能恢复原状态，不能重发")
    unlock_component(component, actor=actor, reason=reason, evidence=evidence)
    component.setdefault("block_history", []).append(
        {
            "blocked_from_status": blocked_from,
            "failure_reason": component.pop("failure_reason", None),
            "actor": actor,
            "reason": reason,
            "evidence": evidence,
            "at": int(time.time()),
        }
    )
    component.pop("blocked_from_status", None)
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_UNLOCK,
    )
    progress.clear()
    progress.update(draft)
    return next(item for item in progress["components"] if item["component_id"] == component_id)


def mark_artifact_missing_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    actor: str,
    reason: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """在正式产物缺失时保留完整 done 证据并持久化 artifact_missing。"""

    if not actor or not reason:
        raise GuardError("产物缺失审计需要 actor 和 reason")
    draft = copy.deepcopy(progress)
    component = next(
        (item for item in draft.get("components", []) if item.get("component_id") == component_id),
        None,
    )
    if component is None or component.get("status") != "done":
        raise GuardError("只有 done 组件可以转为 artifact_missing")
    artifact = safe_asset_path(Path(progress_path).parent, str(component["asset_name"]))
    if artifact.exists():
        raise GuardError("正式产物仍存在，不能标记 artifact_missing")
    transition_component(component, "artifact_missing")
    component["artifact_audit"] = {
        "actor": actor,
        "reason": reason,
        "expected_sha256": component.get("output_sha256"),
        "at": int(time.time()),
    }
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_ARTIFACT_MISSING,
    )
    progress.clear()
    progress.update(draft)
    return next(item for item in progress["components"] if item["component_id"] == component_id)


def archive_for_rework(
    progress: dict[str, Any],
    component_id: str,
    output_dir: Path,
    *,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """在有效图级锁下非破坏地归档旧正式图或验证失败证据。"""

    output_dir = Path(output_dir).resolve()
    with _mutation_guard(lock_path):
        _assert_active_lock(
            lock_path, owner, run_id, fencing_token, now=now
        )
        component = next(
            (
                item
                for item in progress.get("components", [])
                if item.get("component_id") == component_id
            ),
            None,
        )
        if component is None or component.get("status") not in {
            "done",
            "failed_max_attempts",
        }:
            raise GuardError("只能归档 done 或 failed_max_attempts 组件")
        old_revision = int(progress.get("revision", 0))
        if component["status"] == "done":
            final_path = safe_asset_path(output_dir, str(component["asset_name"]))
            expected_hash = str(component.get("output_sha256", ""))
            archive_dir = output_dir / "temp" / "archive" / f"rev-{old_revision}"
            _assert_no_reparse_chain(archive_dir)
            archive_dir.mkdir(parents=True, exist_ok=True)
            archive_path = archive_dir / final_path.name
            if not final_path.exists() and archive_path.is_file():
                if not HASH_RE.fullmatch(expected_hash) or sha256_file(archive_path) != expected_hash:
                    raise GuardError("已有返工归档与进度摘要不匹配")
                return {
                    "verified": True,
                    "component_id": component_id,
                    "old_revision": old_revision,
                    "path": str(archive_path.resolve()),
                    "sha256": expected_hash,
                }
            if not final_path.is_file() or not HASH_RE.fullmatch(expected_hash):
                raise GuardError("done 组件缺少可验证的正式产物")
            validate_png(final_path)
            if sha256_file(final_path) != expected_hash:
                raise GuardError("正式产物 SHA-256 与进度不匹配")
            created = False
            if archive_path.exists():
                if not archive_path.is_file() or sha256_file(archive_path) != expected_hash:
                    raise GuardError("返工归档路径已被不同内容占用")
            else:
                os.link(final_path, archive_path)
                created = True
            # 正式文件在返工账本成功落盘前保持不动，避免 done+缺失产物窗口。
        else:
            artifacts = component.get("failure_artifacts")
            if not isinstance(artifacts, list) or not artifacts:
                raise GuardError("failed_max_attempts 组件缺少失败证据")
            latest = artifacts[-1]
            archive_path = Path(str(latest.get("path", "")))
            expected_hash = str(latest.get("sha256", ""))
            _assert_no_reparse_chain(archive_path)
            if not archive_path.is_file() or not HASH_RE.fullmatch(expected_hash):
                raise GuardError("失败证据不存在或摘要不合法")
            if sha256_file(archive_path) != expected_hash:
                raise GuardError("失败证据 SHA-256 不匹配")
        return {
            "verified": True,
            "component_id": component_id,
            "old_revision": old_revision,
            "path": str(archive_path.resolve()),
            "sha256": expected_hash,
        }


def request_rework(
    progress: dict[str, Any],
    component_id: str,
    *,
    output_dir: Path,
    archive_record: dict[str, Any],
    actor: str,
    reason: str,
) -> dict[str, Any]:
    """创建新 generation，并重置指定组件的本 generation 尝试。"""

    if not actor or not reason:
        raise GuardError("返工必须记录 actor 和 reason")
    if archive_record.get("verified") is not True or not archive_record.get("path") or not HASH_RE.fullmatch(
        str(archive_record.get("sha256", ""))
    ):
        raise GuardError("返工必须提供 archive_for_rework 返回的可信归档回执")
    components = progress.get("components")
    if not isinstance(components, list):
        raise GuardError("返工进度缺少 components")
    target = next(
        (item for item in components if item.get("component_id") == component_id), None
    )
    if target is None or target.get("status") not in {"done", "failed_max_attempts"}:
        raise GuardError("只能返工 done 或 failed_max_attempts 组件")
    if archive_record.get("component_id") != component_id or archive_record.get(
        "old_revision"
    ) != progress.get("revision"):
        raise GuardError("返工归档回执的组件或 revision 不匹配")
    archive_path = Path(str(archive_record["path"]))
    _assert_no_reparse_chain(archive_path)
    if not archive_path.is_file() or sha256_file(archive_path) != archive_record["sha256"]:
        raise GuardError("返工归档文件不存在或 SHA-256 不匹配")
    output_root = Path(output_dir).resolve()
    try:
        archive_path.resolve().relative_to((output_root / "temp").resolve())
    except ValueError as exc:
        raise GuardError("返工归档必须位于图级 temp 目录") from exc
    final_path = safe_asset_path(output_root, str(target["asset_name"]))
    source_path = Path(progress["source_path"])
    component_list_path = Path(progress["component_list_path"])
    progress["source_sha256"] = sha256_file(source_path)
    progress["component_list_sha256"] = sha256_file(component_list_path)
    old_generation = int(target.get("generation_revision", 1))
    target["generation_revision"] = old_generation + 1
    history = target.setdefault("archive_history", [])
    history.append(
        {
            **archive_record,
            "actor": actor,
            "reason": reason,
            "old_revision": progress.get("revision"),
            "old_generation_revision": old_generation,
            "at": int(time.time()),
            "release_state": "pending" if target.get("status") == "done" else "released",
            "final_path": str(final_path),
        }
    )
    target["status"] = "pending"
    target["attempts"] = 0
    target["reserved_attempt_ids"] = []
    target["rejection_history"] = []
    target["content_attempts"] = 0
    target["infrastructure_failures"] = 0
    target["timeout_failures"] = 0
    target["timeout_retries"] = 0
    target["attempt_output_mode"] = target["output_mode"]
    target["fallback_evidence"] = None
    target.pop("rejection_review", None)
    for field in (
        "attempt_id",
        "candidate_path",
        "candidate_sha256",
        "dispatch_receipt",
        "review_note",
        "output_sha256",
        "failure_reason",
        "unlock_audit",
        "artifact_audit",
    ):
        target.pop(field, None)
    return progress


def request_rework_and_persist(
    progress_path: Path,
    progress: dict[str, Any],
    component_id: str,
    *,
    output_dir: Path,
    actor: str,
    reason: str,
    evidence: str,
    lock_path: Path,
    owner: str,
    run_id: str,
    fencing_token: str,
    now: int | None = None,
) -> dict[str, Any]:
    """非破坏归档后持久化新 generation，再释放旧正式文件。"""

    if not evidence:
        raise GuardError("返工必须记录用户证据")
    try:
        persisted_snapshot = json.loads(Path(progress_path).read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise GuardError(f"返工前无法读取机器权威进度：{exc}") from exc
    if persisted_snapshot != progress:
        raise GuardError("返工请求使用了过期进度快照，必须重新读取后再执行")
    draft = copy.deepcopy(progress)
    current = next(
        (item for item in draft.get("components", []) if item.get("component_id") == component_id),
        None,
    )
    if current is None:
        raise GuardError(f"进度中不存在组件：{component_id}")
    history = current.get("archive_history")
    if current.get("status") == "pending" and isinstance(history, list) and history:
        latest = history[-1]
        if latest.get("release_state") != "pending":
            raise GuardError("pending 组件没有待恢复的返工释放事务")
        archive_path = Path(str(latest.get("path", ""))).resolve()
        expected_hash = str(latest.get("sha256", ""))
        if not archive_path.is_file() or not HASH_RE.fullmatch(expected_hash) or sha256_file(archive_path) != expected_hash:
            raise GuardError("待恢复返工归档不存在或摘要不匹配")
        final_path = Path(str(latest.get("final_path", ""))).resolve()
        expected_final = safe_asset_path(Path(output_dir).resolve(), str(current["asset_name"]))
        if final_path != expected_final:
            raise GuardError("待恢复返工的正式路径不匹配")
        if final_path.exists():
            if not final_path.is_file() or sha256_file(final_path) != expected_hash:
                raise GuardError("待释放正式产物已变化，禁止删除")
            final_path.unlink()
        latest["release_state"] = "released"
        latest["released_at"] = int(time.time())
        _guarded_write_progress_core(
            progress_path,
            draft,
            lock_path,
            owner,
            run_id,
            fencing_token,
            now=now,
            operation_token=_TX_REWORK,
        )
        progress.clear()
        progress.update(draft)
        return next(item for item in progress["components"] if item["component_id"] == component_id)
    if current.get("status") not in {"done", "failed_max_attempts"}:
        raise GuardError("只能开始返工，或恢复待释放的返工事务")
    archive = archive_for_rework(
        draft,
        component_id,
        output_dir,
        lock_path=lock_path,
        owner=owner,
        run_id=run_id,
        fencing_token=fencing_token,
        now=now,
    )
    target_before = next(item for item in progress["components"] if item["component_id"] == component_id)
    final_path = safe_asset_path(Path(output_dir).resolve(), str(target_before["asset_name"]))
    request_rework(
        draft,
        component_id,
        output_dir=output_dir,
        archive_record=archive,
        actor=actor,
        reason=f"{reason}；证据：{evidence}",
    )
    _guarded_write_progress_core(
        progress_path,
        draft,
        lock_path,
        owner,
        run_id,
        fencing_token,
        now=now,
        operation_token=_TX_REWORK,
    )
    progress.clear()
    progress.update(draft)
    if target_before.get("status") == "done":
        if final_path.exists():
            if not final_path.is_file() or sha256_file(final_path) != archive["sha256"]:
                raise GuardError("返工正式产物在释放前发生变化，禁止删除")
            final_path.unlink()
        target_after = next(
            item for item in draft["components"] if item["component_id"] == component_id
        )
        latest = target_after["archive_history"][-1]
        latest["release_state"] = "released"
        latest["released_at"] = int(time.time())
        _guarded_write_progress_core(
            progress_path,
            draft,
            lock_path,
            owner,
            run_id,
            fencing_token,
            now=now,
            operation_token=_TX_REWORK,
        )
        progress.clear()
        progress.update(draft)
    return next(item for item in progress["components"] if item["component_id"] == component_id)


def _validate_schema3_component_state(
    component: dict[str, Any], output_root: Path, mode: str
) -> None:
    component_id = str(component.get("component_id", ""))
    required = {
        "generation_revision",
        "content_attempts",
        "max_content_attempts",
        "infrastructure_failures",
        "timeout_failures",
        "timeout_retries",
        "max_timeout_retries",
    }
    missing = sorted(required - component.keys())
    if missing:
        raise GuardError(f"{component_id} 的 schema 3 进度缺少字段：{', '.join(missing)}")
    if not isinstance(component["generation_revision"], int) or component["generation_revision"] < 1:
        raise GuardError(f"{component_id} 的 generation_revision 必须是正整数")
    if component["max_content_attempts"] != 2:
        raise GuardError(f"{component_id} 的 max_content_attempts 与 mode 不匹配")
    if "max_imagegen_calls" in component:
        limit = component["max_imagegen_calls"]
        if type(limit) is not int or limit < 1 or component.get("lifetime_imagegen_calls", 0) > limit:
            raise GuardError(f"{component_id} 的调用预留超过已绑定上限或上限无效")
    if component["max_timeout_retries"] != 1:
        raise GuardError(f"{component_id} 的 max_timeout_retries 与 mode 不匹配")
    _validate_output_policy(component, output_root)
    status = component.get("status")
    attempt_statuses = {
        "prepared",
        "call_reserved",
        "dispatched",
        "saved",
        "reviewed",
        "rejected_content",
        "committed",
        "deferred_timeout",
    }
    if status in attempt_statuses and not component.get("attempt_id"):
        raise GuardError(f"{component_id} 的 {status} 状态缺少 attempt_id")
    receipt_statuses = {"dispatched", "saved", "reviewed", "rejected_content", "committed", "done", "artifact_missing"}
    if status in receipt_statuses:
        receipt = component.get("dispatch_receipt")
        if not isinstance(receipt, dict) or receipt.get("forwarded") is not True or not HASH_RE.fullmatch(
            str(receipt.get("result_fingerprint", ""))
        ) or not HASH_RE.fullmatch(str(receipt.get("image_sha256", ""))):
            suffix = "（done 调用证据）" if status == "done" else ""
            raise GuardError(f"{component_id} 的 {status} 状态缺少 dispatch_receipt{suffix}")
    candidate_statuses = {"saved", "reviewed", "rejected_content", "committed", "done", "artifact_missing"}
    if status in candidate_statuses:
        if not component.get("candidate_path") or not HASH_RE.fullmatch(
            str(component.get("candidate_sha256", ""))
        ):
            raise GuardError(f"{component_id} 的 {status} 状态缺少 candidate 路径或摘要")
        receipt = component.get("dispatch_receipt", {})
        if component.get("candidate_sha256") != receipt.get("image_sha256"):
            raise GuardError(f"{component_id} 的候选证据链与 dispatch 回执摘要不一致")
    if status in {"saved", "reviewed", "rejected_content", "committed"}:
        candidate_path = Path(str(component["candidate_path"])).resolve()
        expected_candidate = (
            output_root / "temp" / f"{component_id}.{component['attempt_id']}.candidate.png"
        ).resolve()
        if candidate_path != expected_candidate:
            raise GuardError(f"{component_id} 的候选证据链路径不匹配")
        if not candidate_path.is_file() or _is_reparse_point(candidate_path):
            raise GuardError(f"{component_id} 的 candidate 缺失或不是普通文件")
        validate_png(candidate_path)
        if sha256_file(candidate_path) != component["candidate_sha256"]:
            raise GuardError(f"{component_id} 的 candidate SHA-256 不匹配")
    if status in {"reviewed", "committed", "done", "artifact_missing"} and not isinstance(
        component.get("review_note"), dict
    ):
        raise GuardError(f"{component_id} 的 {status} 状态缺少结构化审核 review_note")
    if status in {"reviewed", "committed", "done", "artifact_missing"}:
        _validate_review_evidence(component)
        _validate_output_review(component)
        if status in {"reviewed", "committed"}:
            validate_output_png(Path(component["candidate_path"]), component["attempt_output_mode"])
    if status in {"committed", "done", "artifact_missing"} and not HASH_RE.fullmatch(
        str(component.get("output_sha256", ""))
    ):
        raise GuardError(f"{component_id} 的 {status} 状态缺少 output_sha256")
    if status in {"committed", "done", "artifact_missing"} and component.get(
        "output_sha256"
    ) != component.get("candidate_sha256"):
        raise GuardError(f"{component_id} 的输出摘要与候选证据链不一致")
    if status == "committed":
        artifact = safe_asset_path(output_root, str(component["asset_name"]))
        if not artifact.is_file() or _is_reparse_point(artifact):
            raise GuardError(f"{component_id} 的 committed 正式产物缺失")
        validate_output_png(artifact, component.get("attempt_output_mode", component["output_mode"]))
        if sha256_file(artifact) != component["output_sha256"]:
            raise GuardError(f"{component_id} 的 committed 正式产物摘要不匹配")
    if status == "artifact_missing" and safe_asset_path(
        output_root, str(component["asset_name"])
    ).exists():
        raise GuardError(f"{component_id} 的 artifact_missing 与仍存在的正式产物矛盾")
    if status in BLOCKED_STATUSES and status != "progress_corrupt":
        if not str(component.get("failure_reason", "")).strip():
            raise GuardError(f"{component_id} 的 {status} 状态缺少 failure_reason")
    if status in {"rejected_content", "failed_max_attempts", "deferred_timeout"} and not str(
        component.get("failure_reason", "")
    ).strip():
        raise GuardError(f"{component_id} 的 {status} 状态缺少 failure_reason")
    if status == "artifact_missing" and not isinstance(component.get("artifact_audit"), dict):
        raise GuardError(f"{component_id} 的 artifact_missing 状态缺少 artifact_audit")


@validation_snapshot.operation(GuardError)
def validate_progress(
    progress: dict[str, Any], output_dir: Path, *, allow_done_artifact_missing: bool = False
) -> None:
    required = {
        "schema_version",
        "source_path",
        "source_copy_path",
        "source_sha256",
        "component_list_path",
        "component_list_copy_path",
        "component_list_sha256",
        "revision",
        "run_id",
        "owner",
        "lease_until",
        "fencing_token",
        "lock_generation",
        "components",
    }
    missing = sorted(required - progress.keys())
    if missing:
        raise GuardError(f"进度文件缺少字段：{', '.join(missing)}")
    schema_version = progress["schema_version"]
    if schema_version not in {1, 2, 3}:
        raise GuardError("不支持的进度 schema_version")
    if schema_version == 3:
        if progress.get("mode") != "standard":
            raise GuardError("schema 3 进度不符合当前统一策略；请明确规格差异，禁止自动转换")
        _validate_confirmation_receipt(progress)
    for field in ("source_sha256", "component_list_sha256"):
        if not HASH_RE.fullmatch(str(progress[field])):
            raise GuardError(f"进度字段 {field} 必须是 SHA-256")
    if not progress["run_id"] or not progress["owner"] or not progress["fencing_token"]:
        raise GuardError("进度 run_id、owner 和 fencing_token 不得为空")
    if not isinstance(progress["lease_until"], int) or progress["lease_until"] <= 0:
        raise GuardError("进度 lease_until 必须是正整数")
    if not isinstance(progress["lock_generation"], int) or progress["lock_generation"] < 1:
        raise GuardError("进度 lock_generation 必须是正整数")
    source_path = Path(progress["source_path"])
    source_copy_path = Path(progress["source_copy_path"])
    component_list_path = Path(progress["component_list_path"])
    component_list_copy_path = Path(progress["component_list_copy_path"])
    output_root = Path(output_dir).resolve()
    work_copy_root = output_root if schema_version in {2, 3} else output_root / "_inputs"
    if source_copy_path.resolve().parent != work_copy_root or source_copy_path.stem != "source-image":
        layout = "图级根目录" if schema_version in {2, 3} else "schema 1 旧工作副本目录"
        raise GuardError(f"源图工作副本必须位于{layout}并命名为 source-image.<ext>")
    if source_copy_path.suffix.casefold() != source_path.suffix.casefold():
        raise GuardError("源图工作副本扩展名必须与权威源图一致")
    if component_list_copy_path.resolve() != work_copy_root / "component-list.md":
        layout = "图级根目录" if schema_version in {2, 3} else "schema 1 旧工作副本目录"
        raise GuardError(f"组件清单工作副本必须位于{layout}并命名为 component-list.md")
    for label, path, hash_field in (
        ("源图", source_path, "source_sha256"),
        ("源图工作副本", source_copy_path, "source_sha256"),
        ("组件清单", component_list_path, "component_list_sha256"),
        ("组件清单工作副本", component_list_copy_path, "component_list_sha256"),
    ):
        _assert_no_reparse_chain(path)
        if not path.is_file() or _is_reparse_point(path):
            raise GuardError(f"{label}缺失或不是普通文件：{path}")
        if sha256_file(path) != progress[hash_field]:
            raise GuardError(f"{label} SHA-256 与进度记录不匹配")
    if os.path.samefile(source_path, source_copy_path):
        raise GuardError("源图工作副本必须是图级输出中的独立文件")
    if os.path.samefile(component_list_path, component_list_copy_path):
        raise GuardError("组件清单工作副本必须是图级输出中的独立文件")
    if not isinstance(progress["revision"], int) or progress["revision"] < 1:
        raise GuardError("进度 revision 必须是正整数")
    if not isinstance(progress["components"], list):
        raise GuardError("进度 components 必须是列表")

    authority_rows = parse_component_list(component_list_path)
    if len(progress["components"]) != len(authority_rows):
        raise GuardError("进度组件数量与权威清单不一致")

    active_statuses = {
        "prepared",
        "call_reserved",
        "dispatched",
        "saved",
        "reviewed",
        "rejected_content",
        "committed",
    }
    active_components = [
        item
        for item in progress["components"]
        if item.get("status") in active_statuses
    ]
    if len(active_components) > 1:
        raise GuardError("图级进度最多一个活跃组件")

    seen_assets: set[str] = set()
    seen_ids: set[str] = set()
    for component, authority in zip(
        progress["components"], authority_rows, strict=True
    ):
        component_id = component.get("component_id")
        asset_name = component.get("asset_name")
        status = component.get("status")
        if not component_id or not asset_name or status not in STATUSES:
            raise GuardError("组件进度缺少 component_id、asset_name 或合法 status")
        if component_id in seen_ids:
            raise GuardError(f"进度中组件编号重复：{component_id}")
        seen_ids.add(component_id)
        expected_mode = authority["输出类型"]
        if (
            component_id != authority["组件编号"]
            or asset_name != authority["组件英文名"]
            or component.get("output_mode") != expected_mode
        ):
            raise GuardError(f"{component_id} 与权威清单的编号、英文名或输出类型不一致")
        component_spec = component.get("component_spec")
        component_spec_hash = component.get("component_spec_sha256")
        if not isinstance(component_spec, dict) or not HASH_RE.fullmatch(
            str(component_spec_hash)
        ):
            raise GuardError(f"{component_id} 缺少结构化组件规格或其 SHA-256")
        canonical_spec = json.dumps(
            component_spec,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        if hashlib.sha256(canonical_spec).hexdigest() != component_spec_hash:
            raise GuardError(f"{component_id} 的组件规格 SHA-256 不匹配")
        if component_spec != authority:
            raise GuardError(f"{component_id} 的结构化规格与权威清单不一致")
        if component.get("revision") != progress["revision"]:
            raise GuardError(f"{component_id} 的 revision 与图级 revision 不匹配")
        if schema_version == 3:
            _validate_schema3_component_state(component, output_root, str(progress["mode"]))
        attempts = component.get("attempts")
        lifetime = component.get("lifetime_imagegen_calls")
        if not isinstance(attempts, int) or attempts < 0:
            raise GuardError(f"{component_id} 的 attempts 必须是非负整数")
        if not isinstance(lifetime, int) or lifetime < attempts:
            raise GuardError(f"{component_id} 的终身调用统计不得小于当前 attempts")
        content_attempts = component.get("content_attempts")
        infrastructure_failures = component.get("infrastructure_failures")
        timeout_failures = component.get("timeout_failures", 0)
        timeout_retries = component.get("timeout_retries", 0)
        max_timeout_retries = component.get("max_timeout_retries", 1)
        max_content_attempts = _content_ceiling(component)
        if schema_version in {2, 3} and (
            content_attempts is None or infrastructure_failures is None
        ):
            raise GuardError(
                f"{component_id} 的 schema 2/3 进度缺少 content_attempts 或 infrastructure_failures"
            )
        if content_attempts is not None and (
            not isinstance(content_attempts, int)
            or not 0 <= content_attempts <= max_content_attempts
        ):
            raise GuardError(
                f"{component_id} 的 content_attempts 必须是 0 到 max_content_attempts 的整数"
            )
        if infrastructure_failures is not None and (
            not isinstance(infrastructure_failures, int) or infrastructure_failures < 0
        ):
            raise GuardError(f"{component_id} 的 infrastructure_failures 必须是非负整数")
        if max_timeout_retries != 1:
            raise GuardError(f"{component_id} 的 max_timeout_retries 必须为 1")
        if (
            not isinstance(timeout_retries, int)
            or not 0 <= timeout_retries <= max_timeout_retries
        ):
            raise GuardError(
                f"{component_id} 的 timeout_retries 必须是 0 到 max_timeout_retries 的整数"
            )
        if not isinstance(timeout_failures, int) or timeout_failures not in {
            timeout_retries,
            timeout_retries + 1,
        }:
            raise GuardError(
                f"{component_id} 的 timeout_failures 必须等于 timeout_retries 或多 1"
            )
        if timeout_failures > attempts:
            raise GuardError(f"{component_id} 的超时次数不得超过实际调用数")
        if status == "deferred_timeout" and timeout_failures != timeout_retries + 1:
            raise GuardError(f"{component_id} 的 deferred_timeout 缺少当前超时证据")
        if (
            isinstance(content_attempts, int)
            and isinstance(infrastructure_failures, int)
            and content_attempts + infrastructure_failures > attempts
        ):
            raise GuardError(f"{component_id} 的内容与基础设施计数不得超过实际调用数")
        effective_content_attempts = (
            content_attempts if isinstance(content_attempts, int) else attempts
        )
        if (
            status == "failed_max_attempts"
            and not _failure_exhausted(component)
        ):
            raise GuardError(f"{component_id} 未达到内容尝试上限却标记 failed_max_attempts")
        if status in {"prepared", "call_reserved", "dispatched", "saved", "reviewed", "rejected_content", "committed"} and not component.get("attempt_id"):
            raise GuardError(f"{component_id} 的当前状态必须包含 attempt_id")
        folded = str(asset_name).casefold()
        if folded in seen_assets:
            raise GuardError(f"进度中组件英文名重复：{asset_name}")
        seen_assets.add(folded)
        artifact = safe_asset_path(Path(output_dir), str(asset_name))
        if status == "done":
            if schema_version in {2, 3}:
                receipt = component.get("dispatch_receipt")
                has_receipt = (
                    isinstance(receipt, dict)
                    and HASH_RE.fullmatch(str(receipt.get("result_fingerprint", "")))
                    and HASH_RE.fullmatch(str(receipt.get("image_sha256", "")))
                    and receipt.get("forwarded") is True
                )
                if (
                    attempts < 1
                    or not isinstance(content_attempts, int)
                    or content_attempts < 1
                    or not component.get("attempt_id")
                    or not component.get("candidate_path")
                    or not has_receipt
                ):
                    raise GuardError(
                        f"{component_id} 的 done 状态缺少调用、候选或回执证据"
                    )
                candidate_path = Path(str(component["candidate_path"])).resolve()
                expected_candidate = (
                    output_root
                    / "temp"
                    / f"{component_id}.{component['attempt_id']}.candidate.png"
                ).resolve()
                candidate_sha256 = str(component.get("candidate_sha256", ""))
                receipt_image_sha256 = str(receipt.get("image_sha256", ""))
                output_sha256 = str(component.get("output_sha256", ""))
                if (
                    candidate_path != expected_candidate
                    or not HASH_RE.fullmatch(candidate_sha256)
                    or candidate_sha256 != receipt_image_sha256
                    or candidate_sha256 != output_sha256
                ):
                    raise GuardError(f"{component_id} 的候选证据链不完整或摘要不一致")
                _validate_review_evidence(component)
            if not artifact.exists() and not allow_done_artifact_missing:
                raise GuardError(f"{component_id} 标记 done，但正式产物缺失")
            if not artifact.exists() and allow_done_artifact_missing:
                continue
            if not artifact.is_file() or _is_reparse_point(artifact):
                raise GuardError(f"{component_id} 的正式产物不是普通文件")
            validate_output_png(artifact, component.get("attempt_output_mode", component["output_mode"]))
            actual_hash = sha256_file(artifact)
            if component.get("output_sha256") != actual_hash:
                raise GuardError(f"{component_id} 的正式产物 SHA-256 不匹配")


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    list_parser = sub.add_parser("validate-list", help="校验组件清单")
    list_parser.add_argument("path", type=Path)
    list_parser.add_argument(
        "--allow-empty", action="store_true", help="允许只有表头的序号图空差异清单"
    )
    list_stats_parser = sub.add_parser("list-stats", help="统计清单行数和合集展开件数")
    list_stats_parser.add_argument("path", type=Path)
    list_stats_parser.add_argument("--allow-empty", action="store_true")
    series_parser = sub.add_parser("validate-series", help="校验同名序号系列组件清单")
    series_parser.add_argument("paths", nargs="+", type=Path)
    png_parser = sub.add_parser("validate-png", help="校验 PNG 基础完整性")
    png_parser.add_argument("path", type=Path)
    png_parser.add_argument("--require-alpha", action="store_true")
    hash_parser = sub.add_parser("sha256", help="计算文件 SHA-256")
    hash_parser.add_argument("path", type=Path)
    progress_parser = sub.add_parser("validate-progress", help="校验进度 JSON")
    progress_parser.add_argument("path", type=Path)
    progress_parser.add_argument("output_dir", type=Path)
    resume_parser = sub.add_parser("resume-plan", help="只读生成安全续跑动作")
    resume_parser.add_argument("path", type=Path)
    resume_parser.add_argument("output_dir", type=Path)
    resume_audit_parser = sub.add_parser(
        "resume-audit", help="只读校验续跑，并识别 done 产物缺失"
    )
    resume_audit_parser.add_argument("path", type=Path)
    resume_audit_parser.add_argument("output_dir", type=Path)
    progress_stats_parser = sub.add_parser(
        "progress-stats", help="统计进度中的行数、展开件数和实际生图调用数"
    )
    progress_stats_parser.add_argument("path", type=Path)
    progress_stats_parser.add_argument("output_dir", type=Path)
    can_finish_parser = sub.add_parser(
        "can-finish", help="判断批次是否允许最终答复；仍有工作时返回退出码 3"
    )
    can_finish_parser.add_argument("path", type=Path)
    can_finish_parser.add_argument("output_dir", type=Path)
    receipt_parser = sub.add_parser(
        "confirmation-receipt", help="为用户整批确认创建绑定全部清单的回执"
    )
    receipt_parser.add_argument(
        "--entry", action="append", nargs=2, required=True, metavar=("PATH", "REVISION")
    )
    receipt_parser.add_argument("--evidence-ref", required=True)
    receipt_parser.add_argument("--confirmed-at", type=int)
    receipt_parser.add_argument("--confirmation-id")
    receipt_parser.add_argument("--output-policy", choices=[OUTPUT_POLICY, TWO_STAGE_POLICY, COMPONENT_POLICY, DIRECT_FIRST_POLICY])
    init_parser = sub.add_parser(
        "init-progress", help="验证整批确认后创建图级目录、锁和 schema 3 进度"
    )
    init_parser.add_argument("source_path", type=Path)
    init_parser.add_argument("component_list_path", type=Path)
    init_parser.add_argument("output_dir", type=Path)
    init_parser.add_argument("confirmation_receipt_path", type=Path)
    init_parser.set_defaults(mode="standard")
    init_parser.add_argument("--owner", required=True)
    init_parser.add_argument("--run-id", required=True)
    init_parser.add_argument("--lease-seconds", type=int, default=900)
    rebuild_parser = sub.add_parser(
        "rebuild-zero-call", help="用新确认回执重建全 pending、零调用进度"
    )
    rebuild_parser.add_argument("path", type=Path)
    rebuild_parser.add_argument("source_path", type=Path)
    rebuild_parser.add_argument("component_list_path", type=Path)
    rebuild_parser.add_argument("confirmation_receipt_path", type=Path)
    rebuild_parser.set_defaults(mode="standard")
    rebuild_parser.add_argument("--lock-path", type=Path, required=True)
    rebuild_parser.add_argument("--owner", required=True)
    rebuild_parser.add_argument("--run-id", required=True)
    rebuild_parser.add_argument("--fencing-token", required=True)
    corrupt_parser = sub.add_parser(
        "record-progress-corruption", help="保留损坏进度并写 recovery 审计 sidecar"
    )
    corrupt_parser.add_argument("path", type=Path)
    corrupt_parser.add_argument("--reason", required=True)
    corrupt_parser.add_argument("--actor", required=True)
    corrupt_parser.add_argument("--lock-path", type=Path, required=True)
    corrupt_parser.add_argument("--owner", required=True)
    corrupt_parser.add_argument("--run-id", required=True)
    corrupt_parser.add_argument("--fencing-token", required=True)
    save_parser = sub.add_parser(
        "save-data-url", help="从标准输入保存当前 image_gen 返回的 PNG data URL"
    )
    save_parser.add_argument("candidate_path", type=Path)
    returned_parser = sub.add_parser(
        "save-returned-png", help="按回执图像摘要独占保存工具明确返回的本地 PNG"
    )
    returned_parser.add_argument("returned_path", type=Path)
    returned_parser.add_argument("candidate_path", type=Path)
    returned_parser.add_argument("--expected-sha256", required=True)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        if args.command == "validate-list":
            result: Any = parse_component_list(args.path, allow_empty=args.allow_empty)
        elif args.command == "list-stats":
            result = component_list_stats(args.path, allow_empty=args.allow_empty)
        elif args.command == "validate-series":
            result = validate_component_series(args.paths)
        elif args.command == "validate-png":
            result = validate_output_png(args.path, "透明PNG") if args.require_alpha else validate_png(args.path)
        elif args.command == "sha256":
            result = {"sha256": sha256_file(args.path)}
        elif args.command == "validate-progress":
            progress = json.loads(args.path.read_text(encoding="utf-8"))
            validate_progress(progress, args.output_dir)
            result = {"valid": True}
        elif args.command == "resume-plan":
            progress = json.loads(args.path.read_text(encoding="utf-8"))
            result = build_resume_audit(progress, args.output_dir)
        elif args.command == "resume-audit":
            progress = json.loads(args.path.read_text(encoding="utf-8"))
            result = build_resume_audit(progress, args.output_dir)
        elif args.command == "progress-stats":
            progress = json.loads(args.path.read_text(encoding="utf-8"))
            validate_progress(progress, args.output_dir)
            result = progress_statistics(progress)
        elif args.command == "can-finish":
            progress = json.loads(args.path.read_text(encoding="utf-8"))
            validate_progress(progress, args.output_dir)
            result = batch_completion_status(progress)
        elif args.command == "confirmation-receipt":
            result = build_confirmation_receipt(
                [(Path(path), int(revision)) for path, revision in args.entry],
                evidence_ref=args.evidence_ref,
                confirmed_at=args.confirmed_at,
                confirmation_id=args.confirmation_id,
                output_policy=args.output_policy,
            )
        elif args.command == "init-progress":
            receipt = json.loads(args.confirmation_receipt_path.read_text(encoding="utf-8"))
            progress, held = initialize_progress_and_lock(
                args.source_path,
                args.component_list_path,
                args.output_dir,
                confirmation_receipt=receipt,
                mode=args.mode,
                owner=args.owner,
                run_id=args.run_id,
                lease_seconds=args.lease_seconds,
            )
            result = {"progress": progress, "lock": held}
        elif args.command == "rebuild-zero-call":
            receipt = json.loads(args.confirmation_receipt_path.read_text(encoding="utf-8"))
            result = rebuild_zero_call_progress_and_persist(
                args.path,
                source_path=args.source_path,
                component_list_path=args.component_list_path,
                confirmation_receipt=receipt,
                mode=args.mode,
                lock_path=args.lock_path,
                owner=args.owner,
                run_id=args.run_id,
                fencing_token=args.fencing_token,
            )
        elif args.command == "record-progress-corruption":
            result = record_progress_corruption(
                args.path,
                reason=args.reason,
                actor=args.actor,
                lock_path=args.lock_path,
                owner=args.owner,
                run_id=args.run_id,
                fencing_token=args.fencing_token,
            )
        elif args.command == "save-data-url":
            result = save_data_url_png(sys.stdin.read(), args.candidate_path)
        elif args.command == "save-returned-png":
            result = save_returned_png(
                args.returned_path, args.candidate_path,
                expected_sha256=args.expected_sha256,
            )
        else:  # pragma: no cover
            raise GuardError("未知命令")
    except (GuardError, OSError, json.JSONDecodeError) as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    if args.command == "can-finish" and not result["can_finish"]:
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

