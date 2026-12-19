#!/usr/bin/env bash
# Only a validated timestamp crosses the container boundary. Never mount backup keys.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if ! stamp="$(python3 ops/archive_check.py --timestamp)"; then
    docker compose exec -T app python manage.py record_archive failed
    exit 1
fi
[[ "$stamp" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]
docker compose exec -T app python manage.py record_archive "$stamp"
