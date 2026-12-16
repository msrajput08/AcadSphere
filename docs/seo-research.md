# Naming, acquisition and competitive research

Initial review 13 December 2026. Catalog and brand review updated 16 December 2026. The [page map](page-map.csv) covers every candidate public URL. [Registry](seo-registry.json) and [dependency inventory](dependencies.csv) regenerate with `python inventory.py` after the client build. Route definitions live in `academy/registry.py`, `web/models.js`, `web/algorithms.js` and `docs/pages.txt`. Internal screens are excluded from the search catalog.

## Search and naming checks on 16 December

All 142 earlier routes are retained. Two additional interactive tasks now have individual pages. “Atomic structure simulator” targets shell occupancy, neutral atoms and electron configurations. [PhET activities](https://phet.colorado.edu/en/activities/3807) illustrate classroom demand for atom-building exercises. “Chemical bonding simulator” addresses comparing ionic, covalent and metallic examples, also visible in [ClassAdapt](https://classadapt.com/simulations/ionic-bonding-covalent-bonding-and-metallic-bonding-simulation). These are qualitative search-intent observations. Search volume, difficulty, geographic and seasonal differences are unmeasured for these queries. Each simulation includes an individual [question and explanation](lab-questions.txt), a worked interface and a path to a report.

An exact-name web search was inconclusive. [Quire](https://quire.io/) already operates in productivity. The [registry request for StudyQuire.com](https://rdap.verisign.com/com/v1/domain/studyquire.com) did not yield a usable current registration result. Do not infer availability from a past response or lack of search matches. Retain the provisional name pending a fresh registry and registrar lookup, similar-mark and territory checks with [WIPO](https://www.wipo.int/en/web/global-brand-database) and national registers, professional review and owner choice. No registration or public submission occurred.

## Catalog additions on 15 December

The 139 original routes remain. The three additions cover different learning tasks. Competition below describes observed content overlap only. No reliable monthly volume, numeric difficulty or seasonal series was available for these exact phrases. Use the [mapping](page-map.csv) for canonical paths.

| Query family | Existing search result and likely task | What the page should help a learner do |
|---|---|---|
| Thin lens ray diagram | [Numerilo](https://numerilo.com/thin-lens-simulator/) covers visual optics | Move an object through the focal plane and explain the change from real to virtual images. Check the signed distances. |
| Binomial distribution calculator | [Stat Trek](https://stattrek.org/online-calculator/binomial) covers event probabilities | Compare exact and cumulative probability and inspect the mass function. |
| Gravitational field strength calculator | [Calcora](https://calcoraio.com/en/gravitational-field-calculator) targets a numerical result | Double the radius at fixed mass, record the observations and explain inverse-square scaling. |

A repeat exact-name search was inconclusive. [Quire](https://quire.io/) already operates in productivity software. The 404 registry response and lack of an obvious exact search match do not confer rights. Test spoken recall, spelling and confusing similarity before naming any paid plan permanently.

## Brand decision

**StudyQuire** is the provisional engineering name. Study describes the audience's activity and quire suggests a collection of pages. One word, ten letters, usable beyond science. The spelling and pronunciation of “quire” need testing, especially in spoken referrals. No launch clearance or domain purchase. Keep the repository identifier.

| Candidate | Evidence from this review | Decision |
|---|---|---|
| AcadSphere | [Student platform](https://www.acadsphere.in/privacy), [another academic project](https://fossunited.org/hack/fosshack26/p/01c520jkhp), .com RDAP 200 | Reject for category confusion |
| StudyMargin | Exact phrase web search inconclusive. .com RDAP 200 | Registered domain and narrower association with documents |
| ClassMargin | .com RDAP 200 | Implies classroom use rather than independent research |
| LabQuire | .com RDAP 200 | Too narrow for humanities |
| StudyQuire | Exact web search produced no clear match. [Verisign .com query](https://rdap.verisign.com/com/v1/domain/studyquire.com) returned 404 in this environment. [Quire LMS](https://docs.quirelms.com/learner/) is a nearby education name. | Provisional. A missing registry record does not establish availability. |

Search engines were also queried for StudyQuire on official trademark domains. No definitive register result was obtained. Search similar sounds and spellings for education, software and hosted services with [IP India](https://tmrsearch.ipindia.gov.in/ESEARCH), [WIPO](https://www.wipo.int/en/web/global-brand-database/index), [USPTO](https://tmsearch.uspto.gov/) and [EUIPO](https://www.euipo.europa.eu/). Have qualified counsel evaluate overlap and territory. Confirm price and availability at a registrar before committing to branding.

## What the demand numbers mean

Third-party **estimates** from the linked KWS Trends US keyword reports. Global and country columns are monthly searches. Difficulty is that provider's US SEO score out of 100. A dash means unavailable. No first-party query volumes, Search Console traffic, paid conversion data or country-specific difficulty scores were obtained. The provider's separate planner panel sometimes shows different averages. Use these only as rough comparisons, never as expected visits.

| Query | World | US | India | Canada | UK | US difficulty | US peak / low in reported period |
|---|---:|---:|---:|---:|---:|---:|---|
| [Molar mass calculator](https://www.kwstrends.com/keywords/us/molar-mass-calculator) | 8,900 | 4,400 | 480 | 390 | 170 | 26 | Feb / Aug |
| [Chemical equation balancer](https://www.kwstrends.com/keywords/us/chemical-equation-balancer) | 35,000 | 9,900 | 8,100 | 1,300 | 590 | 47 | Jan / Jul |
| [IEEE citation generator](https://www.kwstrends.com/keywords/us/ieee-citation-generator) | 30,000 | 22,000 | 390 | 3,600 | — | 34 | Mar / Aug |
| [Citation generator](https://www.kwstrends.com/keywords/us/citation-generator) | — | 1,000,000 | — | — | — | 85 | May / Aug |

Start with the first two calculator pages and the lab-report workflow. The Indian estimate for balancing is materially larger than that for molar mass. US demand points toward IEEE formatting, supported within one citation page to avoid creating near-duplicates. Seasonal peaks above are US observations in one provider's series. Do not extrapolate them to India or assume they recur every year. Verify with [Google Trends](https://developers.google.com/search/docs/monitor-debug/trends-start) over multiple academic terms, plus [Keyword Planner](https://support.google.com/google-ads/answer/7337243) by country. Advertising competition is a separate measure.

## Naming decisions and user intent

| Internal name | Public entry | User action and route |
|---|---|---|
| Academic Studio | Academic Report Maker | Draft or format an editable report, /tools/academic-report-maker/ and /tools/assignment-formatter/ |
| ConceptLab | Interactive simulations | Choose a subject and change inputs at /simulations/. Each model has a subject-specific landing page. |
| AssignmentReady | Assignment Requirement Checker | Check explicit headings, figures and length at /tools/assignment-requirement-checker/. No promise of originality detection or grades. |
| Teacher evaluation | Academic Rubric Builder | Define weights at /tools/academic-rubric-calculator/. Keep the existing URL. |
| Reference manager | Citation & Bibliography Generator | Add DOI or manual metadata, generate formatted references at /tools/citation-generator/ |

Student searches likely emphasize immediate actions, file types and course deliverables. Teacher searches likely emphasize reusable grading criteria, classroom management and export. These are inferred jobs, not surveyed behavior. Test “practical journal observation table format” and “projectile motion simulator with CSV” as long-tail opportunities. No measured evidence of low competition for those phrases. Commercial intent possibilities include teacher grading software and student report editor pricing. Use the pricing and audience pages. Do not target buy-now searches while checkout is unavailable.

## Competitor evidence and design trade-offs

This is a desk review of publicly documented interfaces, examples, plan descriptions and selected user reports. We did not run timed authenticated competitor trials, paid-plan tests or interviews. Friction described below is a design hypothesis unless attributed.

| Product and public evidence | Observed design or pricing | Decision in StudyQuire |
|---|---|---|
| [Notelify](https://www.notelifyapp.com/about) and [credit policy](https://www.notelifyapp.com/credits) | Source-first notes, flashcards and quizzes with credit limits. Public pages differ on ongoing free credits. | Keep experiment settings visible and free from per-generation credits. |
| [Overleaf](https://docs.overleaf.com/getting-started/free-and-premium-plans/plan-limits) | Free and premium project limits. [Individual accounts of timeouts](https://www.reddit.com/r/LaTeX/comments/1ndn0r3/overleafs_new_compilation_timeout_is_a_joke/) illustrate a frustration, without establishing its prevalence. | Inline math preview without compiling the report. Full LaTeX publishing remains an Overleaf strength. |
| [Canva Education](https://www.canva.com/en_in/education/teachers/) | Template-first visual authoring and eligibility-based education access. | Editable section starters with direct access. Slides have fewer design controls. |
| [Classroom](https://support.google.com/edu/classroom/answer/9335069?hl=en) and [Gradescope](https://guides.gradescope.com/hc/en-us/articles/22249389005709-Grading-submissions-with-rubrics) | Reuse or attach criteria, grade against them, revisit work. | Reuse an existing score sheet and keep revisions with earlier feedback. The first rubric still requires a separate authoring screen. |
| [PhET](https://phet.colorado.edu/en/simulations/projectile-motion), [GeoGebra](https://www.geogebra.org/m/kNx2CjFG), [Desmos](https://help.desmos.com/hc/en-us/articles/202529069-Sliders-and-Movable-Points-in-a-Graph) | Direct slider manipulation, dynamic visualization and public interactive materials. Licenses vary, including [GeoGebra restrictions](https://www.geogebra.org/license). | Original models combine sliders with exact values, a table and export. No third-party simulation assets. |
| [BookWidgets](https://www.bookwidgets.com/pricing), [Formative](https://help.formative.com/en/articles/6188034-building-an-activity-create-with-the-formative-lesson-editor), [Wayground](https://help.wayground.com/support/solutions/articles/158000403874-understanding-wayground-plans) | Interactive assignments. Trial or free entry with paid functionality and capacity limits. | Put requirements, model links and deadlines on the same assignment. No claim of equivalent LMS integration. |
| [Notion](https://www.notion.com/help/keyboard-shortcuts), [Linear](https://linear.app/docs/editor), [Figma](https://help.figma.com/hc/en-us/articles/23570416033943-Use-the-actions-menu-in-Figma-Design) | Search shortcuts and contextual commands reduce dependence on deep menus. Hidden shortcuts can be hard to discover. | A visible search action and Ctrl/Cmd K. Use labeled Insert and Layout menus. |
| [Google Docs](https://support.google.com/docs/answer/10090962?hl=en), [Grammarly](https://www.grammarly.com/citations), [SciSpace](https://scispace.com/pricing) | In-document citation entry, free citation tools, research assistance with premium plans. | Keep user-supplied metadata separate from the report, review it before insertion, avoid inferring missing sources. |
| [MarkMate](https://www.markmate.education/assignment-checker), [StudyVertex](https://studyvertex.in/assignment-checklist), [HandInCheck](https://handincheck.com/) | Rubric comparisons, checklists and formatting analysis already compete for assignment-checking queries. | Show evidence and manual-review status. Separate file extraction from text checks. |

**Workflow comparison.** From an open model with valid inputs, one Add to report action opens an editable report if there is no earlier local draft. One Check work action opens its review. A manual workflow combining a separate graphing app and an editor needs at least a transfer out and insertion into the other app for a graph, plus handling its inputs and data. This is a logical comparison, not a measured competitor click count. An existing draft adds a choice. For grading, this build uses class → assignment → rubric selection → publish, comparable to documented classroom workflows. No evidence of a faster first rubric or preference superiority.

## Search operations and acquisition

1. Keep staging blocked. Resolve brand, hosting, operator identity, consent, adult access and accessibility issues first. Run the full sitemap crawl again on the chosen hostname. Verify rendered headings, canonical origin, internal navigation, image delivery, HTTP 200 responses, real 404s, mobile layout and no private links. Exclude thin template pages from release until each has enough self-contained discipline guidance.
2. Configure ORIGIN and GSC_TOKEN, verify the appropriate Search Console property, and inspect the URL-prefix meta tag or use DNS verification for a domain property. When approved, set INDEX=1, check robots and headers externally, [submit the sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) and inspect representative URLs. Submission, crawling and indexing are distinct outcomes. No Google property has been verified here.
3. Link each model to a worked lesson, model limitations and relevant templates. Begin with a fixed-speed angle comparison and a checklist for experimental reports. Add original worked examples based on query evidence, avoid multiple country copies in English. Share teaching materials only through approved channels.
4. Review impressions, clicks and click-through rates by page, country and device every four weeks. Compare similar academic periods. Pair these with opt-in aggregate tool views. There is no measured conversion funnel yet. Instrument explicit save, report transfer and class completion events only after privacy review. Never log drafts, invitations, queries, identifiers or uploaded content.
5. For every new public route document a distinct task, supporting evidence, title, intent, example, accessible fallback, FAQ, internal links and owner. Check the generated map for overlap. Consolidate synonyms and preserve established slugs. No ranking, adoption or traffic guarantees.

## Local crawl and editorial checks

The current catalog contains 144 candidate URLs, including 87 model pages, 19 guided templates and 12 standalone tools. The audit found 15 algorithm pages that shared two descriptions. Each now describes its own task and input behavior. The local HTML crawl found 142 distinct descriptions, all candidates reachable by internal links, no missing static references and no broken internal page links among the paths checked. The CI test parses the JSON-LD and checks local noindex policy as well. These checks establish local consistency only.

Each model page includes a default calculation or algorithm outcome computed by the same model as the interactive tool. Each model also has an input-specific practice question based on its actual control range, choices or text fixture. Each template has a distinct drafting guide and question. The additional model names map to the classroom tasks in the original brief. They remain editorial hypotheses with no measured volumes. Evaluate query overlap between the simple two-resistor calculator and the new multi-branch circuit tool before indexing. Keep institutional and commercial claims out of the public catalog until the underlying workflows have been validated.

## Screening update and next measurement

The repeat exact-name search produced no conclusive clearance for StudyQuire. The earlier RDAP observation above is historical. An available registration, exclusive brand rights and spoken recognition remain unverified. Retain the working name during testing. Screen phonetic alternatives in the intended jurisdictions before public use.

The [query registry](seo-registry.json) includes the secondary IEEE query under additionalQueries. The primary URL inventory deliberately has one row per candidate. The [US citation estimate](https://www.kwstrends.com/keywords/us/citation-generator) is a third-party twelve-month average, with its own update on 27 October 2026. This review found no reliable equivalent for the lab report template, rubric maker or assignment checker. The map leaves missing metrics blank. No operator search data or conversion rates were supplied.

Use the indexed page as the unit of attribution after public release approval. Review country, device and query groups separately each academic term. Compare search clicks with consented, aggregate tool use. Collect no report contents, grades or search strings from private sessions. Review overlap before expanding to a new URL. Treat an unsupported query as a research lead, never as a reason to claim a feature.
