#!/usr/bin/env bash
# Only the disposable PostgreSQL service created in the Actions workflow.
set -euo pipefail
: "${CI_POSTGRES:?Missing CI database container}"
test "${GITHUB_ACTIONS:-}" = true
test "$PGHOST" = 127.0.0.1
test "$PGPASSWORD" = ephemeral-ci-only
docker exec "$CI_POSTGRES" createdb -U study restored
docker exec "$CI_POSTGRES" pg_dump --format=custom --no-owner -U study study |
    docker exec -i "$CI_POSTGRES" pg_restore -U study --no-owner --exit-on-error --single-transaction -d restored

# Compare all persisted rows in user-owned content tables including bodies and link permissions.
for table in auth_user academy_member academy_course academy_course_students academy_task academy_submission academy_file academy_revision academy_comment academy_institution academy_seat academy_resource academy_operation academy_editbatch academy_accountmail; do
    SQL="SELECT row_to_json(t) FROM $table AS t ORDER BY id"
    baseline="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d study -c "$SQL" | sha256sum)"
    restored="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d restored -c "$SQL" | sha256sum)"
    test "$baseline" = "$restored"
    echo "$table matches after restore"
done
count="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d restored -c "SELECT count(*) FROM academy_submission WHERE attempt=2 AND status='graded'")"
test "$count" -gt 0
# Second restore with a fresh one-use identity. A damaged archive must not decrypt.
private="$(mktemp -d)"
trap 'rm -rf -- "$private"' EXIT
export BACKUP_DIR="$private/out" DB_CONTAINER="$CI_POSTGRES"
mkdir -m 0700 "$BACKUP_DIR"
age-keygen -o "$private/key" 2>/dev/null
export AGE_RECIPIENT
AGE_RECIPIENT="$(age-keygen -y "$private/key")"
if AGE_RECIPIENT=invalid bash ops/backup.sh; then exit 1; fi
archive="$(bash ops/backup.sh)"
python ops/archive_check.py --all
test "$(python ops/archive_check.py --timestamp)" = "${archive##*study-}"
(cd "$archive" && sha256sum -c SHA256SUMS)
test "$(stat -c %a "$archive/database.age")" = 600
head -c 150 "$archive/database.age" >"$private/damaged.age"
if age -d -i "$private/key" "$private/damaged.age" >/dev/null 2>&1; then exit 1; fi
docker exec "$CI_POSTGRES" createdb -U study recovered
age -d -i "$private/key" "$archive/database.age" |
  docker exec -i "$CI_POSTGRES" pg_restore -U study --no-owner --exit-on-error --single-transaction -d recovered
for table in $(docker exec "$CI_POSTGRES" psql -XqAt -U study -d study -c "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'academy_%'"); do
    sql="SELECT item FROM (SELECT row_to_json(t)::text AS item FROM $table AS t) s ORDER BY item COLLATE \"C\""
    expected="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d study -c "$sql" | sha256sum)"
    actual="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d recovered -c "$sql" | sha256sum)"
    test "$expected" = "$actual"
done
echo "Encrypted recovery verified against application tables"
age-keygen -o "$private/wrong" 2>/dev/null
if bash ops/rehearse_restore.sh "$archive" "$private/wrong"; then exit 1; fi
bash ops/rehearse_restore.sh "$archive" "$private/key"
rm -rf -- "$private"
trap - EXIT

# Launch the built image on loopback only. Forwarded HTTPS models the trusted proxy.
export SECRET_KEY
SECRET_KEY="$(openssl rand -hex 48)"
instance="$(docker run --detach --network host --env APP_ENV=staging --env ORIGIN=https://example.test --env SECRET_KEY --env TLS_PROXY=1 --env INDEX=0 --env PGHOST --env PGPASSWORD --env PGDATABASE=restored studyquire:ci gunicorn --no-control-socket siteconfig.wsgi:application -b 127.0.0.1:8989 -w 2 --threads 2)"
trap 'docker logs "$instance" 2>&1 | tail -12; docker stop "$instance" >/dev/null' EXIT
headers=(-H 'Host: example.test' -H 'X-Forwarded-Proto: https')
server=http://127.0.0.1:8989
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 "${headers[@]}" "$server/health/" | grep -q '"database": "connected"'
for path in / /sitemap.xml /robots.txt /simulations/hr-diagram/ /classroom/simulations.html /static/dist/app.js /static/dist/app.css; do
    status="$(curl -sS "${headers[@]}" --output /dev/null -w '%{http_code}' "$server$path")"
    test "$status" = 200
    echo "Staging image returned $status for $path"
done
curl -fsS "${headers[@]}" "$server/" -o /dev/null -D - | grep -i '^X-Robots-Tag: noindex'
curl -fsS "${headers[@]}" -H 'Accept-Encoding: gzip' "$server/static/dist/app.css" -o /dev/null -D - | grep -i '^Content-Encoding: gzip'
chunk="$(curl -fsS "${headers[@]}" "$server/" | grep -Eo '/static/dist/chunk-[A-Z0-9]{8}\.js' | sort -u | sed -n '1p')"
test -n "$chunk"
curl -fsS "${headers[@]}" "$server$chunk" -o /dev/null -D - | grep -i '^Cache-Control: .*immutable'
curl -fsS "${headers[@]}" "$server/static/dist/app.js" -o /dev/null -D - | grep -i '^Cache-Control: .*max-age=0'
echo "Passed PostgreSQL recovery and staging image checks"
converter="$(docker run -d --read-only --network none --tmpfs /srv/convert:rw,mode=1777 --cap-drop ALL --security-opt no-new-privileges:true studyquire:ci python academy/convert_service.py)"
trap 'docker logs "$converter"; docker stop "$converter" "$instance" >/dev/null' EXIT
for attempt in {1..10}; do
    docker exec "$converter" test -S /srv/convert/study.sock && break
    sleep 1
done
docker exec -e CONVERT_SOCKET=/srv/convert/study.sock "$converter" python -c 'from academy.convert_service import dispatch; import json; assert b"Hello" in dispatch("import",json.dumps(dict(ext="txt",data="SGVsbG8=")).encode())'
echo "Isolated converter round trip passed"

# The short-lived worker must find every language in the offline image.
docker run --rm --network none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --cap-drop ALL --security-opt no-new-privileges --entrypoint python studyquire:ci -c "import runpy;runpy.run_path('tests/scan_languages.py')"
