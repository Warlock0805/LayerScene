#!/usr/bin/env python3
"""核对一次返回对象并保存原始 PNG；不派发、不转发、不改写工作流账本。

先在实际返回上下文执行 generatedImage(result)，将同一对象完整保存一次。
Python 不能自动读取 functions isolate 的对象，首次文件传递仍由执行者负责。
后续仅传文件路径和摘要；不要将完整对象拼入 shell 参数或打印到日志。
fingerprint 使用 UTF-8、ensure_ascii=False、sort_keys=True、无空白 JSON。
该摘要是本地一致性证据，不是服务端签名，也不证明调用实际发生或已转发。
调用者须保持现有工作流锁；本程序不代替 confirm_dispatch / saved 事务。
"""
from __future__ import annotations

import argparse
import base64
import binascii
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from typing import Any

try:
    from . import workflow_guard as g
except ImportError:
    import workflow_guard as g

MAX_PNG_BYTES = 64 * 1024 * 1024
MAX_JSON_BYTES = 90 * 1024 * 1024
PREFIX = "data:image/png;base64,"


class OwnershipError(g.GuardError):
    """该返回与当前调用归属无法可靠绑定。"""


def _pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise g.GuardError("JSON 含重复字段，不能确定返回对象")
        result[key] = value
    return result


def _invalid_constant(_):
    raise g.GuardError("JSON 不允许非有限数值")


def _path(value: Path, *, must_exist: bool = False) -> Path:
    try:
        value = Path(value)
    except (TypeError, ValueError) as exc:
        raise g.GuardError("路径类型无效") from exc
    if not value.is_absolute() or ".." in value.parts:
        raise g.GuardError("路径须为不含父目录跳转的绝对路径")
    # 必须先检查原始路径，resolve 会隐藏链接来源。
    g._assert_no_reparse_chain(value)
    resolved = value.resolve()
    if must_exist and not resolved.is_file():
        raise g.GuardError("输入必须是现存普通文件")
    return resolved


def _read_json(path: Path, *, limit: int = MAX_JSON_BYTES) -> Any:
    path = _path(path, must_exist=True)
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if not raw or len(raw) > limit:
        raise g.GuardError("JSON 文件为空或超过大小上限")
    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=_pairs,
                          parse_constant=_invalid_constant)
    except (UnicodeError, ValueError, RecursionError) as exc:
        # 不向错误消息回显 JSON 片段，以免输出 base64。
        raise g.GuardError("返回文件不是有效的严格 UTF-8 JSON") from exc


def result_fingerprint(result: dict[str, Any]) -> str:
    """完整对象的确定性摘要；JSON 重复键只能在读文件时检测。"""
    if type(result) is not dict:
        raise g.GuardError("工具结果必须是单个 JSON 对象")
    try:
        raw = json.dumps(result, ensure_ascii=False, sort_keys=True,
                         separators=(",", ":"), allow_nan=False).encode("utf-8")
    except (TypeError, ValueError, UnicodeError, RecursionError) as exc:
        raise g.GuardError("工具结果无法确定性序列化") from exc
    return hashlib.sha256(raw).hexdigest()


def _digest(value: str) -> str:
    if not isinstance(value, str) or not g.HASH_RE.fullmatch(value):
        raise g.GuardError("摘要必须是小写 64 位十六进制 SHA-256")
    return value


def _component(stage: Path, component_id: str, attempt_id: str,
               receipt: dict[str, Any]) -> None:
    progress = _read_json(stage / "component-progress.json")
    if type(progress) is not dict:
        raise g.GuardError("进度文件顶层必须是对象")
    try:
        g.validate_progress(progress, stage)
    except g.GuardError:
        raise
    except (AttributeError, TypeError, ValueError, KeyError) as exc:
        raise g.GuardError("进度文件字段类型或结构无效") from exc
    matches = [c for c in progress["components"] if c.get("component_id") == component_id]
    if len(matches) != 1 or matches[0].get("attempt_id") != attempt_id:
        raise OwnershipError("返回对象的组件或 attempt 与当前账本不匹配")
    component = matches[0]
    if component.get("status") not in {"call_reserved", "deferred_timeout", "dispatched", "saved"}:
        raise g.GuardError("当前组件状态不允许接收或恢复保存结果")
    previous = component.get("dispatch_receipt")
    if previous and any(previous.get(k) != v for k, v in receipt.items()):
        raise OwnershipError("返回对象与已入账 dispatch 回执不一致")


