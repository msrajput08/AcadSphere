# Owner decisions and configuration

16 December 2026 · Private staging only. [Engineering evidence](release.md) and [controls](../SECURITY.md) are separate from this checklist. No action below is permission to spend, launch, send email or enable live payments.

## Ownership and accounts

- [ ] Approve the name only after checking exact, similar and phonetic marks for educational services and software in intended markets. Confirm rights to the chosen domain, fonts, templates and illustrative content. StudyQuire is provisional. The registry lookup did not reserve a domain.
- [ ] Identify a permitted host, a private PostgreSQL location and independent backup storage under the ₹0 cap. No trial enrollment, payment method or automatic overage is authorized. If none is available, retain local evaluation. See the [hosting comparison](deployment.md).
- [ ] Designate the data controller, adult pilot scope, regions, privacy and abuse contacts, deletion and retention schedules, roles, incident recipient, recovery custodians, recovery time and data loss objectives. Obtain professional privacy, education, accessibility, terms, tax and refund review before real users.
- [ ] Confirm proposed plan and quota matrix, invoice currency, monthly and annual amounts, one-off storage size and discount eligibility. Confirm whether future commercial operations can be funded without violating the spending restriction. Do not represent draft prices as approved offers.

## Private staging credentials

- [ ] Verify the approved host with [the service checks](operations.md#account-delivery-and-service-checks--20-december-2026). Exercise recovery in an isolated copy with outbound delivery stopped, and verify receipt in a controlled inbox before admitting users. A successful local SMTP test is separate from the worker on the deployed host.

- [ ] For any private account test, supply only dedicated synthetic inbox addresses in EVALUATION_USERS, comma-separated. Empty closes ordinary access outside development. Restart app processes after changes. Confirm an excluded test identity cannot sign in and a removed member loses access on its next request. Leave personal data out. No purchase is required for local checks.
- [ ] Confirm UNVERIFIED_DAYS (default 14) and the existing retention windows. Approve a recovery location separate from the app, operator and alert recipient before accepting durable data. Require a successful encrypted restore and an observed failure alert on that host. This requires existing resources or separately authorized funding. Never attach a payment method under this budget.
- [ ] For a sandbox signing secret rotation only, place the outgoing value in PADDLE_WEBHOOK_PREVIOUS_SECRET and its UTC Unix expiry in PADDLE_WEBHOOK_PREVIOUS_UNTIL with at most 24 hours remaining. Confirm the new key is active and the old key stops working by the deadline, then remove both previous settings. Leave both empty otherwise. Sandbox credentials only, no live charges.

- [ ] Supply secrets only in the host secret store. Use an independent random SECRET_KEY of at least 50 characters, a unique PGPASSWORD, APP_ENV=staging, INDEX=0, TLS_PROXY=1 and ORIGIN set to the exact HTTPS hostname without a path. Set STUDY_HOST to the hostname in the Caddy process. Use DNS A and only a functioning AAAA record, allow inbound 80 and 443 for proxy and certificate validation. Expose neither PostgreSQL nor the converter socket. Configure TRUSTED_PROXY_IPS to the actual immediate proxy peer as seen by Django, never a public client range. Resolve shared proxy IP limits before admitting multiple institutions.
- [ ] Assign a scanner operator, signature freshness alert and incident procedure. Supply CLAMD_DIR with the restricted clamd.sock and use the [scanner override](../SECURITY.md#upload-screening) in staging. Verify a daemon outage denies import and restore screening before using the service.
- [ ] Supply SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM and ALERT_EMAIL for the approved STARTTLS relay. Configure provider-specific SPF, DKIM and DMARC. Authorize controlled delivery to an owner-operated mailbox before testing activation, reset and security notifications. The local test backend writes files.
- [ ] Assign individually named staff, minimum permissions and a recovery operator. Privately enroll a separate authenticator with `python manage.py enroll_staff USERNAME`. Keep recovery material and the backup decryption identity away from the host. Set BACKUP_DIR and the public AGE_RECIPIENT before installing the reviewed [schedule](../ops/maintenance.cron).
- [ ] Optional GitHub account linking needs a dedicated OAuth registration with callback ORIGIN followed by `/api/auth/github/`. Leave SOCIAL_GITHUB_ID and SOCIAL_GITHUB_SECRET empty if unused.

## StudyQuire Paddle Sandbox only

1. Use a dedicated sandbox account or environment for this product. Create Student Pro, Teacher Pro and Institution as separate products. Create one monthly and one yearly recurring price per product, quantity one. Use separate IDs for each price. Create a fourth product for nonrecurring storage, quantity one. Set the corresponding IDs below. Currency and amounts come from the approved sandbox price configuration.
2. Set the sandbox default payment link to ORIGIN followed by `/billing/checkout/` including the final slash. Paddle appends the transaction query parameter. Use a sandbox client token starting with `test_` for PADDLE_CLIENT_TOKEN. Put the sandbox API key in PADDLE_SANDBOX_KEY. Restrict its access to event reading (notification.read), transaction creation and invoice lookup, subscription reading, preview, changes and status operations, portal sessions and refund adjustments. Never expose it in frontend code.
3. Create a signed notification destination at ORIGIN followed by `/api/webhook` without a trailing slash. Store its own secret in PADDLE_WEBHOOK_SECRET. Enable transaction creation, updates, completion, failures, past due and cancellation, subscription creation, activation, trialing, update, past due, pause, resume and cancellation, plus adjustment creation and updates. Enable accurate time synchronization. The handler checks the raw signed payload against a 60-second clock window.
4. Supply PADDLE_DISCOUNTS as a JSON object mapping approved uppercase codes to sandbox discount IDs. Keep it empty until configured. Storage defaults to 250 MB per completed non-refunded purchase through STORAGE_ADDON_MB. Replacing its price ID requires a migration for historical orders.
5. Authorize a private sandbox exercise with synthetic accounts. Capture provider IDs, delivery status, timestamps and account allowance changes for every plan and period. Verify a failed payment and recovery, prorated preview and change, discount, pause, resume, scheduled cancellation and removal, renewal, portal, invoice, storage, refund and redelivery. Check that a second account cannot access the first account's orders. Verify reconciliation following a missed subscription event with the [recovery command](deployment.md#sandbox-event-recovery). Do not include keys, signatures, bearer links or student records in evidence.

| Sandbox price | Environment variables |
|---|---|
| Student Pro | PADDLE_STUDENT_MONTHLY and PADDLE_STUDENT_ANNUAL |
| Teacher Pro | PADDLE_TEACHER_MONTHLY and PADDLE_TEACHER_ANNUAL |
| Institution | PADDLE_INSTITUTION_MONTHLY and PADDLE_INSTITUTION_ANNUAL |
| Extra storage | PADDLE_STORAGE_PRICE |

References include [Paddle sandbox](https://developer.paddle.com/build/tools/sandbox), [preview updates](https://developer.paddle.com/api-reference/subscriptions/preview-subscription-update/), [default payment link](https://developer.paddle.com/build/transactions/default-payment-link/) and [signature verification](https://developer.paddle.com/webhooks/signature-verification/).

## Separate release decisions

- [ ] Require evidence that the remaining engineering risks in the [matrix](acceptance.md) and independent validation have been resolved. Rehearse a restore on a second machine, verify deletion after recovery and approve the rollback plan.
- [ ] Authorize public hosting, merge to main, indexing, outreach and live payments separately. No live API path is configured. A sandbox success is insufficient for live charges.
- [ ] If authorized later, verify a Search Console domain property using owner DNS or a URL-prefix property using GSC_TOKEN. Keep INDEX=0 until approved. After approved production activation inspect public and private response headers, canonical origin, robots and sitemap over public HTTPS. Submit `/sitemap.xml`, check search-engine fetch status and monitor exclusion reports.
