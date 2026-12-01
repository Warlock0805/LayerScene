"""限制历史成果校验时对源文件的访问。"""
import os
import sys
from pathlib import Path


def _within(path, root):
    return path == root or root in path.parents


def restrict_reads(materials, skill):
    root = Path(materials).resolve(strict=True)
    runtime = (Path(skill).resolve(strict=True), Path(sys.base_prefix).resolve(), Path(sys.prefix).resolve())

    def audit(event, args):
        if event != 'open' or isinstance(args[0], int):
            return
        path = Path(os.fsdecode(args[0])).resolve()
        flags = args[2]
        if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
            raise PermissionError('历史成果只读校验')
        if _within(path, root):
            return
        if path.suffix in {'.py', '.pyc', '.pyd', '.dll'} and any(_within(path, entry) for entry in runtime):
            return
        raise PermissionError(f'文件超出指定素材目录：{path}')

    sys.addaudithook(audit)
