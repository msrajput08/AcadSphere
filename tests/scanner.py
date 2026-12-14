"""Start an isolated loopback-free ClamD with one benign test signature."""

import base64, hashlib, json, os, subprocess, sys, tempfile, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from academy.scan import Rejected, check_upload


def payload(data):
    return json.dumps({"data": base64.b64encode(data).decode("ascii")}).encode()


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    db = root / "db"
    db.mkdir()
    marker = b"Academic scanner denial fixture " * 200
    (db / "fixture.hdb").write_text(
        hashlib.md5(marker).hexdigest()
        + ":"
        + str(len(marker))
        + ":StudyQuire.Fixture\n"
    )
    config = root / "clamd.conf"
    sock = root / "clamd.sock"
    config.write_text(
        f"DatabaseDirectory {db}\nLocalSocket {sock}\nForeground yes\nTemporaryDirectory {root}\nStreamMaxLength 5M\nLogTime yes\n"
    )
    cmd = subprocess.Popen(["/usr/sbin/clamd", "--config-file=" + str(config)])
    try:
        for i in range(120):
            if sock.is_socket():
                break
            if cmd.poll() is not None:
                raise RuntimeError("Scanner exited")
            time.sleep(0.1)
        os.environ["CLAMD_SOCKET"] = str(sock)
        check_upload(payload(b"Reviewed lab note " * 5000))
        try:
            check_upload(payload(marker))
        except Rejected:
            print(
                "PASS actual ClamD accepted a multi-part document and rejected the benign signature"
            )
        else:
            raise AssertionError("Benign scanner denial fixture accepted")
    finally:
        cmd.terminate()
        cmd.wait(timeout=30)
    try:
        check_upload(payload(b"Unavailable"))
    except OSError:
        print("PASS unavailable scanner stops import")
    else:
        raise AssertionError("Scanner unavailable but import continued")
