# Architecture, API and operations

## Runtime

One Django 5.2 application serves metadata, public documentation and session-aware pages. The esbuild client uses native browser modules with lazy chunks for labs, math expressions, the editor and citations. This keeps the graph parser and rich editor off the initial home route. Existing deterministic functions in public/core.mjs remain the basis for ideal projectile motion, Ohm's law, rubric arithmetic and explicit draft checks. Local browser sessions use the Django development server. Staging uses Gunicorn and WhiteNoise behind TLS termination.

Django provides mature account, database, session, migration, form protection and administration primitives. PostgreSQL provides transactions and row locks. SQLite supports local testing with IMMEDIATE transactions and a ten-second lock timeout. It serializes writers. PostgreSQL remains required outside local mode. The split avoids running separate API and server-rendering deployments. Tiptap/ProseMirror provides rich editing, KaTeX renders math, lowlight handles code and Citation.js with citeproc-js formats metadata. SVG exports, equations and numerical models are implemented locally. SymPy supplies exact matrix null spaces. Periodictable provides atomic masses. Math.js parses a restricted expression tree. The worker uses python-docx, python-pptx, pypdf, openpyxl, nh3, Pillow and defusedxml. No mandatory AI provider.

PostgreSQL holds queued account mail. Object storage and a WebSocket service remain unprovisioned. JSON bodies contain small inline PNG/JPEG figures. This keeps an evaluation installation simple but increases database and version size. Concurrent saving uses revision comparison and row locking. A non-focused, unmodified open file polls for changes every 15 seconds. When a document or template has an edit link, signed-in collaborators use ProseMirror steps through /api/sync. Visible clients poll every 750 ms, see cursor positions and rebase pending edits over ordered batches. A file lock serializes accepted revisions. The last 60 batches are retained until cleanup, with an eight-second presence window and up to 32 recent editors. If history expires, the server can return a single current snapshot under the same permission check. A clean tab resets stale undo history when replacing its text. Pending text can resume if the remote document still matches the confirmed ancestor. Conflicting changes, an unresolved write or active text composition during checkpoint recovery stop synchronization. Save a copy before reloading. Shared presentations poll once per second. Independent changes to slides, ordering and speaker notes merge by stable slide ID. A stale deck receives the current snapshot for three-way comparison. Independent plain paragraphs and separate notes lines on the same slide can merge. Repeated lines, formatting changes on competing versions and overlapping edits pause for private recovery. The working deck is separate from the last confirmed snapshot. Up to 120 slides per deck and the existing encoded file limit apply. Sharing includes speaker notes. The audience display excludes them. A fresh document starts as a browser draft. Save it once to get a workspace file.

## Schema

| Tables | Responsibility |
|---|---|
| Django user, session, permissions, admin log | Account, session and staff controls |
| AccountMail, Maintenance | Short-lived account delivery intents and the last scheduled service results |
| Member, Device | Role preference, billing projection and session history |
| File, Revision, Comment | Owner, content, folder path, tags, trash, share token, 20 prior snapshots and threaded comments |
| Course and membership, Task, Submission | Roster, instructions, deadlines, versioned attempts, resource snapshots, criteria, marks and feedback |
| EditBatch, Cursor | Ordered per-file changes and temporary peer offsets |
| Institution, Seat, TeamClass, Resource, Invitation | Ownership, roles, linked class totals, resource grants and one-use invitations |
| Operation, Rate, Publication | Security records, shared quota buckets and public catalog overrides |
| Order | Sandbox transactions and adjustment state |
| Event, Ticket, Visit | Unique provider event ID, support request and opt-in page counts |

The first migration is in academy/migrations. File quotas count serialized active and trashed current bodies using an approximate character-length measure. They exclude history, snapshots and comments. Limit database growth separately.

Operators with view_operation can see the last scheduled checks on the [service panel](screenshots/staff-health-mobile.webp). The two Maintenance records contain only job name, last finish time and failure flag. A monitor --send run is overdue after 15 minutes and retention --apply after 26 hours. Dry runs leave both unchanged. Absence of a record means no run is known. A successful command does not confirm inbox delivery. Keep independent checks outside this database.

