# Security and privacy status

Evaluation only. Use synthetic data. Report concerns through a private channel agreed with the repository owner. Do not post personal documents, traces, credentials or sensitive reproduction details in public issues.

## Current controls

- Django authentication, password validation, inactive registration, email tokens expiring in one hour, a new password at activation, CSRF middleware and server-side sessions. Production settings enable secure cookies, HTTPS redirect and a short HSTS lifetime. Only trust the proxy header when ingress overwrites it.
- Application endpoints use model lookups scoped by user, course ownership and membership. Teacher is a workspace preference. It grants no global staff privileges. Public shares use revocable capability tokens in URL fragments. Read access exposes the shared body and its comments, never the owner’s file list. Anyone can forward the link. Editors must sign in. Trash revokes access. Private materials should never be attached to a class unless every member may see the copy.
- The client sanitizes rich text. The export worker restricts tags, embedded images and URL types. No external image fetching is required. The server accepts JSON with a size cap. File imports use extension-specific parsers, XML parsing with entity defenses, ZIP entry and decompressed-size limits, separate Linux processes, CPU and memory limits, timeouts and no user-selected disk paths. The conversion process is not a hardened sandbox.
- A fixed Crossref host receives entered identifiers. No paid AI or ad trackers. Counters are optional. Private pages and tokens are excluded from the sitemap. Account export and deletion require a session, and deletion requires the password. Disallow deleting an active teaching roster without first resolving membership.
- Signed Paddle fixtures exercise timestamp checking, event deduplication and out-of-order delivery. Only sandbox API calls are configured. No live billing.
- Signed-in administration uses Django staff permissions and admin change logs. Event records are read-only. File moderation excludes the body. No staff-wide academic content browser.

## Release risks

1. Workers need OS-level isolation, read-only input, network denial, malware policy and a bounded queue. Process memory limits do not protect against aggregate concurrency. Per-process IP throttling is insufficient for a production fleet. Introduce shared limits, endpoint-specific quotas, verified proxy IP handling, staff MFA, secret rotation and monitored authentication alerts.
2. Indexed documents, comments, class snapshots, personal folders, backups and server logs need explicit retention periods, encryption and deletion tests. Browser drafts may remain on shared devices. Session invalidation cannot retract exported copies. File conversion sends a copy to the server for transient processing. Imported data and generated content may be retained when saved. Full control over retention and administrator access remains unverified.
3. No legal certification. Before collecting student data establish the operator, legal basis, jurisdiction, data processing agreements, subprocessors, rights workflow, breach process, retention and transfer terms. Validate GDPR, Indian DPDP and other applicable local requirements with counsel. Adult self-attestation is the current evaluation limit. No verified age or guardian consent system. Do not onboard minors or institutions with real data.
4. No external penetration test, managed backup restore drill, full Python vulnerability scan, verified secret-scanning service or school privacy assessment. Do not enable preload or HSTS for all subdomains until the domain owner verifies the full domain.
5. Verify license terms before redistribution, particularly citeproc-js, Psycopg, fonts, default styles, embedded transitive assets and any modified CSL material. The generated dependency CSV describes metadata, not legal clearance.
