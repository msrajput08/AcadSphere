# Running within the ₹0 development budget

Reviewed 14 December 2026. No purchases, payment methods, domain registrations, public deployments, free-trial upgrades or outbound campaigns were made for this work. The verified environments are the local test stack and disposable GitHub Actions services. There is no public application address. No free production capacity is asserted.

## Where the existing code can run

| Option | Fit for the existing application | Decision |
|---|---|---|
| Existing Linux machine, Compose and local email | PostgreSQL, Django and an unprivileged, read-only conversion service with networking disabled can share a private Unix socket. No external database, email service or AI is needed. | Use for synthetic evaluation on hardware already available. Bind loopback only. It offers no hosting commitment. |
| [Oracle Cloud Always Free](https://www.oracle.com/cloud/free/) compute | A Linux VM with Docker is the closest hosted fit. [Capacity and reclamation terms](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) apply. Availability is regional. Account checks and image architecture compatibility need confirmation. | Conditional private pilot if the owner already has eligible resources. Verify the free shape, persistent storage, backups, egress and account limits before starting. Test ARM dependencies if using A1. Do not enable billable fallback. |
| [Render free service](https://render.com/docs/free) with [Neon Free](https://neon.com/pricing) | Render sleeps after inactivity, uses ephemeral local files and its own free database expires. Neon lists 100 CU-hours per project, scale-to-zero and a limited restore window. External PostgreSQL only addresses the database. | Inadequate for the full topology. No demonstrated network-isolated converter with shared socket on that plan. Retain security boundaries. |
| [Cloud Run](https://cloud.google.com/run/docs/container-contract) | Requires validating the execution environment, system calls, Unix socket sharing across containers, per-container egress and durable database. Idle scaling conflicts with constant presence polling. | No proven hard cost ceiling or equivalent isolation here. No billing account activated. |
| Static hosting or an edge function by itself | Cannot run this PostgreSQL-backed Django service plus the Linux document process. | A static walkthrough is possible. It cannot host the application. |

## Reproduce and bound resource use

Start with [local setup](../README.md). For the full private stack use the [operations guide](operations.md). Require a reachable CONVERT_SOCKET outside local mode. Its absence causes a 503, never fallback to a host process. The worker handles one request at a time with a bounded socket backlog. Test saturation before increasing replicas. Keep the socket private to the app and converter. Never put its directory on a public mount.

* Cold page loads use a build-generated module preload manifest. Only route dependencies and their static imports are eligible. The citation engine and formula parser remain lazy. SVG playback moves the cursor without reconstructing the whole ordinary line chart.
* Shared editor polling pauses in hidden tabs. At a 750 ms interval one visible session makes about 80 requests per minute before additional edit flushes. At 25 simultaneous sessions budget about 33 requests per second for synchronization alone. Include database counters, presence writes, revisions and backups. These are arithmetic scenarios, not measured capacity.
* Retain a maximum of 20 previous full-file revisions and 60 recent collaboration batches per file. Schedule the retention command to clear expired rows. Monitor physical database growth separately from plan quotas. A 20 MB document copied across 20 similar revisions can consume hundreds of MB before database compression and indexes.
* No paid language model fallback. The optional [browser Prompt API](https://developer.chrome.com/docs/ai/prompt-api) is requested only if an installed model reports available. Static task guidance is available independently. Browser implementations and user settings vary.
* Recheck actual provider quotas, free usage remaining, storage and bandwidth before enabling an external service. Stop when no compliant no-charge option exists. A budget alert alone cannot guarantee a hard cap.

## Owner configuration for a private sandbox trial

1. Use an approved origin with TLS and a separate database and synthetic email identities. Keep INDEX=0. Configure trusted ingress and a delivery mailbox for test accounts. Verify migration and restoration on a separate backup first.
2. In a dedicated Paddle sandbox configure a [default payment link](https://developer.paddle.com/build/transactions/default-payment-link) pointing at the HTTPS origin plus `/billing/checkout/`. Supply sandbox-only PADDLE_SANDBOX_KEY, PADDLE_WEBHOOK_SECRET and public test client token PADDLE_CLIENT_TOKEN. Never reuse credentials for a different product. The page requires a valid transaction parameter. No API key belongs in the browser.
3. Create sandbox student, teacher and institution price IDs for monthly and annual periods, using the names in [.env.example](../.env.example). If needed, configure a one-off PADDLE_STORAGE_PRICE and a JSON map of uppercase discount codes to sandbox discount IDs in PADDLE_DISCOUNTS. Verify currencies, periods and customer-facing totals with the configured catalog.
4. Configure signed transaction, subscription and adjustment notifications at `/api/webhook`. Verify delivery on the provider side. Test paid and failed transactions, repeated and late events, the customer portal, invoices, discount rejection, renewal, scheduled pause and cancellation, undo, resume, price changes, refunds and reversals. Compare resulting access, timestamps, order history and storage with the provider. Test recovery after a dropped event using subscription refresh.
5. Clear only private sandbox acceptance after observing those events. Keep production merchant credentials and live charges disabled. Production requires a separate approved integration and release decision.

Owner responsibilities also include domain control, trademark review, operator and privacy terms, backup keys, approved alert recipients, hosting, permission to index and final release authorization. Engineering and validation gaps are listed in [release review](release.md).
