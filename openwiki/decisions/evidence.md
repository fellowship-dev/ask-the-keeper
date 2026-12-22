# Keep proof separate from publication

A customer needs a safe next step. An author needs history and evidence, which may include internal context. Publishing both together exposes private material through search, APIs and screenshots.

Keep three boundaries.

- This public repository describes the software and ships fictional examples.
- A tenant owns a private decision history, recording sources, support cases, editorial notes, review queue and test results. The offline checker reads a local index. No tenant wiki is provisioned by the Worker.
- A tenant publishes selected answers. Article keywords, uploaded public media and published article bodies are public. A private draft can still refer to a public file.

## Team access today

Open /studio directly. Use [Google sign-in](../../docs/setup.md#google-sign-in) or the installation’s editor key. The first configured Google address owns [invitations](../../docs/setup.md#invite-an-editor). Editors can approve a draft-only agent with OAuth. The separate /mcp agent key can read drafts and analytics and write drafts. It cannot publish. See [connection instructions](../../docs/setup.md#bring-your-own-agent). Neither key identifies individual colleagues. Do not distribute the owner's key to colleagues. Use a controlled agent connection operated by a designated editor. For read-only suggestions use the [public integration](../reference/suggestions.md).

## Proposed access model

Keep anonymous reading and simple owner setup. Extend the exact Google address list with separate author, reviewer and owner permissions. A verified email domain can restrict eligibility. It cannot confer publication authority by itself. Record actor, tenant, action and revision. Test revocation, an unauthorized second tenant and a draft-only author before enabling shared access. Preserve the owner recovery path.
