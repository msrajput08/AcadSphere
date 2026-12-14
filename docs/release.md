# StudyQuire · release review

14 December 2026 · [Development branch](https://github.com/msrajput08/AcadSphere/tree/build/integrated-workspace) · [Revisions](https://github.com/msrajput08/AcadSphere/commits/build/integrated-workspace/) · [Branch checks](https://github.com/msrajput08/AcadSphere/actions/workflows/ci.yml?query=branch%3Abuild%2Fintegrated-workspace)

**Decision — hold commercial launch.** This is an internal evaluation build with synthetic users. No live application URL, production payments, public indexing, real enrolments, release to main or purchases. The [baseline](https://github.com/msrajput08/AcadSphere/commit/ab631ade353c748e6e44c48fb20cdbc1af305ca1) and [earlier passing continuation](https://github.com/msrajput08/AcadSphere/actions/runs/49225988463) are historical checks. Match the latest run to the head SHA in the delivery message. The report is versioned before the run and cannot certify its own future result.

## Acceptance and continuation requests

The [27-section requirement matrix](acceptance.md) contains 1,044 entries including overlapping directives. Section 27 is final by owner instruction. The evidence distinguishes direct assertions, workflow coverage, source review and open limitations. A technical pass has a narrower meaning than commercial acceptance.

| Request | Implementation and evidence | Decision and remaining limits |
|---|---|---|
| 1. Audit | [Matrix](acceptance.md), [integrity checks](../tests/traceability.py) | Internal code and evidence review. Coverage and link checks cannot certify completeness of each feature. |
| 2. Academic Studio | [Editor](../web/editor.js), [fields](../web/fields.js), [pagination](../web/pagination.js), [builders](../web/builders.js), [conversion](../academy/worker.py), [authoring test](../tests/authoring.py) | Partial. Nested notes, dynamic Word fields, tracked revisions, complex page breaks, master slides, styles and office-suite fidelity need more work. |
| 3. ConceptLab | [Model fixtures](../tests/models.test.mjs), [diagram exports](../tests/diagrams.py), [public crawl](../tests/catalog.py) | 82 models. Boundaries and selected invariants checked. Several topics use bounded teaching cases. Scientific review of the entire curriculum remains open. |
| 4. AssignmentReady | [Brief extraction](../web/brief.js), [review](../web/review.js), [rules](../tests/core.test.mjs), [browser checks](../tests/authoring.py) | Partial. Explicit limits and structure, file properties, spelling hints, linked references and evidence jumps. Ambiguous, scanned and subjective evidence requires review. |
| 5. Concurrent editing | [Server](../academy/live.py), [editor](../web/live.js), [two-client test](../tests/live.py), [four-client test](../tests/peer_group.py) | Four simultaneous same-position insertions converge exactly once and survive reload. In the paired test peer cursors appear, revocation closes editing and saved state survives reload. Concurrent metadata changes, expired windows, presentations and high concurrency need separate handling. |
| 6. Institutions and controls | [Teams](../academy/teams.py), [analytics](../web/progress.js), [permissions](../academy/test_extended.py), [teacher CSV](../tests/sample.py) | Tested owner, admin, educator and student boundaries on representative paths. Aggregate class and assignment results use latest attempts. No inferred subject mastery, district SSO or high-volume roster study. |
| 7. Paddle | [Billing](../academy/billing.py), [checkout](../static/checkout.js), [sandbox tests](../academy/test_extended.py), [setup](deployment.md) | Local signed fixtures and mocked provider responses only. Real checkout, discounts, portal, refunds, renewal and remote reconciliation unverified. Plan controls focus on storage, seats and classes. No live credential path. |
| 8. Security | [Controls and risks](../SECURITY.md), [middleware](../academy/middleware.py), [isolation](../academy/isolation.py), [dependency checks](../tests/supply_chain.py) | Isolated conversion, shared counters, staff OTP, cleanup and operational records. No deployed alerting, full malware defense, managed recovery drill or independent assurance. |
| 9. User experience | [Screens](screenshots/), [audit data](browser-audit.json), [signed-in checks](../tests/sample.py), [tour](pitch.html) | Chromium evidence below. Human usability, physical devices, screen readers, engine diversity and exhaustive control coverage remain open. |
| 10. Naming | [Candidate screening](seo-research.md) | StudyQuire remains provisional. No trademark clearance, registration or independent pronunciation results. |
| 11. Discoverability | [Page map](page-map.csv), [registry](seo-registry.json), [sitemap checks](../academy/tests.py) | 139 local public candidates including 82 simulations, 19 templates and 12 standalone tools. Four external demand estimates. Indexing disabled. |
| 12. Deployment | [Provider assessment](deployment.md), [operations](operations.md), [recovery script](../tests/recovery.sh) | Local and disposable CI operation. No free hosted production topology with verified security, capacity and zero cost. |
| 13. Budget | [Runtime assumptions](deployment.md) | ₹0 additional purchases. No new hosting, domains, subscriptions, external AI usage or paid transactions. Existing third-party platform billing is outside this repository. |
| 14. Launch materials | [Audience and channel copy](evaluation.md), [interactive pitch](pitch.html), [product captures](screenshots/), [demo account command](../academy/management/commands/sample_class.py) | Private drafts and six-screen product tour verified by [keyboard and print tests](../tests/tour.py). No campaigns sent. Public claims and terms require approval. |
| 15. Test expansion | [Workflow](../.github/workflows/ci.yml), [extended tests](../academy/test_extended.py), [browser tests](../tests/browser.py) | Incremental coverage and failure cases. No disabled baseline tests. High load, physical devices, human participants and actual payment flows remain outside automated verification. |

## What ran

* Node tests executed 82 defaults, 526 finite control cases and two expected rejections. The analytical checks cover selected model families, input parsing and algorithm outcomes. Django executed 26 tests locally, including denied transitions and webhook replay. Migration checks reported no drift.
* An overlapping SQLite sync and quota write exposed a lock-upgrade error. Local SQLite transactions now acquire the writer reservation before reading. The [concurrency regression](../tests/concurrency.py) starts eight writers together. Exactly 29 of 64 requests entered the configured bucket and one warning was stored. This checks admission integrity, not throughput.
* The Chromium sitemap traversal loaded 139 candidate routes. Each model was stepped, reset and recorded. Each template's rendered headings matched its guide. Sixteen diagram workflows exported SVG and PNG, exercised step changes, and checked mobile overflow. The public audit sampled 29 routes at 1366 × 900, 768 × 1024 and 390 × 844, each in light and dark mode. No page-width overflow in 174 captures. Zero reported axe violations in the 116 scanned desktop and mobile states. The signed-in sample checks add 36 scans across three roles, including a teacher's linked class. These are automated checks of the rendered states only.
* The theme regression test compares 33 restored light screenshots against their initial state in the same browser. Fewer than 0.12% of pixels changed in the worst pair using a 32-level per-channel tolerance and a 2% failure threshold. The sample does not compare separate browser releases. Manual screenshot inspection caught wrapped grade headings on phones. Small panels now switch to label/value rows. See [mobile team view](screenshots/teaching-analytics.webp).
* Student and teacher fixtures exercise email activation, roster, assignment link, simulation, report, preflight, submission, bulk review, change request, resubmission, final mark and calendar export. Researcher tests cover bibliography styles, a citation, an equation, a table, document export and BibTeX/RIS transfer. These are scripted tasks. No measured time-to-completion advantage or user preference is claimed. See the [competitor analysis](seo-research.md).
* [Optional coaching checks](../tests/coach.py) use an explicit browser double for consent, unavailability, input caps, failure cleanup, privacy and plain text rendering. No installed model was exercised. Quality of generated educational suggestions remains unverified.
* The [dependency inventory](dependencies.csv) covers 36 Python, 112 npm and three CSL entries. CI checks notices and known advisories. Review distribution obligations before commercial packaging. CI also compares 14 PostgreSQL tables across a synthetic restore, probes the built image and verifies a separate private converter. A managed restore is still outstanding.

### Timing evidence

The unthrottled local audit used a shared Chromium session on loopback. Its home page LCP was 420, 80 and 64 ms respectively at desktop, tablet and mobile widths. The corresponding layout-shift sums were 0.00564, 0.00955 and 0.00084. Warm cache and loopback make these unsuitable for production estimates.

For [cold mobile tests](../tests/mobile.py) each run used a fresh mobile context, 390 × 844, device scale 2, cache disabled, 4× CPU slowdown, 150 ms latency, 200,000 bytes/s down and 93,750 bytes/s up. The interaction sequence plays and pauses the chart, opens search and closes it with Escape.

| Snapshot | LCP in ms, runs 1–3 | Shift sum, runs 1–3 | Longest observed interaction event in ms, runs 1–3 |
|---|---|---|---|
| [Before](mobile-before.json) | 1540, 1152, 10644 | .00101, .00136, .00075 | 168, 1544, 560 |
| [First retest](mobile-first-pass.json) | 1832, 1372, 1512 | .00105, .00064, .00064 | 376, 208, 304 |
| [Repeat](mobile.json) | 1424, 1284, 1700 | .00064, .00090, .00139 | 144, 304, 160 |
| [Classroom build](mobile-classroom.json) | 1452, 1224, 1280 | .00064, .00064, .00064 | 152, 120, 128 |

The classroom build rerun used loopback with the app serving static assets through WhiteNoise in debug mode. The stylesheet was served uncompressed. Its [hosted route audit](browser-classroom.json) recorded zero overflow cases in 174 captures and no reported axe violations in the 116 scanned views.

The chart now moves two SVG markers and the build preloads the relevant modules. Variance in this environment precludes attributing the full change to those edits. Event Timing samples are not field INP. Shift sums exclude recent input and are not session-window field CLS. One repeat interaction exceeded 200 ms. The 2.5 s, 200 ms and 0.1 field objectives remain unverified.

### Model and document checks

| Case | Expected result and verification scope |
|---|---|
| Ideal motion | At 20 m/s, 45° and 9.81 m/s² on level ground, range rounds to 40.775 m. The figure and value survive transfer and DOCX export. |
| Two carts | Verify opposite forces, zero net momentum, centre-of-mass invariance and constant post-push velocity. Compare [Newton's third law](https://openstax.org/books/university-physics-volume-1/pages/5-5-newtons-third-law). |
| Binary orbit | For 1 and 3 solar masses at 4 AU relative semi-major axis, the adopted solar-unit approximation gives a four-year period. Periapsis, apoapsis and centre of mass are checked through eccentricity 0.85. [Kepler equation reference](https://ssd.jpl.nasa.gov/planets/approx_pos.html). |
| Spherical mirrors | Check positive and negative image distances and a focal singularity under the [paraxial approximation](https://openstax.org/books/university-physics-volume-3/pages/2-2-spherical-mirrors). |
| Other examples | Check branch current sums, isotope-independent mass calculations on simple formulas, equilibrium mass balance, orbital scaling, definite integral approximations, truth tables and sorting outputs. No validation against laboratory or observational measurements. |
| Document export | Tests parse the OOXML package, identify image and text, footnote and endnote parts, reimport notes and formatted content, check Markdown, TXT and HTML notes, and inspect PPTX notes and titles. Print preview checks manual page breaks. No desktop Word, PowerPoint or print-fidelity certification. |

## Desktop rendering

[Office checks](../tests/office.py) ran locally with LibreOfficeDev 26.8.0.0.alpha0 and Poppler on three fresh synthetic exports. The browser suite produced the lab and slide deck. The authoring suite produced the annotated report. All three files rendered with the expected text and two pages each. The images below are captures from those exported files.

| Export | First page | Second page | What to inspect |
|---|---|---|---|
| A4 lab report | [Figure and table](screenshots/office-lab-1.webp) | [Discussion](screenshots/office-lab-2.webp) | Check the simulated label, 40.775 m value, horizontal range and graph scale. |
| A4 notes | [Heading and footnote](screenshots/office-annotations-1.webp) | [Endnote](screenshots/office-annotations-2.webp) | Internal heading links use generated Word bookmarks. Reimport retained the target and editing it refreshed the reference. |
| Presentation | [Range](screenshots/office-slides-1.webp) | [Assumptions](screenshots/office-slides-2.webp) | Text, slide order and independent editable titles. Speaker notes are checked in the PPTX package. |

A separate automated round trip checks a slide containing two images and two tables. The exporter continues visual objects onto additional slides and repeats the header on a split table. This can change slide count. Notes stay on the first slide of a group. Generated decks are limited to 120 slides. Free-positioned designs, embedded fonts, native equation objects, complex merged cells and exhaustive desktop compatibility remain outside this validation. Microsoft Word and PowerPoint were not exercised. The separate rendering script is a local check. CI covers the conversion and browser fixtures.

## Classroom, account and delivery checks

* Download **Offline labs** from the simulations directory, open the file in a browser and try changing the resistance in Ohm’s law. Record a step, change one input and record again. Use Print before closing. The [offline check](../tests/classroom.py) compared the attachment to the build, disabled networking, stepped all 82 models at 390 px, checked input rejection, playback, two observations, undo, clearing on reload, and print layout. The 60,349-byte local build made zero subrequests. Browser captures show [desktop](screenshots/classroom-1366.webp), [tablet](screenshots/classroom-768.webp) and [phone](screenshots/classroom-390.webp). These are separate from the hosted audit above. No child data collection or permission to enroll minors is implied. A withdrawn simulation blocks new downloads in the app. Existing copies cannot be recalled.
* Six [identity tests](../academy/test_social.py) cover optional GitHub linking, sign-in, revocation, reset, account restrictions, request binding, expiry, replay and provider errors. A [mobile browser check](../tests/social.py) intercepts the provider URL and simulates refusal, preserving password sign-in. No GitHub user grant or production provider was used. See [setup](deployment.md#optional-github-sign-in).
* WhiteNoise collected 220 files with 175 postprocessing outputs locally. The Django client requested gzip with debug disabled. The main stylesheet went from 44,468 to 9,479 bytes. The fingerprinted chunk returned an immutable cache directive. The main JavaScript entry returned max-age=0. The [image check](../tests/recovery.sh) verifies response headers and the classroom download. This measures asset transfer size separately from the earlier timing samples.

## Release responsibilities

**Engineering** still owns complex authoring fidelity, wider analytical fixtures, robust handling of ambiguous submissions, large-team concurrency and analytics, long-term retention and alert delivery, full entitlement policy, browser compatibility and field performance instrumentation.

**Owner configuration** includes an authorized host, backups and alert destination, domain and DNS, secure ingress, sender mailbox, a dedicated Paddle sandbox catalog and credentials, Search Console verification and eventual release permission. The [deployment guide](deployment.md) gives the exact settings.

**Independent assessment** should cover scientific and teaching validity, consent and student privacy, brand and dependency rights, security boundaries, assistive technology and actual student, researcher and teacher usability. Production remains closed.
