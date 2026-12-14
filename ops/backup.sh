#!/usr/bin/env bash
# Encrypt on the host. The database container never receives a recovery identity.
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Choose an existing private directory outside the repository}"
: "${AGE_RECIPIENT:?Set the operator public age recipient}"
[[ "$AGE_RECIPIENT" =~ ^age1[a-z0-9]+$ ]]
[[ -d "$BACKUP_DIR" && -O "$BACKUP_DIR" && ! -L "$BACKUP_DIR" ]]
[[ "$(stat -c %a "$BACKUP_DIR")" == 700 ]]
dir="$(realpath "$BACKUP_DIR")"
[[ "$dir/" != "$(git rev-parse --show-toplevel)/"* ]]
exec 9>"$dir/.lock"
flock -n 9
tmp="$(mktemp -d "$dir/.stage.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
name="study-$(date -u +%Y%m%dT%H%M%SZ)"
if [[ -n "${DB_CONTAINER:-}" ]]; then
  source_command=(docker exec "$DB_CONTAINER")
else
  source_command=(docker compose exec -T db)
fi
"${source_command[@]}" pg_dump -U study --format=custom --no-owner --dbname=study |
  age -r "$AGE_RECIPIENT" >"$tmp/database.age"
test -s "$tmp/database.age"
(cd "$tmp" && sha256sum database.age > SHA256SUMS)
mv -T "$tmp" "$dir/$name"
printf '%s\n' "$dir/$name"
