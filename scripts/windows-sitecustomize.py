"""嵌入版只为随包工作流开放脚本同目录导入，标准流统一使用 UTF-8。"""
import sys
from pathlib import Path

for stream in (sys.stdin, sys.stdout, sys.stderr):
    if stream:
        stream.reconfigure(encoding="utf-8")

resources = Path(sys.executable).resolve().parents[2] / "resources"
if sys.argv and sys.argv[0].endswith(".py"):
    directory = Path(sys.argv[0]).resolve().parent
    if directory.name == "scripts" and directory.is_relative_to(resources):
        sys.path.append(str(directory))
