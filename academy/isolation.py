"""Fail closed on Linux if OS-level network and process restrictions cannot load."""

import os, sys, ctypes, errno
from pathlib import Path


def isolate():
    api = ctypes.CDLL("libseccomp.so.2")
    ptr = ctypes.c_void_p
    api.seccomp_init.argtypes = [ctypes.c_uint32]
    api.seccomp_init.restype = ptr
    api.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    api.seccomp_rule_add.argtypes = [ptr, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    api.seccomp_load.argtypes = [ptr]
    api.seccomp_release.argtypes = [ptr]
    ctx = api.seccomp_init(0x7FFF0000)
    if not ctx:
        raise RuntimeError("Worker isolation unavailable")
    try:
        for (
            name
        ) in "socket socketpair connect bind listen accept accept4 sendto sendmsg sendmmsg recvmsg execve execveat fork vfork clone clone3 ptrace mount unshare setns process_vm_readv process_vm_writev bpf kill io_uring_setup truncate ftruncate link linkat symlink symlinkat unlink unlinkat rename renameat renameat2 creat".split():
            code = api.seccomp_syscall_resolve_name(name.encode())
            if code >= 0 and api.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, code, 0):
                raise RuntimeError(name)
        if api.seccomp_load(ctx):
            raise RuntimeError("Worker filter unavailable")
    finally:
        api.seccomp_release(ctx)
    dirs = tuple((Path(s) / "lib").resolve() for s in (sys.prefix, sys.base_prefix)) + (
        Path("/usr/share/zoneinfo"),
    )
    allowed = {
        Path(__file__).resolve().with_name("chemistry.py"),
        Path("/etc/localtime").resolve(),
        Path("/dev/urandom"),
    }

    def handler(event, args):
        if event != "open" or isinstance(args[0], int):
            return
        path = Path(os.fsdecode(args[0])).resolve()
        if args[2] & (
            os.O_RDWR | os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_APPEND
        ) or (path not in allowed and not any(p in path.parents for p in dirs)):
            raise PermissionError("Worker file access restricted")

    sys.addaudithook(handler)
