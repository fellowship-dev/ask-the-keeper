# Fellowship Help

Turn a support reply into a link anyone can open. Keep your inbox, use your own agent to draft answers, and review each guide before it goes live.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fellowship-dev/fellowship-help)

![A fictional ferry operator's help center with nine guides grouped by topic](docs/desktop-home.jpg)

[See a misspelled search on mobile](docs/mobile-suggestions.jpg) · [See the publishing review](docs/desktop-preview.jpg)

## Your first answer

1. Deploy to your own Cloudflare account. Use one Worker and a new D1 database per site. Choose a unique Worker and database name if you already have a site. Keep the DB binding. Set SITE_NAME, DESCRIPTION and LOCALE (en or es) in wrangler.jsonc.
2. Generate two independent random keys in a password manager (at least 32 characters each). Set EDITOR_TOKEN and AGENT_TOKEN as Worker secrets in the deploy form or under Settings → Variables and Secrets. Leave AGENT_TOKEN unset to disable agents. Never put keys into source, article text or a URL.
3. Open /studio with the editor key. Write a question customers already ask. Put the short answer first, then steps and an example. Add terms customers use. Everything in a published guide, including search terms, is public.
4. Save the draft and select **Review & publish**. After publishing, Studio verifies the public URL and published data without credentials. Copy the link and try it in a private window. Later edits stay private until you publish again. Unpublishing removes the public entry on the next load. Previously downloaded copies may remain.

The screenshots use fictional test data. Each installation starts empty. This is a small help center for one trusted editorial team. Anyone with the editor key can publish any article. There are no individual accounts, private reader groups or ticket inboxes.

## Bring your own agent

Connect a client supporting Streamable HTTP and custom bearer headers to https://YOUR-WORKER/mcp. Supply AGENT_TOKEN from your client's secret storage as an Authorization bearer token. Only connect a trusted agent. It can read and replace every draft. It cannot publish.

> Search for how to change a sailing. If no guide covers it, ask me for the approved policy and save a draft for review. Never invent a fee.

- **search** takes a query and returns up to five published answers with links.
- **list_drafts** returns every draft including IDs and versions.
- **save_draft** takes title, body, category and keywords. Pass both id and version for a complete replacement. Read again on a conflict. Omitted category or keywords become empty.

An agent can record an unanswered question as a draft with the missing information in its body. Expert assignment and notifications are still manual. Content supports paragraphs, level-two headings, bullets, bold, inline code and links.

## Run it by hand

Use Node 24. No model, vector store or third-party runtime service is required.

```sh
npm install
npm test
# For a fresh checkout only
(umask 077; set -C; printf 'EDITOR_TOKEN=%s\nAGENT_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .dev.vars)
npm run dev
```

For CLI deployment, authenticate with Wrangler, check your selected account, run `npm run deploy` and follow D1 provisioning prompts. Set separate production secrets using `npx wrangler secret put EDITOR_TOKEN` and optionally `npx wrangler secret put AGENT_TOKEN`. Local data and secrets stay local. Keep the resulting database ID in your deployment configuration. See [D1 setup](https://developers.cloudflare.com/d1/get-started/) and [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

Before upgrading, export D1 to protected storage with `npx wrangler d1 export fellowship-help --remote --output=backup.sql` using your actual database name and a fresh filename. Verify the export in a separate database. Preserve the binding on redeploy. Keep the prior Worker version for rollback. Rolling back code does not roll back data.

## How search works

The browser downloads all published answers once per page load. Suggestions update as you type. Titles, keywords and categories support prefixes, accent folding and typo matching. Helpful votes adjust the order within relevance bands on subsequent loads. Search text stays in the browser. Feedback uses a random 90-day cookie and stores one editable vote per browser identifier per article. Clearing cookies can allow repeat votes.

For small libraries only. Catalog requests read published articles and aggregate their votes. MCP search also ranks on the Worker. Measure CPU, D1 reads, writes and transfer with your library before relying on the free allowance. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## Contributing

Run the [browser workflow](.github/workflows/check.yml) against an isolated local database. It publishes fictional guides and exercises both desktop and mobile. See [the release checklist](docs/release.md). MIT licensed.
