#!/usr/bin/env bash
# Offline rehearsal only. Never connect to the source database or run application jobs.
set -euo pipefail
umask 077
[[ $# -eq 2 ]] || { echo "Usage: bash ops/rehearse_restore.sh ARCHIVE_DIR OFFLINE_IDENTITY" >&2; exit 2; }
archive=$1
identity=$2
[[ -f "$identity" && ! -L "$identity" && -O "$identity" ]] || exit 2
[[ "$(stat -c %a "$identity")" =~ ^(400|600)$ ]] || exit 2
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$script_dir" "$archive" <<'PY'
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from archive_check import inspect, PATTERN
folder = Path(sys.argv[2])
try:
    if not PATTERN.fullmatch(folder.name):
        raise ValueError
    inspect(folder)
except (OSError, ValueError):
    sys.exit("Archive integrity or access check failed.")
PY
# Fail before starting a database if decryption or authentication fails.
age -d -i "$identity" "$archive/database.age" >/dev/null 2>&1 || {
    echo "Recovery identity or archive authentication failed." >&2; exit 1;
}
started=$SECONDS
export POSTGRES_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
cid=$(docker run --detach --rm --pull=never --network none --log-driver none \
    --memory 1536m --memory-swap 1536m --pids-limit 128 --security-opt no-new-privileges:true \
    --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=1024m \
    -e POSTGRES_USER=study -e POSTGRES_DB=rehearsal -e POSTGRES_PASSWORD \
    postgres:17-alpine -c listen_addresses='')
unset POSTGRES_PASSWORD
[[ "$cid" =~ ^[0-9a-f]{64}$ ]]
trap 'docker rm -fv "$cid" >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT TERM HUP
# Wait for the final postmaster, not the transient initialization server.
ready=0
for _ in {1..60}; do
    if docker exec "$cid" sh -ec 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U study -d rehearsal'; then
        ready=1; break
    fi
    sleep 1
done
[[ "$ready" == 1 ]] || { echo "Isolated database did not start." >&2; exit 1; }
if ! age -d -i "$identity" "$archive/database.age" 2>/dev/null |
     docker exec -i "$cid" pg_restore -U study --no-owner --no-privileges --exit-on-error --single-transaction -d rehearsal >/dev/null 2>&1; then
    echo "Restore failed. Check the PostgreSQL version, archive and temporary storage capacity." >&2
    exit 1
fi
# Require this release's schema and read all critical tables. Emit no personal records.
if ! docker exec -i "$cid" psql -XqAt -U study -d rehearsal -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<'SQL'
BEGIN READ ONLY;
SELECT count(*) FROM auth_user;
SELECT count(*) FROM academy_file;
SELECT count(*) FROM academy_revision;
SELECT count(*) FROM academy_task;
SELECT count(*) FROM academy_submission;
SELECT count(*) FROM academy_accountmail;
SELECT 1 / count(*) FROM django_migrations WHERE app='academy' AND name='0015_account_mail';
COMMIT;
SQL
then
    echo "Expected schema and migration checks did not pass." >&2
    exit 1
fi
docker rm -fv "$cid" >/dev/null
trap - EXIT INT TERM HUP
echo "Isolated migration and coursework restore passed in $((SECONDS - started)) seconds. Temporary database removed."
