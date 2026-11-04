"""只读核验源工程的原 skill 合格投影；不迁移原路径或取得执行资格。"""
import json
import sys
from pathlib import Path

try:
    request = json.loads(sys.stdin.read())
    sys.path.insert(0, request['skillRoot'])
    from scripts import workflow_guard as g, two_stage_workflow as t
    from scripts import execution_ops as ops, delivery_qualification as dq, local_runner as lr
    output = Path(request['output'])
    g._assert_no_reparse_chain(output)
    try:
        frozen_runtime = t._read(output / 'layerscene-runtime.json')
    except FileNotFoundError:
        raise g.GuardError('原任务冻结运行库清单缺失，请保全原成果并恢复原 layerscene-runtime.json 后核对；已有 PNG 与审核历史仍可查看')
    except (OSError, ValueError, g.GuardError) as exc:
        raise g.GuardError('原任务冻结运行库清单不可读取，请保全原成果并核对原记录：' + str(exc))
    if frozen_runtime != lr.runtime_manifest():
        raise g.GuardError('原任务冻结运行库清单不兼容，请保全原成果并在对应版本核对原记录，禁止新增派发')
    root = output.parent.parent.parent.resolve()
    original_hash = g.sha256_file

    def checked_hash(path):
        path = Path(path)
        g._assert_no_reparse_chain(path)
        # 档案端点只读取本工程；外部依赖须在源工程修复为可验证绑定。
        if not path.resolve().is_relative_to(root):
            raise g.GuardError('合格依赖位于工程外，需在原工程核对并保全：' + str(path))
        return original_hash(path)

    g.sha256_file = checked_hash
    output, contract = t._contract(output)
    summary = ops.inspect(output)['summary']
    qualification = dq.project(output, contract, t.status(output))
    if not qualification.get('all_qualified'):
        raise g.GuardError('原skill尚无完整合格交付')
    entry = next(e for e in qualification['entries'] if e['component_id'] == contract['rows'][0]['组件编号'])
    path = Path(entry['path'])
    result = dict(path=str(path), sha256=g.sha256_file(path), summary=summary,
                  archived_at_source=True, dispatchGranted=False)
    print(json.dumps(result, ensure_ascii=False))
except Exception as exc:
    print(json.dumps(dict(error=str(exc)), ensure_ascii=False))
    sys.exit(1)
