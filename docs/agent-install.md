# Install with a coding agent

The finish line is a real guide the owner can update and a customer can read signed out. Report installation and publication separately. Start a timer now. Keep account setup, infrastructure and editorial time separate.

## Choose the destination

1. Use the owner's authorized development environment. Clone https://github.com/fellowship-dev/ask-the-keeper.git into a fresh folder unless already in that checkout. Record the revision. Read [setup](setup.md) and inspect wrangler.jsonc and package.json. Use Node.js 22.19 or newer, run `npm install`, then `npm test`.
2. Check the active Cloudflare identity with `npx wrangler whoami`. If needed, use `npx wrangler login` with the owner completing browser authorization. Resolve an ambiguous account with the owner. Confirm Workers Free in the dashboard if free-only was requested. Avoid paid upgrades and external services. If deployment access is unavailable, offer [the browser deployment](setup.md#your-first-answer) or a local rehearsal. Mark the live install incomplete.
3. Resolve the public site name, the language or languages (English, Spanish, [German](setup.md#german)) and one approved public answer from the request. Ask once for anything missing. Never publish a private conversation or infer business terms. If no answer is ready, finish the infrastructure first.

## Deploy a fresh site

- Check for an existing installation before creating resources. For a fresh install choose unique Worker and D1 names using a short random suffix. In wrangler.jsonc set name, d1_databases[0].database_name, SITE_NAME, DESCRIPTION and LOCALE. For German or more than one language set LANGUAGES too, such as `de` or `en,es`, the default first. Keep binding DB. Use the owner's account explicitly if several are available. Never connect an unrelated database.
- Generate an independent random 32-byte hex EDITOR_TOKEN in owner-controlled secret storage. A different AGENT_TOKEN is optional: for a job, the owner can create [a named key](setup.md#a-key-for-each-job) in Studio. For [Google access](setup.md#google-sign-in), preserve a dedicated OAUTH_KV namespace and configure the approved owner address. The owner must be able to retrieve the editor key after you leave. Never send credentials through chat, source, logs, screenshots or command arguments.
- Run `npm run deploy` and follow D1 provisioning prompts. Confirm the new binding and preserve its database ID in the owner's configuration. If automatic provisioning is unavailable, create the named database with `npx wrangler d1 create <database-name>`, set database_id from the result and retry. Check for a partially created database before retrying.
- Set each Worker secret through the Cloudflare dashboard or pipe it from the approved secret manager directly into `npx wrangler secret put EDITOR_TOKEN` and optionally `npx wrangler secret put AGENT_TOKEN`. Disable shell tracing. If the owner must enter a key, use the dashboard directly. Local .dev.vars never configures production.
- For an existing install, preserve names, binding, keys and content. Follow [Get a new version](setup.md#get-a-new-version), its backup included, for an authorized upgrade. Skip provisioning and key creation on a resumed installation. Never run test/walk.mjs on a live site.

## Author and test the answer

Follow the [support-guide skill](../.agents/skills/support-guide/SKILL.md) before calling an article ready. Confirm that a fresh reader can solve the task or reach the correct safe handoff. A working URL is a separate check.

## Publish the first answer

Open the deployed root and /studio. Check that /api/public returns the intended site as JSON. An empty catalog is normal. If MCP was requested, follow the [connection guide](setup.md#bring-your-own-agent), check tools/list and reuse the reviewed draft or save it once if missing. Otherwise help the owner paste the question and answer into Studio. Keep the first sentence useful on its own.

The owner signs in with Google or the editor key, reviews everything including public keywords, and chooses **Review & publish** and **Publish**. Wait for Studio to verify the article. Use **Copy link**. If approval is pending, report the Studio URL and stop before publication.

## Verify a link

In the checkout with dependencies installed, run the following using the actual copied URL. The address of a translation works too.

```sh
./node_modules/.bin/playwright install chromium --only-shell
node scripts/verify-link.mjs https://YOUR-WORKER/a/YOUR-SLUG
```

If Chromium is unavailable, use a fresh signed-out browser with /api/events blocked before navigation. Open the link directly, check the expected title and answer, reload and find it again from the homepage. A login wall, empty shell or mismatched answer fails the check.

Return the public guide link, Studio URL, selected account label, Worker and database names, source revision, secret storage location without values, MCP status, checks performed and elapsed times. Report any remaining blocker precisely. Never present a local rehearsal as a production deployment.
