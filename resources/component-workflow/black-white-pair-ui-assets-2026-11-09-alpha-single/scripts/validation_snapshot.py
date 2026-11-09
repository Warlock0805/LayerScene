"""单次只读操作内复用路径快照，返回前重新核对全部依赖。

显式计算会话只允许按版本及内容复用 PNG 纯计算；不跨操作缓存路径、
契约或写入许可。同长度替换并恢复 mtime 仍由内容检查发现。
外部变化使整个快照失败并清空计算缓存，下一操作重新读取。
"""
from __future__ import annotations

import copy
import hashlib
import os
from collections import OrderedDict
from contextlib import contextmanager
from contextvars import ContextVar
from functools import wraps
from pathlib import Path

_current = ContextVar("ui_asset_validation_snapshot", default=None)
_computations = ContextVar("ui_asset_pure_computations", default=None)
MAX_CACHED_BYTES = 64 * 1024 * 1024


class ComputationCache:
    """由同一运行器持有的有界纯计算缓存；激活期间仍重新核对文件与权限。"""
    def __init__(self, version, *, max_entries=256):
        if not isinstance(version, str) or not version or type(max_entries) is not int or max_entries < 1:
            raise ValueError('计算缓存需要版本标识和正整数容量')
        self.session = (version, max_entries, OrderedDict())

    def clear(self):
        self.session[2].clear()

    @contextmanager
    def activate(self):
        if active():
            raise RuntimeError('不能在校验中启动运行器计算缓存')
        existing = _computations.get()
        if existing is not None and existing[0] != self.session[0]:
            self.clear()
            raise RuntimeError('计算缓存版本不一致')
        token = _computations.set(existing if existing is not None else self.session)
        try:
            yield
        except BaseException:
            self.clear()
            _computations.get()[2].clear()
            raise
        finally:
            _computations.reset(token)


@contextmanager
def computation_session(version, *, max_entries=256):
    """同一版本进程内仅复用显式允许的纯计算，不保留路径或授权判断。"""
    if not isinstance(version, str) or not version or type(max_entries) is not int or max_entries < 1:
        raise ValueError('计算缓存需要版本标识和正整数容量')
    if _computations.get() is not None or active():
        raise RuntimeError('不能嵌套计算会话或在校验中启动')
    token = _computations.set((version, max_entries, OrderedDict()))
    try:
        yield
    finally:
        _computations.reset(token)


def _pure_result(key, compute):
    session = _computations.get()
    if session is None:
        return compute()
    version, limit, values = session
    key = (version, *key)
    if key not in values:
        values[key] = copy.deepcopy(compute())
        while len(values) > limit:
            values.popitem(last=False)
    values.move_to_end(key)
    return copy.deepcopy(values[key])


def _key(path):
    return os.path.normcase(os.path.abspath(path))


def _stamp(path):
    try:
        s = Path(path).stat()
    except FileNotFoundError:
        return None
    return (s.st_dev, s.st_ino, s.st_mode, s.st_nlink, s.st_size,
            s.st_mtime_ns, s.st_ctime_ns, getattr(s, "st_file_attributes", 0))


class _Snapshot:
    def __init__(self, error_type):
        self.error_type = error_type
        self.files = {}
        self.values = {}
        self.cached_bytes = 0

    def changed(self, path):
        raise self.error_type(f"只读校验期间依赖发生变化，请重新读取同一状态，禁止据旧快照写入：{path}")

    def observe(self, path, check_path=None):
        path = Path(path).absolute()
        key = _key(path)
        if check_path:
            check_path(path)
        stamp = _stamp(path)
        if key not in self.files:
            self.files[key] = dict(path=path, stamp=stamp, digest=None, data=None, check=check_path)
        entry = self.files[key]
        if stamp != entry["stamp"]:
            self.changed(path)
        if check_path:
            entry["check"] = check_path
        return entry

    def read(self, path, check_path=None):
        entry = self.observe(path, check_path)
        if entry["data"] is not None:
            return entry["data"]
        data = entry["path"].read_bytes()
        if _stamp(entry["path"]) != entry["stamp"]:
            self.changed(entry["path"])
        digest = hashlib.sha256(data).hexdigest()
        if entry["digest"] is not None and entry["digest"] != digest:
            self.changed(entry["path"])
        entry["digest"] = digest
        if self.cached_bytes + len(data) <= MAX_CACHED_BYTES:
            entry["data"] = data
            self.cached_bytes += len(data)
        return data

    def digest(self, path, check_path=None):
        entry = self.observe(path, check_path)
        if entry["digest"] is None:
            self.read(path, check_path)
        return entry["digest"]

    def verify(self):
        # 每个依赖在返回前重读一次；不能仅以 size/mtime 证明内容不变。
        for entry in self.files.values():
            path = entry["path"]
            if entry["check"]:
                entry["check"](path)
            if _stamp(path) != entry["stamp"]:
                self.changed(path)
            if entry["digest"] is not None:
                digest = hashlib.sha256()
                with path.open("rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        digest.update(chunk)
                if digest.hexdigest() != entry["digest"] or _stamp(path) != entry["stamp"]:
                    self.changed(path)


def operation(error_type):
    """只装饰只读边界；内层校验共享同一快照，最外层返回前统一复核。"""
    def decorate(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            if _current.get() is not None:
                return fn(*args, **kwargs)
            snapshot = _Snapshot(error_type)
            token = _current.set(snapshot)
            try:
                result = fn(*args, **kwargs)
                snapshot.verify()
                return result
            except BaseException:
                if _computations.get() is not None:
                    _computations.get()[2].clear()
                raise
            finally:
                _current.reset(token)
        return wrapped
    return decorate


def active():
    return _current.get() is not None


def assert_writable(error_type):
    if active():
        raise error_type("只读校验快照内禁止执行工作流写入；先退出校验，再重新检查写入前提")


def read_bytes(path, check_path=None):
    snapshot = _current.get()
    return snapshot.read(path, check_path) if snapshot else Path(path).read_bytes()


def digest(path, check_path=None):
    snapshot = _current.get()
    if snapshot is None:
        raise RuntimeError("digest 仅在校验快照内使用")
    return snapshot.digest(path, check_path)


def exists(path, check_path=None):
    snapshot = _current.get()
    return snapshot.observe(path, check_path)["stamp"] is not None if snapshot else Path(path).exists()


def memo(key, compute):
    snapshot = _current.get()
    if snapshot is None:
        return compute()
    if key not in snapshot.values:
        snapshot.values[key] = copy.deepcopy(compute())
    # 调用者不能通过修改返回字典污染本次操作中其他校验者的结果。
    return copy.deepcopy(snapshot.values[key])


def file_result(namespace, error_type, *, by_content=False, check_path=None, process_cache=False):
    if process_cache and not by_content:
        raise ValueError('跨操作缓存只允许与路径无关的纯计算')
    def decorate(fn):
        @operation(error_type)
        @wraps(fn)
        def wrapped(path):
            # 每条路径先独立核验并登记依赖；只有与路径无关的解析结果可按内容复用。
            fingerprint = digest(path, check_path)
            key = (namespace, None if by_content else _key(path), fingerprint)
            compute = lambda: fn(path)
            if process_cache:
                return memo(key, lambda: _pure_result((fn, namespace, fingerprint), compute))
            return memo(key, compute)
        return wrapped
    return decorate
