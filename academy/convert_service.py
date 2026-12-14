"""Optional dedicated worker service. A private Unix socket is the only transport."""

import os, sys, socket, socketserver, subprocess, json
from pathlib import Path

LIMIT = 7 * 1024 * 1024


def local(op, payload):
    if op not in {"chem", "import", "export"} or len(payload) > LIMIT:
        raise ValueError
    proc = subprocess.run(
        [sys.executable, str(Path(__file__).resolve().with_name("worker.py")), op],
        input=payload,
        env={
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_THREAD_LIMIT": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
        },
        cwd="/tmp",
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=12,
    )
    if proc.returncode or len(proc.stdout) > 6000000:
        raise ValueError
    return proc.stdout


def dispatch(op, payload):
    if op == "import":
        from .scan import check_upload

        check_upload(payload)
    address = os.getenv("CONVERT_SOCKET")
    if not address:
        if os.environ.get("APP_ENV", "local") != "local":
            raise OSError("Isolated converter not configured.")
        return local(op, payload)
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        sock.settimeout(15)
        sock.connect(address)
        sock.sendall(op.encode("ascii") + b"\n" + payload)
        sock.shutdown(socket.SHUT_WR)
        with sock.makefile("rb") as stream:
            if stream.read(1) != b"1":
                raise ValueError
            result = stream.read(6000001)
            if len(result) > 6000000:
                raise ValueError
            return result


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(15)
        try:
            op = self.rfile.readline(10).decode("ascii").strip()
            data = local(op, self.rfile.read(LIMIT + 1))
        except (ValueError, OSError, subprocess.TimeoutExpired):
            self.wfile.write(b"0")
            return
        self.wfile.write(b"1" + data)


if __name__ == "__main__":
    addr = Path("/srv/convert/study.sock")
    os.umask(0o077)
    if addr.is_socket():
        addr.unlink()
    with socketserver.UnixStreamServer(str(addr), Handler) as server:
        server.serve_forever()