A support resolution sets resolved_at on the server. Reopening clears it and repeated saves leave it unchanged. RESOLVED_TICKET_DAYS counts from the latest closure. Legacy closed requests with no timestamp keep their previous creation-based schedule.

## HTTP interface

All JSON mutations and body reads use same-origin POST and the Django CSRF cookie with the X-CSRFToken header unless noted. The client sends an action field. Success is a JSON object, except exported bytes. Expected failures return a 4xx or 503 with an error message. CSRF failures may be HTML. UUIDs identify files and class resources.

| Route | Operations | Access |
|---|---|---|
| /api/auth | register, verify, login, logout, forgot, reset, profile, sessions, revoke, revoke_others, password, export, delete | Public for credential flows, session for preferences and data |
| /api/files | list, create, get, head, save, comment, history, version, copy_version, restore_version, share, organize, purge, format_save, format_remove | Owner or limited link capability |
| /api/sync | revision, client UUID, offset and optional body plus steps | Active account, edit grant and untrashed document or template |
| /api/teams | list, create, accept, detail, copy, publish, withdraw, attach, detach, invite, revoke, role, remove, settings | Seat and resource-specific authority |
| /api/classes | list, deadlines, progress, create, join, rotate, remove, task, publish, resource, submit, read, grade, review_set, return_set | Session plus membership, owner or submitter |
| /api/convert | import with ext and base64 data, export with format, title, html, layout and optional slides | Public, bounded worker |
| /api/chem | formula and mode mass or balance | Public |
| /api/doi | DOI field named doi | Public, fixed metadata host |
| /api/contact and /api/visit | Submitted email, topic, details or an allowed public path | Public |
| /api/billing | history, preview, checkout, storage, portal, invoice, refund, cancel, pause, resume, retain, reconcile | Session, configured sandbox for provider actions |
| /api/webhook | Paddle POST signed raw body, CSRF exemption only here | Verified webhook secret |
| /health/ | GET or HEAD checks the app and database | Keep as the container startup check |
| /ready/ | GET or HEAD checks recorded job freshness | Public 200 or 503 with a single boolean, no diagnostic details |

Example document creation body

```json
{"action":"create","title":"Dynamics","kind":"document","body":{"html":"<h2>Results</h2><p>Simulated range 40.775 m</p>"}}
```

Supply the returned id and revision on save. List and create use the current account. Invitation links contain an opaque token, not a roster. Send a join with invite. A submission contains the selected document UUID in file and assignment UUID in task. The server copies the saved document at submission. Grading requires the submission id, feedback and an array of numeric scores in rubric order.

## Deployment and rollback