def _returned_path(result: dict[str, Any], requested: Path) -> Path:
    hint = result.get("output_hint")
    # 只识别已观察到的工具路径句式；变化时停止，不解析任意自然语言猜路径。
    match = re.match(r"^Generated images are saved to [^\r\n]+ as ([^\r\n]+\.png) by default\.(?:\r?\n|$)", hint or "")
    if not match:
        raise g.GuardError("结果没有可核对的明确本地 PNG 返回路径")
    stated = _path(Path(match.group(1)), must_exist=True)
    requested = _path(requested, must_exist=True)
    if stated != requested:
        raise g.GuardError("所选本地 PNG 不等于工具明确返回的路径")
    return requested


def _install_record(record_path: Path, record: dict[str, Any]) -> None:
    """写完整、fsync 后以硬链接原子安装；已有回执绝不被替换。"""
    encoded = (json.dumps(record, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode("utf-8")
    g._assert_no_reparse_chain(record_path)
    descriptor, name = tempfile.mkstemp(prefix=f".{record_path.name}.", suffix=".tmp", dir=record_path.parent)
    staging = Path(name)
    try:
        try:
            g._write_all(descriptor, encoded)
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
        try:
            os.link(staging, record_path)
        except FileExistsError:
            if _read_json(record_path) != record:
                raise OwnershipError("并发出现不同回执，禁止覆盖")
    finally:
        staging.unlink(missing_ok=True)


def _install_candidate(candidate: Path, *, url: str, local: Path | None,
                       digest: str, max_bytes: int) -> dict[str, Any]:
    """先复用 guard 保存并完整校验，再原子安装候选，防止半写文件占用正式槽位。"""
    g._assert_no_reparse_chain(candidate)
    candidate.parent.mkdir(parents=True, exist_ok=True)
    private = Path(tempfile.mkdtemp(prefix=".result-png-", dir=candidate.parent))
    staging_dir = private / "temp"
    staged = staging_dir / candidate.name
    try:
        staging_dir.mkdir()
        if local is not None:
            info = g.save_returned_png(local, staged, expected_sha256=digest, max_bytes=max_bytes)
        else:
            info = g.save_data_url_png(url, staged, max_bytes=max_bytes)
        try:
            os.link(staged, candidate)
        except FileExistsError:
            _path(candidate, must_exist=True)
            if g.sha256_file(candidate) != digest:
                raise OwnershipError("并发出现不同候选，禁止覆盖")
            info = g.validate_png(candidate)
            info["sha256"] = digest
        g.ensure_png_directory_access(candidate, allowed_links=[staged, candidate])
        return info
    finally:
        # 只清理本次独占创建的确切路径，不递归扫描或删除目录。
        staged.unlink(missing_ok=True)
        if staging_dir.exists():
            staging_dir.rmdir()
        private.rmdir()


def accept_result(result_json_path: Path, stage_dir: Path, *, component_id: str,
                  attempt_id: str, expected_result_fingerprint: str,
                  expected_image_sha256: str, forwarded: bool,
                  returned_path: Path | None = None,
                  max_bytes: int = MAX_PNG_BYTES) -> dict[str, Any]:
    """读取一次完整结果并返回固定字段回执；已保存的相同原字节可幂等恢复。

    result_json_path 不会被重写。工具当前已观察 schema 为 image_url 和可选
    output_hint，未知字段、别名或多图结构保守拒绝。显式 returned_path 只有
    与同一对象 output_hint 的路径及 image_url 原字节摘要同时吻合才可使用。
    forwarded=True 仅记录调用者声明，不证明 generatedImage 已执行。
    """
    if not isinstance(component_id, str) or not re.fullmatch(r"C\d{2}", component_id):
        raise g.GuardError("组件 ID 格式错误")
    if not isinstance(attempt_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", attempt_id):
        raise g.GuardError("attempt ID 格式错误")
    if forwarded is not True:
        raise g.GuardError("必须由实际返回上下文确认已转发同一结果对象")
    if type(max_bytes) is not int or not 0 < max_bytes <= MAX_PNG_BYTES:
        raise g.GuardError("PNG 大小上限必须在允许范围内")
    fingerprint = _digest(expected_result_fingerprint)
    image_sha256 = _digest(expected_image_sha256)
    stage = _path(stage_dir)
    source = _path(result_json_path, must_exist=True)
    candidate = _path(stage / "temp" / f"{component_id}.{attempt_id}.candidate.png")
    record_path = _path(stage / "temp" / f"{component_id}.{attempt_id}.result-receipt.json")
    if source in {candidate, record_path, stage / "component-progress.json"}:
        raise g.GuardError("结果输入不得占用候选、回执或账本路径")
    result = _read_json(source)
    if type(result) is not dict or set(result) - {"image_url", "output_hint"}:
        raise OwnershipError("工具结果字段不受支持或存在多图/别名歧义")
    url = result.get("image_url")
    if not isinstance(url, str) or not url.startswith(PREFIX):
        raise g.GuardError("工具结果需要唯一 PNG data URL")
    if "output_hint" in result and not isinstance(result["output_hint"], str):
        raise g.GuardError("output_hint 必须是字符串")
    if result_fingerprint(result) != fingerprint:
        raise OwnershipError("完整工具对象与预期指纹不匹配")
    try:
        payload = base64.b64decode(url[len(PREFIX):].rstrip("\r\n"), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise g.GuardError("PNG data URL 编码无效") from exc
    if not payload or len(payload) > max_bytes:
        raise g.GuardError("PNG 数据为空或超过大小上限")
    if hashlib.sha256(payload).hexdigest() != image_sha256:
        raise OwnershipError("工具对象 PNG 与预期图像摘要不匹配")
    local = _returned_path(result, returned_path) if returned_path is not None else None
    if local is not None and g.sha256_file(local) != image_sha256:
        raise OwnershipError("明确返回的本地 PNG 与对象 PNG 摘要不匹配")
    # 对齐编辑器 imageDecodeIssue 的解码边界。组件素材允许任意合法分辨率；
    # 这里不把原图观察框或布局目标宽高当作模型输出尺寸。
    if payload.startswith(g.PNG_SIGNATURE) and len(payload) >= 24:
        width, height = int.from_bytes(payload[16:20], 'big'), int.from_bytes(payload[20:24], 'big')
        if width > 8192 or height > 8192 or width * height > 32_000_000:
            raise g.GuardError('返回 PNG 超出编辑器解码上限（单边 8192，3200 万像素），保留原返回核对')
    del payload
    receipt = {"result_fingerprint": fingerprint, "image_sha256": image_sha256, "forwarded": True}
    _component(stage, component_id, attempt_id, receipt)
    record = {"schema_version": 1, "component_id": component_id, "attempt_id": attempt_id,
              "candidate_path": str(candidate), "receipt": receipt,
              "evidence_scope": "local_result_consistency_only"}
    if record_path.exists() and _read_json(record_path) != record:
        raise OwnershipError("当前 attempt 已有不同回执，禁止替换")
    recovered = candidate.exists()
    if recovered:
        _path(candidate, must_exist=True)
        if g.sha256_file(candidate) != image_sha256:
            raise OwnershipError("候选文件已存在且内容不同，禁止覆盖")
        info = g.validate_png(candidate)
        info["sha256"] = image_sha256
        g.ensure_png_directory_access(candidate)
    else:
        info = _install_candidate(candidate, url=url, local=local, digest=image_sha256, max_bytes=max_bytes)
    # 接收动作本身不改变账本；期间若账本已换 attempt，拒绝交出可入账回执。
    _component(stage, component_id, attempt_id, receipt)
    if not record_path.exists():
        _install_record(record_path, record)
    return {"receipt": receipt, "candidate_path": str(candidate), "receipt_path": str(record_path),
            "png_info": info, "recovered": recovered,
            "evidence_scope": "local_result_consistency_only"}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("result_json", type=Path)
    parser.add_argument("stage_dir", type=Path)
    parser.add_argument("--component-id", required=True)
    parser.add_argument("--attempt-id", required=True)
    parser.add_argument("--result-fingerprint", required=True)
    parser.add_argument("--image-sha256", required=True)
    parser.add_argument("--forwarded", action="store_true", help="声明已在实际返回上下文转发同一对象")
    parser.add_argument("--returned-path", type=Path)
    args = parser.parse_args(argv)
    try:
        result = accept_result(args.result_json, args.stage_dir, component_id=args.component_id,
                               attempt_id=args.attempt_id, expected_result_fingerprint=args.result_fingerprint,
                               expected_image_sha256=args.image_sha256, forwarded=args.forwarded,
                               returned_path=args.returned_path)
        print(json.dumps(result, ensure_ascii=True, sort_keys=True))
        return 0
    except (g.GuardError, OSError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=True), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
