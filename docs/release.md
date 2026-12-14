# StudyQuire · release review

15 December 2026 · [Development branch](https://github.com/msrajput08/AcadSphere/tree/build/integrated-workspace) · [Revisions](https://github.com/msrajput08/AcadSphere/commits/build/integrated-workspace/) · [Branch checks](https://github.com/msrajput08/AcadSphere/actions/workflows/ci.yml?query=branch%3Abuild%2Fintegrated-workspace)

**Decision — hold commercial launch.** This is an internal evaluation build with synthetic users. No live application URL, production payments, public indexing, real enrolments, release to main or purchases. The [baseline](https://github.com/msrajput08/AcadSphere/commit/ab631ade353c748e6e44c48fb20cdbc1af305ca1) and [earlier passing continuation](https://github.com/msrajput08/AcadSphere/actions/runs/49225988463) are historical checks. Match the latest run to the head SHA in the delivery message. The report is versioned before the run and cannot certify its own future result.

## Acceptance and continuation requests

The [27-section requirement matrix](acceptance.md) contains 1,044 entries including overlapping directives. Section 27 is final by owner instruction. The evidence distinguishes direct assertions, workflow coverage, source review and open limitations. A technical pass has a narrower meaning than commercial acceptance.

| Request | Implementation and evidence | Decision and remaining limits |
|---|---|---|
| 1. Audit | [Matrix](acceptance.md), [integrity checks](../tests/traceability.py) | Internal code and evidence review. Coverage and link checks cannot certify completeness of each feature. |
| 2. Academic Studio | [Editor](../web/editor.js), [fields](../web/fields.js), [pagination](../web/pagination.js), [builders](../web/builders.js), [conversion](../academy/worker.py), [authoring test](../tests/authoring.py) | Partial. [Structured import and export](../academy/documents.py), [fixtures](../academy/test_documents.py) and [browser checks](../tests/advanced.py) cover merged cells, native Word equations for a TeX subset, revision suggestions, cross-references, running fields, pagination and profiles. Nested notes, arbitrary layout and master round trips, and original-suite fidelity remain open. |
| 3. ConceptLab | [Model fixtures](../tests/models.test.mjs), [diagram exports](../tests/diagrams.py), [public crawl](../tests/catalog.py) | 85 models, with the [original 82](../tests/original-labs.txt) retained. 551 finite control cases, two expected refusals, nonlinear pendulum quadrature, probability moments, lens signs and gravity checks. Several teaching models have constrained domains. Independent curriculum review remains open. |
| 4. AssignmentReady | [Brief extraction](../web/brief.js), [review](../web/review.js), [rules](../tests/core.test.mjs), [browser checks](../tests/authoring.py) | Partial. [Review fixtures](../academy/test_review.py) cover evidence, latest attempts, grading bands and revision requests. English OCR flags extracted text for review. Scan layout, ambiguous instructions and academic quality need human confirmation. No automatic grading of subjective work. |
| 5. Concurrent editing | [Server](../academy/live.py), [editor](../web/live.js), [two-client test](../tests/live.py), [four-client test](../tests/peer_group.py) | Four and eight browser clients converge on simultaneous insertions. Paired tests exercise revocation, cursors, disconnected edits and same-tab recovery. Nonoverlapping metadata edits merge. Conflicting field values stop for review. Long partitions, presentations and high concurrency remain open. |
| 6. Institutions and controls | [Teams](../academy/teams.py), [analytics](../web/progress.js), [permissions](../academy/test_extended.py), [teacher CSV](../tests/sample.py) | Institution roles include read-only analytics. [Workload checks](../academy/test_workload.py) constrain aggregate reads to three queries and exclude private submission bodies. Large district identity lifecycle and multi-site tenancy assurance remain open. |
| 7. Paddle | [Billing](../academy/billing.py), [checkout](../static/checkout.js), [sandbox tests](../academy/test_extended.py), [setup](deployment.md) | [Plan controls](../academy/allowances.py), [signed events](../academy/test_plans.py), storage, classes, seats, conversion budgets, account styles and change previews use synthetic fixtures. Real checkout, reconciliation and all provider lifecycle transitions require [dedicated sandbox verification](owner-launch.md). Final feature policy and live implementation remain open. |
| 8. Security | [Controls and risks](../SECURITY.md), [middleware](../academy/middleware.py), [isolation](../academy/isolation.py), [dependency checks](../tests/supply_chain.py) | Isolated conversion, production screening, shared counters, staff OTP, retention, aggregate notices and encrypted [recovery rehearsal](../tests/recovery.sh). Target-host signature maintenance, escalation, independent backup restore and security assurance remain open. |
| 9. User experience | [Screens](screenshots/), [audit data](browser-audit.json), [signed-in checks](../tests/sample.py), [tour](pitch.html) | See the [Chromium audit](browser-dec15.json), [Firefox and WebKit tests](../tests/cross_browser.py) and additional captures below. Human usability, physical devices, screen readers and exhaustive control coverage remain open. |
| 10. Naming | [Candidate screening](seo-research.md) | StudyQuire remains provisional. No trademark clearance, registration or independent pronunciation results. |
| 11. Discoverability | [Page map](page-map.csv), [registry](seo-registry.json), [sitemap checks](../academy/tests.py) | 142 local candidates including 85 simulations, 19 templates and 12 standalone tools. [Metadata and indexing gates](../academy/test_search.py) and [catalog crawl](../tests/catalog.py) exercise structured data, canonical origins and noindex. Four external query estimates. No indexing enabled. |
| 12. Deployment | [Provider assessment](deployment.md), [operations](operations.md), [recovery script](../tests/recovery.sh) | Local and disposable CI operation. No free hosted production topology with verified security, capacity and zero cost. |
| 13. Budget | [Runtime assumptions](deployment.md) | ₹0 additional purchases. No new hosting, domains, subscriptions, external AI usage or paid transactions. Existing third-party platform billing is outside this repository. |
| 14. Launch materials | [Audience and channel copy](evaluation.md), [interactive pitch](pitch.html), [product captures](screenshots/), [demo account command](../academy/management/commands/sample_class.py) | Private drafts and six-screen product tour verified by [keyboard and print tests](../tests/tour.py). No campaigns sent. Public claims and terms require approval. |
| 15. Test expansion | [Workflow](../.github/workflows/ci.yml), [extended tests](../academy/test_extended.py), [browser tests](../tests/browser.py) | Incremental coverage and failure cases. No disabled baseline tests. High load, physical devices, human participants and actual payment flows remain outside automated verification. |

## Evidence from the 15 December implementation

The [starting commit](https://github.com/msrajput08/AcadSphere/commit/5c065a8956af1aa1d8e685f36eee19e2862fac1b) had 533 partial rows. This review has 493. The [integrity test](../tests/traceability.py) compares the ordered requirement IDs and wording to a digest of that baseline. A row with a test may still have limits. The reduction is not a percentage of work completed.

| Exercise | Result and interpretation |
|---|---|
| Student progress | [Revision](screenshots/my-progress.webp) and [graded resubmission](screenshots/my-marks.webp) show different states of a synthetic student's work. [Browser tests](../tests/benefits.py) exercise the filtered CSV, transition to a teacher-awarded mark and six accessibility scans on the expanded report. [Service tests](../academy/test_review.py) exercise membership removal and sponsored access loss. |
| Billing recovery | The [event replay command](../academy/management/commands/reconcile_billing.py) uses read-only provider requests. [Fixtures](../academy/test_reconcile.py) verify missed activation, order, refund, renewal, delinquency, cancellation, duplicate, rollback and transport limits. No real provider call. |
| Class analytics | [Development CI](https://github.com/msrajput08/AcadSphere/actions/runs/49373580590) measured 38.51 ms median over seven PostgreSQL summary reads for 120 learners, 12 tasks and 2,400 attempts. The corresponding local SQLite run had a 60.75 ms median. These are query and aggregation timings on synthetic records. They exclude browsers and network transit. |
| Collaborative editing | The same run observed 1.592 s for four browsers and 1.253 s for eight, including polling. Each inserted a different token at the same position. All tokens occurred once and persisted on reload. One run per size cannot establish scaling behavior. |
| Rendering | [198 Chromium layouts](browser-dec15.json) across three widths and both themes had zero page-width overflow, 132 scans without reported axe violations and 33 theme reversals below the pixel-difference threshold. [Secondary engines](../tests/cross_browser.py) exercised ten routes in 60 states each. These checks do not cover every dialog or assistive technology. |
| Mobile performance | Three [cold loads](mobile-dec15.json) and a [repeat](mobile-repeat.json) at 4× CPU throttling, 150 ms latency and 200 kB/s download gave LCP 1,112–1,440 ms, shift sums below 0.002 and a maximum interaction event of 264 ms. One event exceeded the 200 ms target. A [third run after the search changes](mobile-palette.json) measured LCP 1,256–1,368 ms and peak interaction events of 112, 120 and 152 ms. These small samples cannot establish causality, production INP or percentiles. |
| Office and OCR | Three exported Office fixtures rendered on a separate desktop engine with expected text over two pages each. Real raster text was recognized from a synthetic English scan. [Tests](../tests/advanced.py) check the manual verification warning and invalidate stale evidence after edits. No confidence claim for handwriting, multilingual scans or arbitrary original documents. |
| Discovery and offline access | The [catalog test](../tests/catalog.py) exercised 142 pages. All 85 offline experiments stepped with networking disabled and no subrequests. Device-local observations can be printed. Replacing a hosted lab cannot revoke previously downloaded copies. |

Inspect the [keyboard palette](screenshots/palette.webp), [source panel](screenshots/source-panel.webp), [formatting profiles](screenshots/academic-format-profiles.webp), [scanned document](screenshots/scan-review.webp), [ray diagram](screenshots/thin-lens-ray-diagram.webp), [phone optics view](screenshots/optics-mobile.webp), [institution roles](screenshots/institution-roles.webp) and [plan comparison](screenshots/plan-comparison.webp).

## Historical baseline checks through 14 December

The following figures, timings, model counts and desktop captures describe previous runs. The current catalog and measurements are above.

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

## Historical classroom, account and delivery checks

* Download **Offline labs** from the simulations directory, open the file in a browser and try changing the resistance in Ohm’s law. Record a step, change one input and record again. Use Print before closing. The [offline check](../tests/classroom.py) compared the attachment to the build, disabled networking, stepped all 82 models at 390 px, checked input rejection, playback, two observations, undo, clearing on reload, and print layout. The 60,349-byte local build made zero subrequests. Browser captures show [desktop](screenshots/classroom-1366.webp), [tablet](screenshots/classroom-768.webp) and [phone](screenshots/classroom-390.webp). These are separate from the hosted audit above. No child data collection or permission to enroll minors is implied. A withdrawn simulation blocks new downloads in the app. Existing copies cannot be recalled.
* Six [identity tests](../academy/test_social.py) cover optional GitHub linking, sign-in, revocation, reset, account restrictions, request binding, expiry, replay and provider errors. A [mobile browser check](../tests/social.py) intercepts the provider URL and simulates refusal, preserving password sign-in. No GitHub user grant or production provider was used. See [setup](deployment.md#optional-github-sign-in).
* WhiteNoise collected 220 files with 175 postprocessing outputs locally. The Django client requested gzip with debug disabled. The main stylesheet went from 44,468 to 9,479 bytes. The fingerprinted chunk returned an immutable cache directive. The main JavaScript entry returned max-age=0. The [image check](../tests/recovery.sh) verifies response headers and the classroom download. This measures asset transfer size separately from the earlier timing samples.

## Release responsibilities

**Engineering** still owns complex authoring fidelity, wider analytical fixtures, robust handling of ambiguous submissions, large-team concurrency and analytics, long-term retention and alert delivery, full entitlement policy, browser compatibility and field performance instrumentation.

**External account configuration** includes an authorized host, backups and alert destination, domain and DNS, secure ingress, sender mailbox, a dedicated Paddle sandbox catalog and credentials, and Search Console verification. The [deployment guide](deployment.md) gives the exact settings.

**Owner authorization** covers final naming, prices, recipients, data processing, release to main, indexing and live payments. See the [owner-only checklist](owner-launch.md).

**Independent assessment** should cover scientific and teaching validity, consent and student privacy, brand and dependency rights, security boundaries, assistive technology and actual student, researcher and teacher usability. Production remains closed.
