# Keep proof separate from publication

A customer needs a safe next step. An author needs history and evidence, which may include internal context. Publishing both together exposes private material through search, APIs and screenshots.

Keep three boundaries.

- This public repository describes the software and ships fictional examples.
- A tenant owns a private decision history, recording sources, support cases, editorial notes, review queue and test results. The offline checker reads a local index. No tenant wiki is provisioned by the Worker.
- A tenant publishes selected answers. Article keywords, uploaded public media and published article bodies are public. A private draft can still refer to a public file.

## Team access today

Open /studio directly. Use [Google sign-in](../../docs/setup.md#google-sign-in) or the installation’s editor key. The first configured Google address owns [invitations and roles](../../docs/setup.md#invite-your-team). A reviewer saves drafts, publishes, unpublishes and changes branding. A writer saves drafts and records checks, and the Worker answers 403 for the rest. Every configured address is a reviewer. Either role can approve an agent with OAuth. It saves drafts and records [checks](../guides/check.md). The separate /mcp agent key can read drafts and analytics, write drafts, record checks and add pictures, which are on the web at once. The owner can give each unattended job [a named key](../../docs/setup.md#a-key-for-each-job) with the same power, or one that only reports changed sources. None of them can publish a guide. See [connection instructions](../../docs/setup.md#bring-your-own-agent). A guide can name [the sources it rests on](../guides/sources.md). They stay private. Each save, publish, unpublish and check is [recorded](../../docs/setup.md#who-changed-an-article-and-why) with the person, the agent's client name, its reason and its sources. No key identifies individual colleagues, so their changes are recorded as `editor-key` or `agent-key`, the latter with the name of a named key. Do not distribute the owner's key to colleagues. Use a controlled agent connection operated by a designated member. For read-only suggestions use the [public integration](../reference/suggestions.md).

## Proposed access model

Keep anonymous reading and simple owner setup. Writer and reviewer roles and the change history above are shipped. Still proposed: a verified email domain can restrict eligibility. It cannot confer publication authority by itself. Record the tenant with each change. Test revocation and an unauthorized second tenant before enabling shared access. Preserve the owner recovery path.
