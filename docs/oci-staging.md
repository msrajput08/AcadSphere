# OCI private staging (zero-new-expenditure target)

The owner has an OCI Free Tier tenancy in the Mumbai region, a VCN and a backup
bucket. A compute instance is not assumed to exist. Do not upgrade the tenancy,
use trial-only shapes, reserve paid capacity, or configure payments. Always Free
capacity can be unavailable or reclaimed; there is no production SLA. Recheck
the actual account entitlement in the console before provisioning anything.

## Native CI

The public repository's standard `ubuntu-24.04-arm` GitHub runner checks the
actual Docker Compose topology, native image architecture, PostgreSQL migrations,
document and collaboration tests, offline OCR in all six packaged languages,
the converter's private socket and read-only/no-network isolation, and an
encrypted restore. It is separate from the unchanged x86 browser and recovery
suite. The ARM job is gated on public visibility to avoid paid private-runner
usage. Consult the Actions run for the particular SHA; a CI pass is not a test
of actual OCI capacity, network ingress, email, DNS, or storage access.

## First private install (only after OCI capacity becomes available)

1. Provision an Always Free Ampere A1 instance with Ubuntu 24.04 in the tenancy's
   home region. Verify the shape, remaining storage and billing constraints.
   Retain the private SSH identity locally. Restrict TCP 22 to the approved
   operator address range in OCI and the host firewall; do not open PostgreSQL,
   the converter, or app port 8000. Do not expose the site publicly yet.
2. Patch the host and install the supported ARM64 Docker Engine and Compose
   plugin, Git, Python 3.11+, age and GNU tooling from trusted repositories.
   Confirm `uname -m` returns `aarch64`. Docker access is privileged; restrict
   it to the designated operator.
3. Clone the repository and check out the exact reviewed passing commit.
   Copy `.env.example` to a new `.env` with mode 0600. Set `APP_ENV=staging`,
   `INDEX=0`, `TLS_PROXY=1`, an approved bare HTTPS origin, a randomly generated
   SECRET_KEY of at least 50 characters and database password of at least 20.
   Keep billing settings empty; do not commit secrets. Only include approved
   synthetic inboxes in EVALUATION_USERS. Review trusted proxy rules before
   any HTTP access. Use local/controlled SMTP tests before enabling mail.
4. Run `bash ops/oci_stage.sh FULL_REVIEWED_COMMIT_SHA` after inspecting the
   configuration. The script checks the native host, exact Git revision, private
   file permissions, staged settings, loopback binding, network-isolated
   converter and absence of an existing project database; it starts the
   disposable-first-install topology using Compose. If a database already exists,
   stop: use the backup and upgrade procedure in [operations](operations.md).
   It verifies the native mail worker, its database heartbeat, migrations and
   a real import through the application socket. It never destroys existing
   volumes or configures external ingress. For subsequent commands in this
   checkout use `export COMPOSE_PROJECT_NAME=studelier` in the operator shell.
5. Validate health, an authorized synthetic workflow, encrypted recovery, TLS
   and staff access before allowing any external participant. Do not infer
   real production capacity from GitHub's ARM runner. Keep INDEX=0 and live
   payments disabled. No custom domain or public launch is required for this phase.

## Encrypted backup replication (opt-in)

Local archiving and checksum verification already exist in
[ops/backup.sh](../ops/backup.sh) and [ops/archive_check.py](../ops/archive_check.py).
Generate the age decryption identity offline; the host receives only the public
recipient. Restrict the operator backup directory to mode 0700.

For OCI replication, install a pinned, supported OCI CLI in an isolated host
environment and verify its provenance. The new
[ops/oci_backup.py](../ops/oci_backup.py) uses only instance-principal
authentication. Configure a dynamic group for this exact instance (not all
instances in the compartment) and policy scoped to the dedicated, private
`studelier-backups` bucket: read bucket metadata, inspect and read objects,
and create objects only. Do not grant overwrite, deletion, public access,
or pre-authenticated request permissions. Verify policy behavior with dedicated
synthetic data; do not broaden permissions to work around an error.

Confirm bucket tier Standard, visibility private and versioning disabled.
Only the authorized backup process may write there. The script checks the
entire bucket inventory, a conservative 8,000,000,000-byte projected limit,
a 1 GB individual archive cap, local age-format/checksum verification and
remote byte-for-byte verification after upload. It never overwrites or deletes
remote objects, and it can resume a partially uploaded pair. It checks
the bucket, not other account storage, in-flight multipart uploads, or other
writers; this is not a hard account-wide billing cap. Monitor total usage and
requests, maintain space under the free allowance, and stop on quota failures.

With approved test backups and the correct namespace, first run:

```sh
export BACKUP_DIR=/approved/private/backup-location
python3 ops/oci_backup.py --region ap-mumbai-1 --namespace YOUR_NAMESPACE --bucket studelier-backups
```

The default is a read-only preview. After owner authorization and verifying the
preview, append `--apply` to upload and re-download for hash verification.
A dry run does not verify contents of existing remote objects; apply verifies
them before adding new objects. No identity or cloud credentials are stored
by this script. Do not schedule or send private data before the live rehearsal.
Once approved, run after a successful daily local backup, under the dedicated
operator and with failure alerting. Review/prune encrypted backups separately
under the approved retention policy. Do not automate deletion without approval.

The bucket remains in the same OCI tenancy; it is a second encrypted copy,
not an independent disaster-recovery destination. Keep another approved recovery
location and the offline key. Rehearse downloading, decrypting and restoring into
a clean test database before accepting durable real user data.

## Outstanding owner actions

OCI capacity, least-privilege policy, authorized mail test from the deployed host,
backup upload and independent restore, HTTPS hostname and certificate setup,
and public launch authorization remain external. A local Brevo SMTP acceptance
test does not establish cloud network reachability or production sender-domain
authentication. No live payments, account upgrades or expenditure are part of
this guide.
