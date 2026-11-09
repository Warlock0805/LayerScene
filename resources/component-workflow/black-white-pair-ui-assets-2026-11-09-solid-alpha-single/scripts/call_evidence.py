"""只读汇总本地调用证据；本地回执不能认证外部工具调用。

summarize_progress(progress, output_root) 用于一个 schema 3 账本；
summarize_stages([(progress, output_root), ...]) 对多个阶段统一去重。
本模块不修复账本、不扫描未引用的历史文件，也不据候选图推断调用。
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

try:
    from . import workflow_guard as g
except ImportError:
    import workflow_guard as g


def _positive_or_zero(value):
    return type(value) is int and value >= 0


def _strict_json(text):
    def valid_text(value):
        if any(0xD800 <= ord(char) <= 0xDFFF for char in value):
            raise ValueError("JSON 不允许孤立 Unicode surrogate")
    def pairs(values):
        result = {}
        for key, value in values:
            valid_text(key)
            if key in result:
                raise ValueError(f"JSON 存在重复键：{key}")
            result[key] = value
        return result
    def invalid_constant(value):
        raise ValueError(f"JSON 不允许非有限值：{value}")
    result = json.loads(text, object_pairs_hook=pairs, parse_constant=invalid_constant)
    pending = [result]
    while pending:
        value = pending.pop()
        if isinstance(value, str):
            valid_text(value)
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError("JSON 不允许非有限值")
        elif isinstance(value, dict):
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)
    return result


def _candidate(record, root, component_id, attempt_id, digest):
    """验证被引用的原候选；归档或最终图不能替代候选证据。"""
    path = record.get("candidate_path")
    if not path:
        return "not_recorded"
    try:
        path = Path(path)
        expected = root / "temp" / f"{component_id}.{attempt_id}.candidate.png"
        try:
            expected.resolve().relative_to((root / "temp").resolve())
        except ValueError:
            return "path_mismatch"
        g._assert_no_reparse_chain(path)
        if not path.is_absolute() or path.resolve() != expected.resolve():
            return "path_mismatch"
        if not path.is_file():
            return "missing"
        if record.get("candidate_sha256") != digest or g.sha256_file(path) != digest:
            return "hash_mismatch"
        g.validate_png(path)
        return "verified"
    except (OSError, ValueError, TypeError, g.GuardError):
        return "unreadable_or_invalid_png"


def summarize_stages(stages):
    """返回可核对的本地证据计数；actual_calls 始终保留未知。"""
    reserved = 0
    evidence = {}
    issues = []
    unrepresented = 0
    seen_stages = {}
    conflicting_stages = set()
    seen_components = set()
    for progress, output_root in stages:
        root = Path(output_root).resolve()
        scope = str(root)
        if not isinstance(progress, dict):
            issues.append(dict(scope=scope, code="invalid_progress_shape"))
            continue
        if scope in seen_stages:
            issues.append(dict(scope=scope, code="duplicate_stage_input"))
            if progress != seen_stages[scope]:
                conflicting_stages.add(scope)
            continue
        seen_stages[scope] = progress
        if type(progress.get("schema_version")) is not int or progress.get("schema_version") != 3:
            issues.append(dict(scope=scope, code="unsupported_schema"))
            conflicting_stages.add(scope)
        components = progress.get("components")
        if not isinstance(components, list):
            issues.append(dict(scope=scope, code="invalid_components_shape"))
            continue
        for component in components:
            if not isinstance(component, dict):
                issues.append(dict(scope=scope, code="invalid_component_shape"))
                continue
            cid = component.get("component_id")
            generation = component.get("generation_revision", 1)
            if not isinstance(cid, str) or type(generation) is not int:
                issues.append(dict(scope=scope, code="invalid_component_identity"))
                continue
            prefix = f"{scope}:{cid}:generation-{generation}"
            component_key = (scope, cid, generation)
            if component_key in seen_components:
                issues.append(dict(scope=prefix, code="duplicate_component_identity"))
                conflicting_stages.add(scope)
                continue
            seen_components.add(component_key)
            count = component.get("lifetime_imagegen_calls")
            valid_count = _positive_or_zero(count)
            if not _positive_or_zero(count):
                issues.append(dict(scope=prefix, code="invalid_lifetime_reservations"))
                count = 0
            reserved += count
            ids = component.get("reserved_attempt_ids", [])
            if not isinstance(ids, list):
                issues.append(dict(scope=prefix, code="invalid_reserved_attempt_ids"))
                ids = []
            valid_ids = [aid for aid in ids if isinstance(aid, str) and aid]
            unique_ids = set(valid_ids)
            if len(unique_ids) != len(ids):
                issues.append(dict(scope=prefix, code="duplicate_or_invalid_reserved_attempt_id"))
            if len(unique_ids) > count:
                issues.append(dict(scope=prefix, code="reservation_count_mismatch"))
            unrepresented += max(0, count - len(unique_ids))
            for aid in unique_ids:
                evidence[(scope, cid, generation, aid)] = dict(
                    scope=scope, component_id=cid, generation_revision=generation,
                    attempt_id=aid, records=[],
                    conflicts=[] if valid_count and len(unique_ids) <= count else ["reservation_count_mismatch"],
                    candidate_states=[])
            history = component.get("rejection_history", [])
            if not isinstance(history, list):
                issues.append(dict(scope=prefix, code="invalid_rejection_history"))
                history = []
            for record in [*history, component]:
                if not isinstance(record, dict):
                    issues.append(dict(scope=prefix, code="invalid_history_record"))
                    continue
                receipt = record.get("dispatch_receipt")
                if not receipt:
                    continue
                aid = record.get("attempt_id")
                key = (scope, cid, generation, aid)
                if not isinstance(aid, str) or aid not in unique_ids or record.get("generation_revision", generation) != generation:
                    issues.append(dict(scope=prefix, attempt_id=aid, code="unbound_receipt"))
                    continue
                item = evidence[key]
                if (not isinstance(receipt, dict) or receipt.get("forwarded") is not True
                        or not g.HASH_RE.fullmatch(str(receipt.get("result_fingerprint", "")))
                        or not g.HASH_RE.fullmatch(str(receipt.get("image_sha256", "")))):
                    item["conflicts"].append("invalid_receipt")
                    continue
                identity = (receipt["result_fingerprint"], receipt["image_sha256"])
                item["records"].append(identity)
                item["candidate_states"].append(_candidate(record, root, cid, aid, identity[1]))
    fingerprints = {}
    for key, item in evidence.items():
        if key[0] in conflicting_stages:
            item["conflicts"].append("conflicting_or_duplicate_ledger_identity")
        identities = set(item["records"])
        if len(identities) > 1:
            item["conflicts"].append("conflicting_receipts_for_attempt")
        for fingerprint, _ in identities:
            fingerprints.setdefault(fingerprint, set()).add(key)
    for keys in fingerprints.values():
        if len(keys) > 1:
            for key in keys:
                evidence[key]["conflicts"].append("result_fingerprint_reused_across_attempts")
    returned = saved = conflicting = 0
    attempts = []
    for key in sorted(evidence, key=str):
        item = evidence[key]
        identities = set(item.pop("records"))
        item["conflicts"] = sorted(set(item["conflicts"]))
        states = item.pop("candidate_states")
        # 两份同一 attempt 记录必须一致；完整的一份不能掩盖另一份坏引用。
        bad_states = sorted(set(states) - {"verified", "not_recorded"})
        has_receipt = len(identities) == 1 and not item["conflicts"]
        item["recorded_return_receipt"] = has_receipt
        item["candidate_status"] = (bad_states[0] if bad_states else
                                    "verified" if "verified" in states else "not_recorded")
        item["candidate_issues"] = bad_states
        returned += int(has_receipt)
        saved += int(has_receipt and item["candidate_status"] == "verified")
        conflicting += int(bool(item["conflicts"]))
        attempts.append(item)
    return dict(
        schema="call-evidence-v1", evidence_scope="local_ledger_only",
        reserved_calls=reserved, actual_calls=None,
        externally_confirmed_return_lower_bound=0,
        recorded_return_receipts=returned, verified_saved_candidates=saved,
        unknown_dispatch_calls=max(0, reserved - returned),
        unknown_external_calls=reserved,
        reservations_without_attempt_details=unrepresented,
        conflicting_attempts=conflicting, attempts=attempts, issues=issues,
        limitations=["本地 JSON 回执与图片摘要只能验证本地记录一致性，不能认证真实外部调用或转发。",
                     "超时及缺失的返工历史保留未知；归档图片、预留和状态名称都不计作返回回执。"])


def summarize_progress(progress, output_root):
    return summarize_stages([(progress, output_root)])


def resolve_outcomes(summary, error_files):
    """附加显式错误证据的报告投影；不改原未知计数、预算或派发许可。"""
    import copy
    result = copy.deepcopy(summary)
    by_key = {(a['scope'], a['component_id'], a['generation_revision'], a['attempt_id']): a
              for a in result['attempts']}
    seen = set()
    explicit = 0
    for value in error_files:
        path = Path(value)
        if not path.is_absolute():
            raise g.GuardError('错误证据须使用显式绝对路径')
        g._assert_no_reparse_chain(path)
        before = g.sha256_file(path)
        data = _strict_json(path.read_text(encoding='utf-8'))
        if (type(data) is not dict or data.get('schema') != 'tool-error-observation-v1'
                or data.get('outcome') not in {'explicit_no_image', 'backend_unknown'}
                or not isinstance(data.get('observed_error'), str) or len(data['observed_error'].strip()) < 4
                or not isinstance(data.get('scope'), str) or not Path(data['scope']).is_absolute()
                or not isinstance(data.get('component_id'), str)
                or type(data.get('generation_revision')) is not int
                or not isinstance(data.get('attempt_id'), str)
                or type(data.get('tool_evidence')) is not dict):
            raise g.GuardError('错误观察缺少绑定、原始证据或明确分类')
        key = (str(Path(data['scope']).resolve()), data['component_id'], data['generation_revision'], data['attempt_id'])
        if key in seen or key not in by_key:
            raise g.GuardError('重复或不属于本次账本的错误观察')
        item = by_key[key]
        if item['recorded_return_receipt'] or item['conflicts']:
            raise g.GuardError('错误观察与返回回执或冲突记录不一致')
        binding = data['tool_evidence']
        if (set(binding) != {'path', 'sha256'} or not isinstance(binding['path'], str)
                or not Path(binding['path']).is_absolute()
                or not g.HASH_RE.fullmatch(str(binding['sha256']))):
            raise g.GuardError('原始工具错误证据绑定无效')
        original = Path(binding['path'])
        g._assert_no_reparse_chain(original)
        if g.sha256_file(original) != binding['sha256'] or g.sha256_file(path) != before:
            raise g.GuardError('错误证据已改变')
        seen.add(key)
        item['reported_outcome'] = data['outcome']
        item['error_observation'] = dict(path=str(path), sha256=before)
        explicit += data['outcome'] == 'explicit_no_image'
    result['reported_no_image_errors'] = explicit
    result['unresolved_outcome_calls'] = max(0, result['unknown_dispatch_calls'] - explicit)
    result['returned_without_verified_candidate'] = result['recorded_return_receipts'] - result['verified_saved_candidates']
    result['limitations'].append('错误分类依赖明确工具事件的人工归属记录，不认证外部账单，不按错误文字猜派发，也不授权重试。')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("progress", type=Path, nargs="+")
    parser.add_argument("--error-evidence", type=Path, action="append", default=[])
    args = parser.parse_args()
    try:
        stages = [(_strict_json(path.read_text(encoding="utf-8")), path.parent) for path in args.progress]
    except (OSError, ValueError, RecursionError) as exc:
        parser.error(str(exc))
    try:
        report = resolve_outcomes(summarize_stages(stages), args.error_evidence)
    except (g.GuardError, OSError, ValueError, TypeError, KeyError) as exc:
        parser.error(str(exc))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
