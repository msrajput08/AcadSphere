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
for table in auth_user academy_member academy_course academy_course_students academy_task academy_submission academy_file academy_revision academy_comment academy_institution academy_seat academy_resource academy_operation academy_editbatch; do
    SQL="SELECT row_to_json(t) FROM $table AS t ORDER BY id"
    baseline="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d study -c "$SQL" | sha256sum)"
    restored="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d restored -c "$SQL" | sha256sum)"
    test "$baseline" = "$restored"
    echo "$table matches after restore"
done
count="$(docker exec "$CI_POSTGRES" psql -XqAt -v ON_ERROR_STOP=1 -U study -d restored -c "SELECT count(*) FROM academy_submission WHERE attempt=2 AND status='graded'")"
test "$count" -gt 0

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