1. Build and test the exact reviewed Git commit. Dockerfile builds the browser assets in a separate stage, collects static files and runs as an unprivileged user. The Compose file binds only loopback. Copy .env.example to .env, use a generated database password and set a persistent random SECRET_KEY. Keep secrets outside the repo. Use a local evaluation environment for file email. Do not expose DEBUG to the internet.
2. Staging and production require APP_ENV=staging or APP_ENV=production, a real HTTPS ORIGIN without trailing slash, random SECRET_KEY of at least 50 characters, PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD and validated SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM. Require database TLS at the provider. Set TLS_PROXY=1 only behind a trusted reverse proxy that overwrites the forwarded protocol and rejects forged host headers. Permit up to 7 MiB JSON bodies, set edge concurrency and request limits. INDEX=0 for all trials. Previews require additional access controls.
3. For a controlled local stack run `docker compose up --build`. For managed environments provide CONVERT_SOCKET and a separate isolated converter, build the image, take a database snapshot, run migrations once with release credentials and run the image command with a restricted application role. Configure probes on /health/. Test email verification, content access, file recovery, class submission and private URL headers before routing a staging hostname. No provider or DNS has been connected. CI builds the image without publishing or deploying it.
4. See [deployment instructions](deployment.md) for exact configuration. The sandbox needs a distinct merchant account or sandbox, approved default payment link with a working Paddle checkout page, sandbox API key, webhook signing secret and monthly/annual price IDs matching .env.example. Subscribe the destination to subscription and transaction lifecycle events. Use separate products for this project. Do not reuse another product's credentials. Verify hosted checkout, portal, changing plan, cancellation, past-due access, event replay and actual provider reconciliation before relying on it. The current UI is for sandbox evaluation. Plans can be supplied as PLANS JSON using the configuration shape in academy/billing.py.
5. Monitor response failures, worker timeouts, database I/O and size, session abuse, SMTP failures, webhook lag and storage growth. Send sanitized logs and alerts to an approved destination. No external alert channel is configured. Avoid logging input bodies, full query strings and token-bearing links.
6. Back up PostgreSQL to encrypted, access-controlled storage. Use provider snapshots plus a daily `pg_dump -Fc -f backup.dump` under restricted credentials. Test restore to a clean isolated database with `pg_restore --exit-on-error --no-owner -d restore_test backup.dump`. Check migrations, user/file totals, a fixture document and a known private link. Do not copy production records to development. Define recovery objectives, retention and deletion propagation before launch.
7. Roll back the image to a known digest if schema compatibility is established. For incompatible migrations stop new writes, restore a verified snapshot into a separate database, validate and switch traffic with owner approval. Reconcile payment events and writes since the backup before reopening. Neither a production cutover nor a disaster recovery drill has occurred.

## Monthly planning model, USD

These are scenario allowances, not a quote, measured capacity or revenue projection. Compare [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets) and [Hetzner pricing](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) for current regions and taxes. A VM plus PostgreSQL supports this Python workload. Pure static hosting cannot run the worker. A managed database reduces operational work at additional cost.

Assume each monthly active user generates 20 MB logical retained content, 100 MB egress and 10 conversions averaging one CPU second per month. Allow 3× logical data for retained versions and backups as a starting estimate. Heavy embedded figures and 20 revisions can exceed it substantially. Assume 2% concurrent use at peak, 20% of these users viewing editable shared files at once with visible-tab synchronization every 750 ms. At 100,000 active users the scenario gives 400 open live editors and about 533 sync requests per second before additional edits. This has not been load validated. No paid AI. Totals add application and worker compute, database including storage, and operations including backups, email, monitoring and bandwidth.

| Monthly active | Logical data | Egress | CPU hours for conversions | App and workers | Database | Operations | Total per month |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 2 GB | 10 GB | 0.28 | $10–25 | $0–25 | $5–15 | $15–65 |
| 1,000 | 20 GB | 100 GB | 2.8 | $25–75 | $25–80 | $10–45 | $60–200 |
| 10,000 | 200 GB | 1 TB | 27.8 | $100–400 | $120–500 | $80–300 | $300–1,200 |
| 100,000 | 2 TB | 10 TB | 278 | $700–3,000 | $900–4,500 | $400–2,500 | $2,000–10,000 |

The low end at 100 users co-hosts PostgreSQL. The two largest scenarios require external blob storage, managed backups, queueing and load verification before relying on the estimates. Payment fees, taxes, staff, compliance, domains, support and incident response excluded. No infrastructure was purchased.

## Automated recovery check

The final workflow step uses the isolated PostgreSQL 17 service created for that job. It streams a custom-format pg_dump into pg_restore in a separate database. It compares SHA-256 digests of ordered JSON rows across fourteen identity, collaboration and coursework tables, verifies that a second attempt with a grade survives, and starts the built image using the restored database. It checks application health, six routes and a noindex response header on a loopback listener. See [test script](../tests/recovery.sh) and the Actions run associated with the commit for actual status.

The service and backup are disposable and contain synthetic data. This does not exercise cloud snapshots, retention, independent storage, key recovery, real ingress or recovery objectives. Keep the managed restore drill separate. Do not run the test script against personal databases.


