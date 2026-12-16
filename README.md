# StudyQuire

Run a numerical experiment, move the figure and observations into a report, check the assignment requirements and return a marked revision to the student. This repository contains the Django application and the client for that workflow. There are 87 model pages, 19 guided templates and 12 standalone tool pages. The original repository name is AcadSphere. StudyQuire is a provisional name pending trademark, domain and pronunciation review.

**Release status — internal evaluation only.** Use synthetic data. Commercial release, real student records, live purchases and search indexing remain on hold. See the [owner checklist](docs/owner-launch.md), [release review](docs/release.md) and the [27-section acceptance matrix](docs/acceptance.md) for the differences between the working implementation and the requested product.

![Projectile motion model with parameters, results and plot](docs/screenshots/motion.webp)

## Try the application locally

Use Linux, Python 3.12, Node 24 and npm. SQLite and file email work without cloud credentials. Conversions use Unix resource controls. Choose an isolated database for all tests. The scanned PDF path uses PDFium and libtesseract5. Install libseccomp2, libtesseract5, tesseract-ocr-eng and fonts-dejavu-core for the English fixture. The Debian image also installs tesseract-ocr-hin, tesseract-ocr-mar, tesseract-ocr-fra, tesseract-ocr-spa, tesseract-ocr-deu and fonts-lohit-deva. The container test renders and recognizes synthetic pages without network access. The ClamD integration test requires clamav-daemon. Review [scanner isolation and setup](SECURITY.md#upload-screening) before importing any untrusted content.

```bash
git clone --branch build/integrated-workspace https://github.com/msrajput08/AcadSphere.git
cd AcadSphere
npm ci
npm run build
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py sample_class
python manage.py runserver 127.0.0.1:8000 --noreload
```

Open [the local site](http://127.0.0.1:8000/). The optional sample command creates a new group of three adult demo accounts. It prints a different random password for each one on the local terminal. Keep the output private. Use separate browser profiles for each role. The student has a report returned for revision, the teacher has a roster and a rubric, and the researcher has a source collection. To test registration from scratch, use a synthetic address at /account/ and open its confirmation link from the newest file in outbox. Keep outbox out of version control.

- [Experiment](http://127.0.0.1:8000/simulations/projectile-motion/) with 20 m/s and 45°. Record a trial and choose **Add to report**. Label conclusions as simulated results.
- [Write](http://127.0.0.1:8000/tools/academic-report-maker/) with a figure, table and equation. Try **Check work** with marked section headings. Review the flagged evidence and export an editable DOCX.
- [Review a class](http://127.0.0.1:8000/classes/) in the sample accounts. Open the student report, explain the effect of drag, save and resubmit. Return as the teacher to score the revision.
- [Manage references](http://127.0.0.1:8000/tools/citation-generator/) from supplied fields, a DOI or pasted BibTeX/RIS. Verify all metadata before using it.

The old dependency-free Node server serves the original standalone tools only. Its calculation functions and regression tests are retained. Use Django for the integrated workspace.

## Reproduce the checks

Run the following from a second terminal in the repository while the local server is running. The browser tests create disposable records and exercise file email, so never point them at a shared or production database. Each command uses the same Python environment.

```bash
source .venv/bin/activate
npm test
npm audit --audit-level=high
python -m pip check
python manage.py makemigrations --check
python manage.py test
python -m pip install playwright
python -m playwright install --with-deps chromium firefox webkit
python tests/browser.py
python tests/quota_window.py 4
python tests/peer_group.py
python tests/audit.py
python tests/quota_window.py 8
PEERS=8 python tests/peer_group.py
python tests/catalog.py
python tests/classroom.py
python tests/sample.py
python tests/diagrams.py
python tests/staff.py
python tests/quota_window.py 10
python tests/live.py
python tests/authoring.py
python tests/advanced.py
python tests/coach.py
python tests/tour.py
python tests/cross_browser.py
python tests/quota_window.py 2
python tests/benefits.py
python tests/quota_window.py 1
python tests/history.py
python tests/mobile.py
python tests/scanner.py
python tests/supply_chain.py
python tests/traceability.py
python tests/concurrency.py
```

**Offline classroom** — open Simulations and choose Download offline labs. The build also creates a standalone `classroom.html` and CI attaches it under `offline-classroom`. Open the file locally in a modern browser with JavaScript enabled. Try the 87 experiments and print observations before closing. Never enter personal information. School users do not need accounts for this file.

**Optional sign-in** — see the [GitHub setup and isolated test](docs/deployment.md#optional-github-sign-in). Standard email sign-in and the rest of the test suite work without these credentials.

For desktop rendering checks, run `python tests/office.py` after the browser and authoring tests in the same fresh local QA directory with LibreOffice, pdftotext and pdftoppm installed. Use only the generated synthetic fixtures. The script verifies text and page counts in three documents and a presentation. Set DJANGO_PYTHON to the interpreter with the project dependencies if it differs from the test interpreter. Keep desktop rendering outside the web service. See [export evidence](docs/release.md#desktop-rendering).

CI uses PostgreSQL 17, attaches the public browser audit, builds the container, restores synthetic records and checks the image using the restored database. Local browser captures and exported fixtures are in the ignored qa-output directory. The [workflow](.github/workflows/ci.yml) builds and tests without deploying. The [run list](https://github.com/msrajput08/AcadSphere/actions/workflows/ci.yml) shows results by revision.

## Project guide

| Area | Contents |
|---|---|
| [Acceptance matrix](docs/acceptance.md) | Source locations, tests, limits and decisions through section 27 |
| [Deployment options](docs/deployment.md) | Zero-spend evaluation, provider trade-offs and sandbox setup |
| [Offline product walkthrough](docs/pitch.html) | Open docs/pitch.html in a local browser with the repository files to navigate six scenes or print them all |
| [Evidence and limitations](docs/release.md) | Tested workflows, browser measurements, manual review, remaining gaps and release verdict |
| [Screenshots](docs/screenshots) | Home, report, checker, teacher, workspace, chemistry and responsive views |
| [Operations](docs/operations.md) | Architecture, schema, HTTP interface, environments, rollback, recovery and cost assumptions |
| [Security](SECURITY.md) | Safeguards, responsible reporting, data handling and unresolved risks |
| [Search and competitors](docs/seo-research.md) | Brand screening, demand estimates, design comparisons, acquisition and launch checks |
| [Page map](docs/page-map.csv) and [registry](docs/seo-registry.json) | Candidate public URLs, intent, metadata and research gaps |
| [Evaluation guide](docs/evaluation.md) | Audience positioning, pricing hypotheses, product walk-through and internal outreach drafts |
| [Dependency inventory](docs/dependencies.csv) | Package metadata for review before redistribution |
| [Contribution guidelines](CONTRIBUTING.md) | Test discipline and adding a tool |

The Python application is in academy and siteconfig. Frontend source is in web. Build outputs in static/dist are generated. API operations use same-origin CSRF-protected sessions. PostgreSQL is required outside local mode. No live credentials belong in Git.
