"""ClamD streaming client for the trusted Unix socket of an isolated scanner."""

import base64
import json
import os
import socket
import struct


class Rejected(ValueError):
    pass


def check_upload(payload):
    address = os.getenv("CLAMD_SOCKET")
    if not address:
        if os.getenv("APP_ENV") == "production":
            raise OSError("Document screening unavailable")
        return
    if len(payload) > 7 * 1024**2:
        raise Rejected
    content = base64.b64decode(json.loads(payload)["data"], validate=True)
    if not 0 < len(content) <= 4500000:
        raise Rejected
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        sock.settimeout(5)
        sock.connect(address)
        sock.sendall(b"zINSTREAM\0")
        for pos in range(0, len(content), 65536):
            part = content[pos : pos + 65536]
            sock.sendall(struct.pack("!I", len(part)) + part)
        sock.sendall(b"\0" * 4)
        with sock.makefile("rb") as pipe:
            answer = pipe.read(512)
    if answer.endswith(b" FOUND\0"):
        raise Rejected
    if answer != b"stream: OK\0":
        raise OSError("Document screening unavailable")
