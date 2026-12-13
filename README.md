# Academic productivity workspace (working repository)

AcadSphere is the repository identifier, not a cleared commercial brand. Existing academic products use the name. See docs/seo-research.md.

## Implemented code in this commit
Five standalone browser tools: academic Markdown report maker, ideal projectile simulator, Ohm's law calculator, explicit heading and word-count checker, teacher-entered rubric score calculator. Results transfer through sessionStorage to the report editor and the checker. No external APIs or mandatory AI. Nothing is sent to a server by the tool code.

Run Node 22+:
```
node tests/core.test.mjs
node server.mjs
```
Open http://localhost:8080 . The server is for local development only. No dependencies.

Core numerical and validation assertions were executed against the same source functions in the authoring environment; browser and Node execution still require verification. See Actions for actual CI results. This is incomplete implementation work, not an MVP delivery or a production-ready product.

## Not complete
Full rich document editor, DOCX/PDF/PPTX imports/exports, templates, citations, complete simulation library, student/teacher accounts, persistence, assignments, collaboration, billing, moderation, production privacy/security, accessibility testing, deployment, full market research, brand clearance, commercial launch assets and SEO indexing. Do not advertise these capabilities or enable live payments until implemented and independently verified. The local HTTP server binds only to loopback.
