"""批量组件识别沿用当前绑定版本的系列顺序、逐图和整批校验。"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import workflow_guard as guard


def series(paths):
    indices = {path: i for i, path in enumerate(paths)}
    if len(indices) != len(paths):
        raise guard.GuardError("源图路径重复，请核对各页图版及独立清单")
    groups = {}
    for path in guard.order_source_series(paths):
        groups.setdefault(guard._series_group_key(path), []).append(indices[path])
    return list(groups.values())


def validate(paths, lists):
    # 在整批校验前按图检查，确保错误能定位到具体来源。
    counts = {}
    for group in series(paths):
        for position, index in enumerate(group):
            source = paths[index]
            path = source.with_name(f"{source.stem}(组件列表).md")
            if path != Path(lists[index]):
                raise guard.GuardError(f"{source.name} 请核对同级权威清单 {path.name}")
            try:
                counts[source.resolve()] = guard.component_list_stats(path, allow_empty=position > 0)
            except (guard.GuardError, OSError) as error:
                raise guard.GuardError(f"{source.name} · {error}") from error
    result = guard.validate_component_series(paths)
    for item in result["sources"]:
        path = Path(item["component_list_path"])
        stats = counts[Path(item["source_path"])]
        if (stats["row_count"] != item["list_row_count"]
                or stats["expanded_asset_count"] != item["expanded_component_count"]):
            raise guard.GuardError(f"{path.name} 行数与实际件数不符")
        item["sha256"] = guard.sha256_file(path)
    return result["sources"]


request = json.load(sys.stdin)
sources = [Path(path) for path in request["paths"]]
try:
    print(json.dumps(validate(sources, request["lists"]) if "lists" in request else series(sources)))
except (guard.GuardError, OSError) as error:
    sys.exit(str(error))
