#!/usr/bin/env bash
# Explicit, first-install staging only. Never run this on an existing database.
set -euo pipefail
: "${1:?Supply the full, reviewed 40-character Git commit SHA}"
[[ $# == 1 && "$1" =~ ^[0-9a-f]{40}$ ]]
cd "$(git rev-parse --show-toplevel)"
[[ "$(git rev-parse HEAD)" == "$1" ]]
[[ -z "$(git status --porcelain --untracked-files=normal)" ]] || {
    echo "Use a clean reviewed checkout"; exit 1;
}
exec 9>"$(git rev-parse --git-path studelier-staging.lock)"
flock -n 9
[[ "$(uname -m)" == aarch64 ]] || { echo "Native ARM64 host required"; exit 1; }
[[ -f .env && ! -L .env && -O .env && "$(stat -c %a .env)" == 600 ]] || {
    echo "Create a private owner-only .env first"; exit 1;
}
# Fix the project name so a second invocation cannot accidentally create an unrelated database.
export COMPOSE_PROJECT_NAME=studelier
if docker volume inspect studelier_database >/dev/null 2>&1; then
    echo "Existing database volume: use the documented backup and upgrade procedure instead."
    exit 1
fi
docker compose config --format json | python3 -c '
import json, sys
from urllib.parse import urlsplit
config = json.load(sys.stdin)
app = config["services"]["app"]
env = app["environment"]
converter = config["services"]["converter"]
origin = urlsplit(env.get("ORIGIN", ""))
required = (
    env.get("APP_ENV") == "staging",
    env.get("INDEX") == "0",
    env.get("TLS_PROXY") == "1",
    origin.scheme == "https" and bool(origin.hostname) and not origin.path
    and not origin.query and not origin.fragment and not origin.username,
    len(env.get("SECRET_KEY", "")) >= 50,
    len(env.get("PGPASSWORD", "")) >= 20,
    all(not env.get(key) for key in ("PADDLE_SANDBOX_KEY", "PADDLE_CLIENT_TOKEN", "PADDLE_WEBHOOK_SECRET")),
    bool(app.get("ports")) and all(port.get("host_ip") == "127.0.0.1"
        and port.get("target") == 8000 and str(port.get("published")) == "8000" for port in app["ports"]),
    not config["services"]["db"].get("ports"),
    converter.get("network_mode") == "none",
    converter.get("read_only") is True,
)
if not all(required):
    sys.exit("Staging config rejected. Check private origin, secrets, disabled payments/indexing, and container isolation.")
print("Private staging configuration accepted")
'
docker compose build
docker compose up -d --no-build --wait --wait-timeout 180
for service in app converter db mail_worker; do
    image="$(docker inspect --format '{{.Image}}' "$(docker compose ps -q "$service")")"
    test "$(docker image inspect --format '{{.Architecture}}' "$image")" = arm64
done
docker compose exec -T app python manage.py migrate --check
docker compose exec -T app python manage.py check_services
docker compose exec -T app python - <<'PYTHON'
import http.client, json, os
from urllib.parse import urlsplit
client = http.client.HTTPConnection("127.0.0.1", 8000, timeout=5)
client.request("GET", "/ready/", headers={
    "Host": urlsplit(os.environ["ORIGIN"]).netloc, "X-Forwarded-Proto": "https"
})
response = client.getresponse()
assert response.status == 200 and json.load(response) == {"ready": True}
assert "no-store" in response.getheader("Cache-Control", "")
assert "noindex" in response.getheader("X-Robots-Tag", "")
client.close()
print("ARM64 staging worker readiness passed")
PYTHON
docker compose exec -T -e CONVERT_SOCKET=/srv/convert/study.sock converter python -c 'from academy.convert_service import dispatch; import json; assert b"Hello" in dispatch("import", json.dumps(dict(ext="txt",data="SGVsbG8=")).encode())'
echo "Private staging started. No public launch, DNS, live mail or payments authorized."
