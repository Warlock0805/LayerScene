"""通过原 skill 核对旧版已验收换风格交付。"""
import json
import sys
from pathlib import Path

from canvas_skill_file_scope import restrict_reads


def verify():
    skill, root, manifest, stem = sys.argv[1:]
    sys.path.insert(0, str(Path(skill) / 'scripts'))
    import ui_style_job as job

    restrict_reads(root, skill)
    value = job.load_manifest(Path(manifest))
    item = job.find_item(value, stem)
    if item.get('status') != 'accepted' or not item.get('verification'):
        raise ValueError('缺少原正式审查报告')
    job.validate_manifest(value)


try:
    verify()
    print('{}')
except Exception as exc:
    print(json.dumps({'error': str(exc)}, ensure_ascii=False))
    sys.exit(1)
