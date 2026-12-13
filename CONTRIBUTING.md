# Working on StudyQuire

Start from the latest reviewed branch. Use a separate feature branch and a focused pull request. Keep user files, keys, session cookies and mail captures outside Git. Redact personal identifiers from screenshots.

Build first with `npm ci && npm run build`. Install the Python requirements and run the tests in [the README](README.md). Use Black on Python and Prettier on JS/CSS. Add migrations for schema changes. Use an ephemeral PostgreSQL database to check locking and access control.

For a new tool, document its audience, single canonical URL, input limits, example, assumptions, keyboard path, textual result and exported format. Add at least one known numerical case, invalid-input case and workflow test. Update the registry, regenerate `python inventory.py`, review the diff and link related tools. Keep the automated checks and existing public routes intact.

An unverified capability stays out of marketing copy. Recheck licenses, policy implications and cost for each external service. Report security issues privately as described in SECURITY.md.