## Encrypted recovery and alerting

Use Docker Compose on a controlled Linux host with Git, flock, GNU core utilities and the [age CLI](https://github.com/FiloSottile/age). A separate custodian generates an age identity on a trusted offline machine and supplies only the public recipient to the host. Keep the private identity in separately protected recovery storage. Neither the repository nor the host backup process needs that identity.

1. Configure BACKUP_DIR as a private operator-owned directory outside the checkout with mode 0700. Prefer a dedicated protected external mount with quotas and a tested disconnect alarm. Set AGE_RECIPIENT to the public recipient. Run **bash ops/backup.sh** from the checkout. The job streams a PostgreSQL custom archive through authenticated encryption, serializes concurrent runs and publishes the completed directory atomically. A failed pipeline removes temporary files. Restrict backup operators because Docker access is privileged.
2. Before enabling the [cron schedule](../ops/maintenance.cron), adjust its working directory, confirm mail destination and run **python manage.py retention** in the application container without the apply flag. The approved schedule also deletes expired sessions, ephemeral history, unlinked devices older than one day and resolved tickets according to policy. Backup pruning and replication are intentionally separate. Enforce the approved retention limit at the backup destination. Avoid enabling an indefinite unattended backup on a finite mount.
3. For a recovery drill, isolate a new empty PostgreSQL database, disable outbound jobs, verify the checksum, verify the authenticated backup with the offline identity, and restore into the disposable target. Replace the example paths. Never point a drill at production.

```bash
set -euo pipefail
cd /recovery/selected-snapshot
sha256sum -c SHA256SUMS
age -d -i /offline/identity database.age | pg_restore --no-owner --exit-on-error --single-transaction --dbname=study_rehearsal
```

4. Reconcile deletion requests since the snapshot and clear restored AccountMail and Maintenance rows, sessions, stale share tokens and temporary invitations before any cutover. Verify row checksums and coursework, test access controls and document export, reconcile billing, measure recovery time and seek release approval. The [CI rehearsal](../tests/recovery.sh) compares all application tables against a synthetic database and rejects an invalid recipient and damaged ciphertext. CI keys are ephemeral. Production encryption custody, geographic separation, restore times and retention require an actual destination.
5. The [monitor](../academy/management/commands/monitor.py) inspects a rolling 15-minute warning window. Three 5xx failures, five throttling warnings or twelve denials trigger the configured aggregate message with **--send**. No identifiers, document contents or request URLs are included. A conditional database lease reserves a send for 90 seconds. The 15-minute cooldown starts after successful delivery and spans clock boundaries. A crashed sender can retry after lease expiry. A failed send releases its lease and records a sanitized warning. Delivery can be duplicated if a worker crashes after SMTP acceptance. Without the flag the command only prints counts. Use an external, independently operated health check for database, process, disk or SMTP outages. Verify the host never logs query strings or credentials.
6. The [private notification tests](../academy/test_operations.py) use the in-memory email backend. No external security message was sent. For peak class workloads run **python manage.py test academy.test_workload** in the disposable test environment and compare query count and elapsed times to the release log.

## Private deployment changes · 16 December

Apply migrations 0008 and 0009 before serving a new build. Snapshot PostgreSQL first. PlanPolicy contains optional overrides per plan. A blank override uses the shipped default. Ticket stores a nullable report target ID, with no copy of the shared file. Removing the target preserves the case. Staff require OTP and explicit model permissions. Reserve academy.restrict_member plus view_member for designated moderators. Grant view_file only for metadata and revoke actions only to the designated sharing moderator. Grant policy changes separately. The dashboard deliberately measures JSON characters, not physical database bytes. A price label change does not create or change Paddle prices.

Outside local mode EVALUATION_USERS is an exact, comma-separated list of synthetic inboxes. Leave empty to exclude ordinary accounts. Removal takes effect on the next request after reloading configuration. Use UNVERIFIED_DAYS for expired pending registrations. Run the retention command without --apply first. Check its counts including the limited expired signup batch. Keep PADDLE_WEBHOOK_PREVIOUS_SECRET and PADDLE_WEBHOOK_PREVIOUS_UNTIL empty except for a [bounded key rotation](owner-launch.md).

The [host check](../ops/archive_check.py) runs separately after the backup using Python 3.11 or later and the same BACKUP_DIR. Require a zero exit code. Forward cron failures to the approved operator and test that path. The latest completed UTC archive must be no older than 26 hours and must have private modes, the age header and a matching checksum. Use --all to verify checksums on older archives too. The check neither prunes data nor decrypts it. A checksum cannot authenticate an attacker-controlled directory or demonstrate recoverability. Isolate the recovery key, replicate encrypted archives off-host and exercise an actual independent restore before launch.

### Departments and export policy

Apply 0010_departments and 0011_research_export_policy after 0009. Existing seats and linked classes remain unassigned until organized. Department assignment changes categorization only. Batch operations carry one to 100 distinct seat or team-class IDs. An invalid selection rolls back entirely. Administrators can move educator and student seats, while the owner can move privileged seats too. Only the owner may delete an empty department. Analysts receive linked class aggregates without seat identities. The operations log records the actor, organization and action. No automatic directory sync or departmental privilege delegation is implied.

The research_export switch in PlanPolicy overrides each plan's default, which is enabled for student, teacher and institution accounts and disabled for free accounts. An active institution seat may supply the effective plan. The server verifies this immediately before daily reservation. Revoked or expired accounts can continue using individual exports within normal limits. The bounded ZIP uses fixed filenames and excludes application history and sharing metadata. It contains the submitted report and cited material, so it must be handled as private academic work. Never upload that ZIP as an Office input.

### Project folders and resource permissions

Apply 0012_workspace_folders with the other migrations before serving this build. It creates account-scoped paths and materializes parents for valid existing labels. It normalizes separator spacing. Unusual labels remain on individual files. Take a snapshot before migrating, since reversing the schema does not restore original spacing. Project settings are included in the private account export and cascade on account deletion. File moves update the subtree atomically, preserving revision history. Team publication requires an explicit list of owned, current files and the educator, administrator or owner role. Moving a published file keeps its publication. Withdrawal or Trash revokes team access. Restore returns the file privately. A team member's existing copy is independent.

Calendar times are stored in UTC and shown in the browser's time zone. Export is manual and never subscribes to a third-party service. Class alarms have a 24-hour lead time. Personal project alarms have a configurable lead time. Completed projects no longer emit alarms in new exports. Reimport changes manually in the destination calendar. The in-app notification list refreshes when opening the workspace. The browser stores the account-specific read markers, with no message text.

## Reviewed course material

Use the OTP staff console and open Catalog revisions. An author with add_catalogrevision and view_catalogrevision can submit a new outline, or a simulation question with an answer. Optional guidance and a page description accompany the material. The author can inspect their own entries. A reviewer with view_catalogrevision and review_catalogrevision opens the pending record, checks the course material and selects one entry to approve or decline. A reviewer cannot approve their own submission. The review queue is separate from Publication controls for hiding a route. Grant those controls only to staff responsible for visibility.

Approval archives the previous revision and rejects proposals based on an older revision. To restore the registry version submit Reset on the same path with the text fields empty, then have another reviewer approve it. Previously saved student files do not change. Treat lesson text as public material. Keep personal data out. A simulation exercise changes the online practice text only. Numerical models, worked calculations and the standalone offline notebook remain build artifacts. Installation requires migrations through 0014.

## Account delivery and service checks · 20 December 2026

Back up the database and apply migration 0015 before deploying the web and worker images from the same revision. Stop the old workers when changing the site origin, secret or approved inboxes. Keep the allowlist empty on a fresh staging installation. A local development server uses the file backend directly. Staging and production use the PostgreSQL queue and the Compose mail_worker service. Without Compose, supervise `python manage.py deliver_account_mail --send --watch` separately, with the same deployment settings as the web process. Inspect counts without sending using `python manage.py deliver_account_mail`.

Signup and recovery store a user reference, purpose, state fingerprint, times, attempts and a temporary worker claim. Links are generated at delivery. Requests for the same account state coalesce while pending and during a 60-second cooldown. Requests expire after 30 minutes. Workers reclaim abandoned jobs after two minutes. Up to five attempts use delays of 30, 120, 300 and 600 seconds. A relay can accept mail just before a worker loses its acknowledgement. A second delivery is then possible. A relay acknowledgement does not prove arrival in an inbox. Users can request a new link after the failed job expires or is removed.

Keep the worker and all outgoing connections disabled in restores and drills. Clear restored delivery jobs and maintenance history in the isolated copy before any cutover. Reconcile deletions, revoke sessions and require fresh requests. Do not reuse live signing keys on a test host.

* Run `docker compose exec -T app python manage.py check_services` after startup. It verifies migration history, imports a fixed text fixture through the configured pipeline and checks account worker freshness and delivery health. The public health route stays inexpensive. The command makes no SMTP request.
* Install [the schedule](../ops/maintenance.cron) under the dedicated operator with the correct checkout, Compose project name, protected destination and public encryption recipient. Run the check with `--record` every five minutes. On the host, `bash ops/check_archive.sh` checks encrypted bytes and reports only the archive creation timestamp or failure to Django. Run it after the first backup and hourly thereafter. This checks local freshness only. Verify the independent copy separately.
* Use `python manage.py check_services --strict` in the production app container after provisioning the scanner, real SMTP configuration, approved test inboxes, alerts, backups, retention and scheduled checks. The gate also checks the scheduled jobs and rejects staging. A successful probe cannot establish external delivery, restore success, DNS, TLS at the public edge or launch approval.
* A mail worker heartbeat older than three minutes, a message overdue by five minutes or a recent terminal failure raises an aggregate alert. Staff with operation access see counts. Configure independent host and alert-channel monitoring because a failed relay cannot deliver its own outage alert. Verify that the scheduler can reach the running Compose project before relying on it.

## Isolated restoration rehearsal

Use [rehearse_restore.sh](../ops/rehearse_restore.sh) only with a trusted archive on a dedicated, offline recovery machine. Keep the private age identity off the app server. The machine needs Docker, a locally reviewed postgres:17-alpine image, Python 3.11+, age, OpenSSL and Linux core utilities. Protect the host and disable unencrypted swap. Supply the operator-owned archive directory and an owner-only identity file as paths.

```bash
bash ops/rehearse_restore.sh /recovery/study-YYYYMMDDTHHMMSSZ /offline/identity
```

The command checks archive names, permissions, checksum and authenticated decryption before starting a temporary, network-disabled database. It restores in a single transaction, reads the account and coursework tables and requires migration 0015. It removes its own temporary container on exit. The 1 GiB temporary data volume targets small rehearsal archives. Larger installations require separately sized recovery infrastructure. Rehearsal cannot verify source row equality by itself. The [disposable CI comparison](../tests/recovery.sh) retains the separate source-to-restore checks. A successful rehearsal never connects an application or changes production traffic.

### Service status and incident response

Use an independent monitor for both routes. Keep the container probe on /health/ so the app can start before its mail worker. Avoid restarting the app on /ready/ failures. A stale backup requires operator action and students should retain access to their drafts. Staging checks the account worker. Production additionally checks monitoring, retention, backup and the scheduled conversion, migration and mail backlog probe. A missing or failed record, a stale record or a clock more than five seconds ahead makes the check return 503. Scheduled probes can lag an incident.

For /ready/ failures, inspect the staff dashboard and run the strict service check from the app container. An active staff account with confirmed TOTP is required for the strict check. Repair the failed job and run it again. Verify that fresh records restore the public status. For /health/ failures, inspect application and database connectivity first. Keep alert delivery independent from the affected service. Check real inbox delivery and restore the off-host backup in isolation before admitting pilot users.
