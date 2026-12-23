# Working in Ask the Keeper

Start at [the index](index.md). Read the owning guide and decision before editing. This wiki and the repository are public. Use the fictional ferry for examples. Keep tenant details, attachments, transcripts, customer questions, private tags and commercial plans in the tenant's private storage. Never send them to public CI, issues or PRs.

Trace reader changes through public/reader.js and src/pages.js. Both use public/format.js. Search lives in public/search.js. Check src/worker.js for access boundaries, src/team.js for membership and roles, src/app.js for the role gate, src/store.js for published and draft separation, the change history, checks and the due rule, and src/mcp.js for tool schemas. Update docs/setup.md for configuration and docs/agent-install.md for installation. Link those pages instead of copying setup steps.

Run npm test with Node 24 in a disposable development environment. For UI changes run the isolated browser checks in .github/workflows/check.yml. Inspect both widths, exercise missing data and include a failing example for each guard. Use the [author skill](../.agents/skills/support-guide/SKILL.md) for article work. Record decisions with context, consequences and a superseding link if changed. Update the index with new pages. Keep proposed behavior visibly separate from shipped capabilities.
