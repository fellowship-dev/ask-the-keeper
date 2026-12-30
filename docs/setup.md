# Set up your help center

[Install with an agent](agent-install.md) · [Back to the overview](../README.md)

## Try Cove Ferry locally

From a checkout with Node.js 22.19 or newer and npm, run `npm run demo`. The first run downloads dependencies. It uses port 8787; choose another with `npm run demo -- --port 8788`. Wait for **Cove Ferry is ready** and use the addresses it prints. You can try all nine guides without a Cloudflare account.

1. Open the **Reader** address in a private window. Search for **sailng**, typo included, and open **How do I change my sailing?** The cutoff is 30 minutes.
2. Open the **Studio** address in a second window. Paste the editor key `cove-ferry-demo-only-never-use-live` into **Editor key** and select **Sign in**. Studio keeps the key in memory only. Enter it again after you reload or close the page.
3. In **Articles**, open the same guide. Change 30 minutes to 45 and select **Save draft**. Reload the reader. It should still say 30.
4. In Studio, choose **Review & publish**, check the new cutoff and select **Publish**. Reload the same reader link. It should now say 45.
5. In **Articles**, open **Can I bring a bicycle?** An agent saved this draft through MCP with the demo’s agent key. Under the editor, read **Draft saved by the agent key**, its reason and its sources. Open **History** for every change. Choose **Review & publish** to see the reason first, above what changes and the article.
6. Wait a minute and select **Reload** above the question in Studio, not the browser’s reload, which signs you out. The demo sets REVIEW_DAYS to one minute, so each guide shows **Check due** a minute after its last publish or check. Open one, choose **Still correct**, enter a reason and select **Record check**. The mark returns a minute later.
7. Copy the `curl` line from the terminal into a second terminal. It calls the `search` tool at `/mcp` on the same address with the agent key `cove-ferry-agent-demo-never-use-live`. [Bring your own agent](#bring-your-own-agent) explains the request.

The demo has no Google sign-in. **Team**, writers and agents connected by sign-in do not appear in it. They need [Google sign-in](#google-sign-in) on your own installation. **Settings → Connect an agent** offers [keys for jobs](#a-key-for-each-job) there.

To see [several languages](#offer-more-than-one-language), run `npm run demo -- --languages` instead. The same nine English guides are there, four of them also in Spanish and two in German, at the addresses the terminal prints. In Studio, **Can my dog travel with me?** has a Spanish translation that is **Behind** and no German one, and the agent’s `list_behind` tool lists both. Studio follows your browser’s language there. Change it under **Settings**.

The demo binds to your computer’s loopback address and uses temporary local storage. Press Ctrl+C to stop. Each run starts fresh. Keep the demo private to your machine and use fictional data. For your own installation, generate fresh keys and start with an empty database.

## Your first answer

1. [Deploy to your own Cloudflare account](https://deploy.workers.cloudflare.com/?url=https://github.com/fellowship-dev/ask-the-keeper). Use one Worker, a new D1 database and a new KV namespace per site. Choose a unique Worker and database name if you already have a site. Keep the DB binding. Set SITE_NAME, DESCRIPTION and LOCALE (en or es) in wrangler.jsonc. For German, or for guides in more than one language, see [Offer more than one language](#offer-more-than-one-language).
2. Generate two independent random keys in a password manager (at least 32 characters each). Set EDITOR_TOKEN and AGENT_TOKEN as Worker secrets in the deploy form or under Settings → Variables and Secrets. You can leave AGENT_TOKEN unset: the owner can create [a key for each job](#a-key-for-each-job) in Studio. Never put keys into source, article text or a URL.
3. Open /studio with Google if configured, otherwise paste EDITOR_TOKEN into **Editor key**. Write a question customers already ask. Put the short answer first, then steps and an example. Add terms customers use. Everything in a published guide, including search terms, is public.
4. Save the draft and select **Review & publish**. After publishing, Studio verifies the public URL and published data without credentials. Copy the link and try it in a private window. While other drafts wait, **Next draft** appears there and says how many guides are left. It goes down the list from the guide you published, so a draft you leave for later comes back last. One that somebody else published meanwhile is passed over. For an automated signed-out check, see [Verify a link](agent-install.md#verify-a-link). Later edits stay private until you publish again. Unpublishing removes the public entry on the next load. Previously downloaded copies may remain.

The screenshots use fictional test data. Each installation starts empty. This is a small help center for one trusted editorial team. Anyone with the editor key can publish any article. There are no private reader groups or ticket inboxes.

## Google sign-in

1. Set PUBLIC_ORIGIN to the canonical HTTPS origin without a trailing slash. Bind a dedicated KV namespace as OAUTH_KV for client registrations and grants. Keep nodejs_compat enabled. Reserve one Worker, D1 database and KV namespace per installation.
2. Create a [Google web client](https://console.cloud.google.com/auth/clients). Register exactly `https://YOUR-WORKER/api/auth/callback/google`. For a Workspace team choose Internal if available. Otherwise add the intended test users while testing.
3. Set Worker secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BETTER_AUTH_SECRET (a fresh independent 32-byte random value) and EDITOR_EMAILS (comma-separated exact Google addresses). Use the dashboard or your secret manager. Keep the owner recovery key. The button appears on the canonical /studio only when all bindings are present.
4. Put the owner first in EDITOR_EMAILS. Only this address can manage invitations and roles. Every configured address is a reviewer and must be removed through configuration. Choose **Continue with Google**. Studio sessions last eight hours. Signing out of Studio leaves previously approved agents connected. Shared API keys and [the keys of jobs](#a-key-for-each-job) remain independent. Keep them private and rotate them separately.

<a id="invite-an-editor"></a>

## Invite your team

| Role | Save drafts | Record a check | Publish and unpublish | Change branding | Connect an agent |
| --- | --- | --- | --- | --- | --- |
| Reviewer | Yes | Yes | Yes | Yes | Yes, for drafts and checks |
| Writer | Yes | Yes | No | No | Yes, for drafts and checks |

The Worker enforces the role on every request. A writer sees no **Publish**, **Unpublish**, **Send back**, **Delete draft**, **Branding** or **Matches the original** control and gets a 403 for those actions. When the role changes from reviewer to writer while Studio is open, the controls follow at the first refused action and the text in the editor stays. EDITOR_TOKEN acts as a reviewer.

**Team** appears only for the owner signed in with Google, and so do [the keys of jobs](#a-key-for-each-job) on an installation with Google sign-in. A key sign-in and the local demo have no **Team**, so finish [Google sign-in](#google-sign-in) first.

1. In **Team**, enter the colleague’s Google email, pick **Reviewer** or **Writer** and choose **Create invitation**. Reviewer is the default. The owner can change the role later from the same list. It applies from the member’s next request.
2. Select **Copy link** to share privately or **Open email draft** and send from your mail app. Studio never sends mail automatically. Invitations expire in seven days.
3. The recipient opens the link, signs in with that exact Google account and selects **Accept invitation**. An internal Google client only admits accounts from the organization.
4. Return to **Team** to see accepted members and their roles. **Cancel invitation** invalidates a pending link. **Remove access** blocks subsequent Studio and MCP requests. A fresh invitation requires new agent authorization. Shared credentials and previously downloaded data remain separate.

## Bring your own agent

When signed in with Google, choose **Settings → Connect an agent → Copy MCP address**. Add `https://YOUR-WORKER/mcp` to a Streamable HTTP client that supports OAuth and dynamic registration. Omit custom headers. Start a connection. Signed out, you first meet the Studio sign-in card, which says an app wants to connect. Sign-in asks Google for the basic profile and email address (`openid`, `profile`, `email`) and the help center uses only the verified email address. The consent page then names the help center, your account and the app, lists what the app can and cannot do, and offers **Allow access** and **Cancel**. The app supplies its own name and nothing verifies it, so allow only the app you just opened. For an app that returns to another site, the page names that host before the choices. **Details** shows the full address the app returns to, the scope and, for an app on your own device, that any local app could be listening on that port. Ask for a list of tools. Expect search, usefulness_report, list_drafts, save_draft, list_due, list_behind, record_check, list_sources and record_source. Reconnect after 30 days at the latest. Disconnecting in the app ends a connection sooner only if the app gives up its token. To end one from the help center, open **Settings → Connect an agent**. **Connected agents** lists the apps you approved, and for the owner those of everyone on the team, with the day each was approved and the day it ends. **End connection** stops that app at once and leaves the others connected. Approving the same app again replaces its earlier connection. Removing a member in **Team** ends all of that member’s connections. A client name alone does not prove who operates it. An agent connected by a writer or a reviewer saves drafts and records checks. It never publishes.

### A key for each job

A job that runs with nobody at a browser, such as a workflow on GitHub, connects with a key. Give each job its own:

1. Open **Settings → Connect an agent**. Under **Keys for unattended jobs** enter the name of the job, such as `GitHub source check`. The owner signed in with Google sees this part. Without Google sign-in it is there for whoever signed in to Studio with the editor key.
2. Choose what the key can do:
   - **Report changed sources only** can call list_sources and record_source, and nothing else. It sees the names and revisions of your sources, also of one only a draft names, and the published guides that name them. It sees no person, no reason and no unpublished title. It can make a guide due, or settle one by recording the revision that guide follows. With [NOTICE_URL](#tell-reviewers-when-something-waits) set, a change it records can post to your team's channel, with a reason of up to 300 characters that whoever holds the key writes. Switching a revision back and forth repeats that. The message names the key, so you know which one to end. It is enough for [the source check](../openwiki/guides/sources.md#notice-a-change).
   - **All agent tools and pictures** can call every tool. It reads reports, reads and replaces every draft and records a check of any published article. It adds pictures, and each is on the web at your address at once, without a reviewer. It cannot publish a guide.
3. Choose **Create key** and then **Copy key**, and put it into the job's secret storage. Studio shows it only now. The help center stores a SHA-256 hash of it, which cannot be turned back into the key.

The list shows each key with its name, what it can do, who created it and when, and the day it was last used. **End key** stops that job at once and leaves the others alone. [History](#who-changed-an-article-and-why) names the key at each change, also after it has ended. Names are unique among the keys that work. To replace a key, end it and create one with the same name, or create one with another name first and end the old one when the job has the new one. A key has no end date, and it goes on when another address becomes the owner or EDITOR_TOKEN changes. After either, look through the list and end the keys you do not know. All keys together add at most 50 pictures a day.

AGENT_TOKEN is one more key, set on the Worker. It can do everything a key can, has no name in **History** and is not in the list. To stop it, change or remove the secret. Do not put the key of a job there: the Worker accepts no AGENT_TOKEN that starts with `keeper_`, and that key keeps only the power it was made with. If you go back to a version of the Worker from before named keys, they stop working until you return, and AGENT_TOKEN goes on.

Connect a client supporting Streamable HTTP and custom bearer headers to https://YOUR-WORKER/mcp and supply the key from your client's secret storage as an Authorization bearer token. Only connect a trusted agent. In the examples here and in the scripts AGENT_TOKEN stands for either kind of key.

Without an MCP client, send one JSON-RPC request per POST. Content-Type must be application/json. The reply is JSON. This calls the `search` tool:

```sh
curl -s https://YOUR-WORKER/mcp -H "Authorization: Bearer $AGENT_TOKEN" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search","arguments":{"query":"change my sailing"}}}'
```

Use `"method":"tools/list"` without `params` for the tool list. A tool’s result is JSON text under `result.content[0].text`.

> Search for how to change a sailing. If no guide covers it, ask me for the approved policy and save a draft for review. Never invent a fee.

- **usefulness_report** accepts an optional integer days from 1 through 90 (default 7). It returns daily totals in UTC, misses by topic, result opens, views, reads, copies and helpful votes by guide. Ask your agent “Which guides received negative votes this week, and which topics had unsuccessful searches?”
- **search** takes a query and returns up to five published answers with links.
- **list_drafts** returns every draft including IDs, versions and the latest change to the text under `change`. A draft a reviewer [sent back](#send-a-draft-back) has `sentBack` with the `person`, the `reason` and the `time`.
- **save_draft** takes title, body, category, keywords and a required `reason` of 1 to 300 characters. Add `sources` as up to 10 strings of at most 300 characters each, such as a decision ID or a link. For a new guide `slug` chooses its address, which never changes. Pass both id and version for a complete replacement. Read again on a conflict. Omitted category or keywords become empty. `relies` names [what the guide rests on](../openwiki/guides/sources.md), each source at the revision read.
- **list_due** returns the published articles that are [due](#check-published-articles), those with a changed source first, then the longest wait. Each has id, slug, title, the public `url`, the `published` time and the last check under `checked` with its person, agent, reason, sources and time, or null. A changed source is listed under `sourceChanges`.
- **record_check** takes the article id, a required `reason` of 1 to 300 characters and the same optional `sources`. It records that the published article was compared with the product and is still correct. It also accepts `relies`, and needs it when a source of the article changed. Use save_draft instead when the article is wrong.
- **list_sources** returns every source a guide names, its latest recorded revision and the guides that name it.
- **record_source** takes a source, its new revision and a required `reason`. It returns the guides that are now due because of it. It changes no guide.
- **list_behind** returns the translations to write on a site with [several languages](#translate-with-an-agent). On a site with one language it returns an empty list.
- Every tool but usefulness_report, list_sources and record_source also takes `lang`. A site with one language never needs it. A site with several requires it whenever a call names an article by `id`.

## Check published articles

A published article is **due** when the newer of its last publish and its last check is older than REVIEW_DAYS days, or when [a source it names](../openwiki/guides/sources.md) has changed since. REVIEW_DAYS is a Worker variable in wrangler.jsonc. It defaults to 90. A fraction works: 0.5 is twelve hours, and the local demo uses one minute to let you watch an article come due. A missing, negative or non-numeric value also means 90. Set it to 0 to turn the interval off. Then only a changed source makes an article due. After an upgrade, every article published longer ago than the interval is due. A database first created while main was at commit d7cdf83 has an older history table and answers every check with "The check was not recorded. Try again." Delete a local database and start again.

A check records that a person or an agent compared the published article with the real product and found it still correct. It needs a reason of 1 to 300 characters and takes the same optional sources as save_draft. It changes no text and no version, and readers see nothing of it. Only a published article can be checked. Publishing again also restarts the interval. A changed source is settled by a check, or by publishing a draft that names its new revision.

In Studio a due article carries **Check due** in **Articles** and beside its status. If a source changed, its name and the reason appear below. Open it, compare it with the product and choose **Still correct**. Enter the reason, add sources one per line and choose **Record check**. Writers and reviewers can both do this. When the article is wrong, edit and publish it instead. If a source had changed, choose **Still correct** after that as well: an edit in Studio does not say which revision it follows. Studio says so after publishing. Above the list, **Draft**, **Check due** and on a site with several languages **Behind** say how many guides wait for someone. Select one to see only those, and again to see all. The search above it also reads the text and the search terms of each guide, without accents, capitals or the addresses of links. Every word you type has to be in the guide, in any place and as a whole word or a part of one. Guides with all of them in the title come first, then those with the rest in the topic or product, then the others. To let your own agent do the comparison, follow [the periodic check guide](../openwiki/guides/check.md). To have it also propose drafts when a change merges, see [Keep the help center current](../openwiki/guides/keep-current.md). The help center has no scheduler, never signs in to your product and says nothing when the interval alone makes an article due.

## Tell reviewers when something waits

Set NOTICE_URL to the address of an incoming webhook, in Slack for example, and the help center posts one message when something starts to wait for a person:

- An agent or a writer saves the first draft of an article since it was created, published, unpublished or [sent back](#send-a-draft-back). The message has the title, the agent's reason and a link to Studio. Later edits of that draft send nothing, whoever saves them, and neither do a reviewer's own drafts in Studio.
- [A changed source](../openwiki/guides/sources.md) makes articles due that no changed source had made due before, also when their interval had already passed. The message has their titles, the source and what changed. Several changed sources send a message each.

When [the key of a job](#a-key-for-each-job) caused it, the message also has the name of the key.

The address lets anyone post to your channel, so store it as a secret: `npx wrangler secret put NOTICE_URL`. It must start with `https://` and accept the JSON body of a Slack incoming webhook, `{"text":"…"}`. Everyone in that channel, and the service that runs it, can read the titles of unpublished drafts, reasons and the names of changed sources. If a message fails, the draft is saved all the same, nothing is sent again and the Worker's log has the answer's status or the kind of error. Without NOTICE_URL nothing is sent.

## Send a draft back

A reviewer who does not want to publish a draft as it is can say why. Open the guide, choose **Review & publish** and then **Send back**, next to **Publish**. Give a reason of 1 to 300 characters. If the call fails, the open form keeps what you typed, also when somebody else changed the draft, so you can copy it. Close the form and open it again, and your text is still there until Studio has read a newer version of the draft or you sign out.

- The draft and its text stay, and readers see no change. The guide reads **Sent back**, with the reason under its status and in **History**. It no longer counts under **Draft** or as a next draft. Select **Sent back** above the list to see these guides.
- Agents read the reason with `list_drafts`, `list_due` and `list_behind`. An agent that saves the same text again is refused and gets the reason. It can save the same translation once that follows a newer version of its original.
- The next save makes it an ordinary draft again. Publishing, unpublishing or going back to the published text ends it too.
- To correct the reason, send the draft back again. The newest reason counts and **History** keeps both.
- A text you unpublished cannot be sent back until someone saves it again.

Only a reviewer in Studio can send a draft back. The request is `{"action":"sendBack","id":ID,"version":VERSION,"reason":"..."}` to `POST /api/manage`, and a draft that changed meanwhile gives a 409.

## Who changed an article and why

Every save, publish, unpublish and check adds a history entry with the resulting version, the action, the person, the time and for an agent its client name, reason and sources. The person is the signed-in Google address, `editor-key` for EDITOR_TOKEN or `agent-key` for AGENT_TOKEN and for [the key of a job](#a-key-for-each-job), which also has its name where an app has its client name. Studio shows these as **the editor key**, **the agent key** and, for a job, **the key “GitHub source check”**. Only an agent approved through Google sign-in has a person’s address with a client name. An entry either key made before this distinction reads `key`, and Studio shows it as **an access key**. An agent approved before this feature has no stored client name until it reconnects. A publish also stores the published text. A reviewer turns down a proposed guide with **Delete draft**, which removes the draft and its history for good and frees its address. A revision an agent recorded for one of its sources stays, with the person and the reason. **Delete draft** is offered only while the guide was never published. A guide readers have seen can be unpublished and keeps its history. To go back to a published text, open **History** and select **Use this text** at that entry: the text comes into the editor, and nothing changes for readers until someone saves and publishes it. Saving the text readers already see drops the waiting draft: nothing is left to publish, and translations stay as current as they were. An older text goes back to the revisions its sources had when it was published, so after publishing it the guide is due if one of them has changed since. A source that only one of the two texts names counts as changed, and so do all the guide still names for a text published before this version of Keeper. One check settles it. Compare the text with the product in any case. A translation offers only the texts that follow the same version of its original as its draft. Studio shows the latest change under the open article. Before **Publish**, the review lists the latest 10 changes since the published version, or since creation for an unpublished article, so an agent’s reason and sources stay visible after a later edit. Open **History** for the latest 50 entries and the latest 50 published texts, newest first, in place of that latest change. Members can read the same list from `GET /api/manage?history=ARTICLE_ID`. Reasons and sources stay private and are never part of the public article. Changes made before this feature have no entry.

An agent can record an unanswered question as a draft with the missing information in its body. Assigning an expert is still manual. Content supports paragraphs, level-two headings, bullets, bold, inline code and links.

## Run it by hand

Use Node.js 22.19 or newer. CI runs Node 24 and the unit tests on 22.19. No model, vector store or third-party runtime service is required.

```sh
npm install
npm test
# For a fresh checkout only
(umask 077; set -C; printf 'EDITOR_TOKEN=%s\nAGENT_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .dev.vars)
npm run dev
```

Wait for **Ready on** in the terminal. Open `/studio` at the address it shows, usually http://localhost:8787/studio, and sign in with the EDITOR_TOKEN from the file `.dev.vars`. Readers see the published guides at `/`. If the port is taken, run `npm run dev -- --port 8790`. Your guides stay on your computer, in `.wrangler`.

`npm test` is optional if you only want to host. npm may say that install scripts did not run, and the local server may warn that CIMD is disabled. The help center works with both messages.

To put it on Cloudflare from the same folder:

1. Sign in with `npx wrangler login`, then run `npx wrangler whoami` and check that it names the account you want.
2. Run `npm run deploy`. It creates the Worker, a D1 database and a KV namespace, and prints the address. Answer the questions about D1 and KV if it asks any.
3. Run `npx wrangler secret put EDITOR_TOKEN` and paste a new key, for example from `openssl rand -hex 32`. Keep it in your password manager. Until this step nobody can sign in to Studio.
4. Open `/studio` at the address from step 2, sign in with that key and publish [your first answer](#your-first-answer).
5. If an agent will draft guides, run `npx wrangler secret put AGENT_TOKEN` with a different key.

The keys and guides on your computer stay there. If the deployment shows a database ID, keep it in your configuration. See [D1 setup](https://developers.cloudflare.com/d1/get-started/) and [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

An installation made before December 23, 2026 has a Worker and a database named `fellowship-help`. Keep those names in your own configuration when you upgrade; deploying with the new defaults would create a second, empty Worker and database.

The Worker creates missing tables and adds the team role column on its first request after a deploy, so an existing database needs no manual migration. Existing members become reviewers. Existing guides stay originals in the default language.

## Get a new version

Nothing updates by itself. [The list of merged changes](https://github.com/fellowship-dev/ask-the-keeper/commits/main) says what is new. There are no numbered releases yet.

1. Export the database first, as described below.
2. In the folder you deploy from, run `git status --short`. If it prints anything, commit that first: the next step overwrites it.
3. Take the new files over and keep your configuration and media:

   ```sh
   git fetch https://github.com/fellowship-dev/ask-the-keeper main
   git checkout FETCH_HEAD -- . ':!wrangler.jsonc' ':!public/media'
   git diff HEAD FETCH_HEAD -- wrangler.jsonc
   ```

   This works for a clone and for the repository Cloudflare created for you, which shares no history with this one. It replaces every other file, so if you changed the code yourself, stop before `git checkout` and merge the new version by hand. The last command shows how your configuration differs from the current one. A binding or a compatibility flag only the current one has is a line to add: without the flag, the new version does not start. Your own name, IDs and variables stay.
4. Run `npm install` and `git commit -am "New version"`, which includes a line you added to wrangler.jsonc. Deploy with `npm run deploy`. An installation made in the browser deploys when you push.
5. Open a guide, search, and sign in to Studio. If something is wrong, [go back](#go-back-to-the-version-before).

Before upgrading, export D1 to protected storage with `npx wrangler d1 export ask-the-keeper --remote --output=../backup.sql` using your actual database name and a fresh filename. The file holds private drafts and your team’s addresses, so keep it outside the Git folder. Check it by [loading it into a new, empty database](#load-a-backup). Preserve the binding on redeploy.

### Go back to the version before

While the upgrade is the last commit, `git revert --no-edit HEAD` brings the previous files back. If you committed something since, find the upgrade with `git log --oneline` and run `git revert --no-edit COMMIT` with the ID it shows. Then run `npm install` and `npm run deploy`. An installation made in the browser deploys when you push.

Going back changes the code and not the data. What the older version does not know stops working until you upgrade again:

- A job with [a key of its own](#a-key-for-each-job) gets the answer 401 on a version from before those keys.
- Pictures added in Studio are missing from the guides on a version from before them. Their addresses answer 404.
- A draft that was sent back shows as an ordinary draft whose last change is the reviewer's, with the reason. If nobody saves it there, it is sent back again after you upgrade.

Do not publish **Branding** there if you can wait: an older version drops the settings it does not know, such as the order of topics and the guides to show first. Set them again after the next upgrade.

After you upgrade again, compare two groups of guides with their sources: those whose sources changed meanwhile, because the older version may not have recorded that, and those with sources that you edited or published on the older version, even if the source changed earlier.

A Worker version from before roles ignores them: after such a rollback every member, including a writer, can publish until you restore the newer version, and changes made meanwhile get no history entry. Once a translation is published, see [Rolling back](#rolling-back) first.

### Load a backup

1. Create an empty database with `npx wrangler d1 create NEW_NAME`. If it offers to change wrangler.jsonc, say no. Then load the file with `npx wrangler d1 execute NEW_NAME --remote --file=../backup.sql`.
2. This check fills the new database. Use that one for the restore, or create another empty one. Loading the file a second time stops with `table team already exists`.
3. Before you deploy, delete the keys of jobs that came with the backup: `npx wrangler d1 execute NEW_NAME --remote --command "DELETE FROM keys"`. Otherwise a key you ended since works again from the moment the restored help center answers. If the command says `no such table: keys`, the backup is older than those keys and there is nothing to delete.
4. To restore, put the name and ID of the new database under the binding `DB` in wrangler.jsonc and deploy.
5. Create [a new key for each job](#a-key-for-each-job) and put it into the job’s secret storage.

Changes made after the backup are not in it: guides, drafts, publications and the reasons of drafts sent back since then are lost. Have every agent read the drafts again after a restore, because version numbers continue from the backup and an old one can fit a newer draft.

A backup also brings back what you ended after you made it. End it again right after you deploy, before you share the address:

- Team members you removed are back, and so are the roles of that day. Remove them under **Settings → Team**. An agent such a member approved through Google works again too, until 30 days after its approval, and stops when you remove the member.
- An agent connection you ended yourself normally stays ended, because its approval is not in the backup. Look at **Connected agents** to be sure.

If loading stops with `Statement too long` or `SQLITE_TOOBIG`, one row of the database is too long: D1 takes 100 KB per statement. There are two usual causes:

- A large logo saved before Keeper limited its size. Upload a smaller one under **Settings → Branding** and publish.
- A very long guide in a script such as Chinese, where a character takes 3 bytes. A published guide is stored twice in its row, as the draft and as the text readers see, so the limit is at about 16,000 such characters. Split that guide in two or shorten it, and publish.

Then export again.

## How search works

The browser downloads all published answers in the page’s language once per page load. Each language is searched on its own. Suggestions update as you type. Titles, keywords, products, categories and the words of each article address support prefixes, accent folding and typo matching. A plural may not find its singular: `colores` does not find “color”. Add it as a search term. `e-mail` and `email` are the same word. The addresses of links and pictures inside a guide are not searched, the words of the link are. Helpful votes adjust the order within relevance bands on subsequent loads. A full match has every meaningful word of the search. Short lists of filler words for each language, `noise` in public/search.js, are left out, such as “how”, “should” and “there”. English and Spanish share one list, so `hay` and “lo” are left out on English pages too. A word that is not on them has to match, also “it” or “this”. When no guide has them all, the reader offers up to three guides that match at least two of the words, under a line that says there is no full match, by the same rule as [suggestions for a form](../openwiki/reference/suggestions.md). When no guide matches two, it offers under the same line up to three whose title, search terms or address have one of the words, other than words such as “when” or “with”. The topics stay in view below. A form never gets those guides. A search with none of them keeps the topics in view. Without a full match, the [support link](#brand-your-help-center) of the site, if it has one, stands after the results. Search text stays in the browser. The reader uses no visitor cookie or persistent identifier. Anonymous counters record one search after 1.5 seconds, submission, selection or a link followed below it. Only a fixed topic label and whether there was a full match leave the browser. Closest guides count as a miss, so the report still shows what readers ask that no guide says. Adjust the vocabulary in public/topics.js for your audience. The database stores daily counts, without query text, visitor addresses or user agents. Review hosting logs separately.

On a site with [several languages](#offer-more-than-one-language), a search made on another language’s pages is counted under that language and its topic, such as `de:billing`. A search on the default language’s pages is counted under the bare topic, as on a site with one language. In `usefulness_report`, a row of `topics` for another language has `lang`, and `gaps` lists it as `de:billing`. A row of `articles` for a translation has `lang` too. Rows of the default language have no `lang`. German pages also classify by [German words](#german).

People see the counts of the last 28 days in Studio under **Settings → Reader activity**: searches, those without a full match, and the views, reads and votes of each guide, with the guides that got the most votes against first. Topics are only in the agent's report. The same numbers come from `GET /api/manage?report=28`.

A read is 15 seconds visible on the page. Counts include repeated visits and votes. Earlier votes still affect ranking but stay out of the report. Bots and missing events may distort rates. A missing denominator returns null. Never interpret these aggregates as unique visitors or resolved tickets.

## Public discovery

The Worker renders HTML and serves /sitemap.xml and /robots.txt. For agents it also serves each published article as Markdown at its address plus `.md`, and an index of them at /llms.txt. Drafts and withdrawn articles are never included. With [several languages](#offer-more-than-one-language) each has its own addresses and the sitemap covers them all. Set PUBLIC_ORIGIN to the final HTTPS origin if you also serve another hostname. Only publish content that can be indexed. Do not create an indexable copy on a second domain. Add links to related guides and submit the sitemap to Search Console. For images and video see [Add pictures](#add-pictures).

For small libraries only. Catalog requests read published articles and aggregate their votes. MCP search also ranks on the Worker. Measure CPU, D1 reads, writes and transfer with your library before relying on the free allowance. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## Contributing

Run [the browser walks](../CONTRIBUTING.md#run-the-browser-walks) against an isolated local database. They publish fictional guides and exercise both desktop and mobile. The team walk reaches **Team**, writers and the consent screen through `test/access-worker.js`, a test-only entry that takes a fictional identity from a request header. Never deploy it. See [the release checklist](release.md). MIT licensed.

## Brand your help center

Sign in at `/studio` and open **Settings → Branding**. Set the name, welcome message and accent color. You can upload a logo and browser icon (PNG, JPEG or WebP, up to 5 MB each). The browser resizes them to PNG. A wide logo replaces the text name. A square mark appears beside it. Before your first settings save, uploading a logo can suggest an accent color. Use **Show lighthouse illustration** to control the artwork separately from your logo. Add an HTTPS support link if you have one. **Order of topics on the home page** lists your topics, one per line: move the lines to change the order. A topic you rename in its guides needs the new name here too. Until you publish it once, topics with helpful votes and the latest published guides come first, so the home page moves with every vote and correction. A topic you add later comes after the ones listed. **Guides to show first** does the same inside the topics: paste the addresses of the guides a new reader needs first, one per line. The others follow, those with helpful votes and the latest published ones first. Other languages follow both orders. The footer credit is optional. Select **Preview** to return to the reader header. **Publish branding** applies the changes immediately.

Published settings live in D1 and take precedence over SITE_NAME and DESCRIPTION. LOCALE and LANGUAGES still come from the deployment. Changing the branding does not change article addresses. The agent key cannot change branding. With several languages, each other language can have [a name and welcome message of its own](#a-name-and-welcome-message-per-language).

## Make an answer easy to follow

Use **Topic** for the task and a `##` heading for each decision. The reader builds section links automatically. Choose a section before copying the link to share that step. Moving a uniquely named heading keeps its link. A renamed or removed heading can retire the old link. Check links after renaming a heading or editing sections with identical titles.

To show a short sequence, write this on its own line, with a space on each side of every pipe.

```text
!flow Change a sailing | Open My trips | Choose a new departure | Download your new pass
```

The first field captions an ordered list. The steps stack on phones. Write a concrete example and explain how the reader can tell the change worked. Place screenshots beside the relevant step. For a safe interactive example see [the Flowchad preview](../.flowchad/README.md).

## Add a table

Use a table for values that need a row and a column, such as prices per route. In Studio select **Table** above the answer. It puts a small example under the line the cursor is in. Type over it. The usual Markdown works too: a header, a line of dashes with as many cells, then one line per row.

```text
| Route | Adult | Child |
| --- | --- | --- |
| North Cove | 12 | 6 |
| South Cove | 9 | 4 |
```

- The table ends at a blank line, a line without a pipe, a heading, a list item or a `!flow` line.
- Without the header and the line of dashes, a line with pipes is ordinary text.
- Write `\|` for a pipe inside a cell, also in code.
- The first cell of a row names the row, and a screen reader says it with each value. Put the label there, such as the route.
- A row with too few cells ends in an empty one. A row with too many keeps them all, and the extra ones have no heading.
- **Bold**, `code` and links work inside a cell.
- A picture works inside a cell too and is shown small. Put one that people need to read on a line of its own.
- Colons in the line of dashes are accepted, and the text stays aligned to the start.

On a narrow screen a wide table scrolls sideways in its own box. Keep it to a few columns with short values, and put the most important ones first.

## Add pictures

In Studio select **Picture** above the answer, or paste a screenshot into it, and say what it shows. The picture goes under the line the cursor is in. Studio makes the picture smaller where needed and leaves out the place and device a camera writes into a file. Crop a very long screenshot to the part that matters. It is uploaded at once and stored in D1, so a backup includes it. PNG, JPEG and WebP up to 5 MB each are accepted, and what is stored is at most 500 KB.

A picture has an address nobody can guess, and anyone who has it can open it, also before the guide is published. Leave names, addresses and account details out of a screenshot. **Settings → Pictures** lists every picture with the guides that show it. The name of your file is not part of the address. A reviewer can remove a picture there. The list does not know about a draft nobody has saved or an earlier text in **History**. Browsers that loaded it can keep it for up to an hour. Writers can add pictures and cannot remove them. A job with AGENT_TOKEN or [a key with all agent tools and pictures](#a-key-for-each-job) can add one too, with [the script of the keep-current skill](../.agents/skills/keep-current/references/tools.md#pictures), up to 50 a day for all keys together. It can neither list nor remove them. Send screenshots that way, not photos: only Studio takes out the place and device. An agent a person connected through Google cannot send a file. When a draft changes a picture, **What changes** shows the old one and the new one.

Video and animated images still come from files: put them under `public/media`, deploy and write `![Walkthrough](/media/example.webm)` on a line of its own. Images work that way too. A file there wins over a picture of the same name. Always include the steps as text.

Going back to a Worker version from before pictures leaves them stored and shows a gap in their place until you return.

## Bring guides from another help center

Your own agent can turn an export into private drafts that keep their links to each other. A reviewer publishes them. Follow [Move your guides in](../openwiki/guides/move-in.md).

## Use your own domain

A new help center answers at an address that ends in `workers.dev`. To use one like `help.example.com`, the domain has to be active in the same Cloudflare account and the name must not have a CNAME record yet.

1. In the Cloudflare dashboard open the Worker and choose **Settings → Domains & Routes → Add → Custom Domain**. Cloudflare creates the DNS record and the certificate. See [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
2. With [Google sign-in](#google-sign-in), first add `https://help.example.com/api/auth/callback/google` to your Google web client, beside the address that is there.
3. In wrangler.jsonc, under `vars`, set PUBLIC_ORIGIN to `https://help.example.com`, without a slash at the end, and deploy. A variable set only in the dashboard is gone after the next deploy. Agents connected with Google stop working at the old address: connect them again at the new one. Agents that send the key keep working at both.
4. Open a guide, search and sign in to Studio at the new address.
5. To redirect the old address, set LEGACY_HOST beside PUBLIC_ORIGIN as [Move a help center](#move-a-help-center) says. Leave the `workers.dev` address on: if you add `routes` to wrangler.jsonc, also set `workers_dev` to `true`.

## Move a help center

Attach the new hostname to the same Worker and verify HTTPS, the catalog and Studio before switching. Keep both custom domains bound. Set PUBLIC_ORIGIN to the new HTTPS origin and LEGACY_HOST to the exact previous hostname, without a scheme or path. The old homepage, guides, Studio and discovery files permanently redirect to the new address. API clients and agents that send a key continue to work at the previous address. Agents connected with Google have to be connected again at the new one, from the moment PUBLIC_ORIGIN changes. MCP search returns canonical article links. Remove LEGACY_HOST to stop issuing new redirects. Browsers can cache permanent redirects, so keep both hostnames available.

## Offer more than one language

A guide can exist in several languages. English (`en`), Spanish (`es`) and German (`de`) are available. Set the Worker variable LANGUAGES in wrangler.jsonc to a comma-separated list with the language of your existing guides first, such as `"LANGUAGES": "es,en"`, and deploy. A local `npm run dev` picks the change up when you save the file. The first entry is the default language. With LANGUAGES set, LOCALE is ignored. An entry that is not an available language, or that repeats an earlier one, is skipped. If nothing usable is left, the site has the one language LOCALE names. `site.default` in `GET /api/public` shows the default in effect.

**List the language your guides are written in first.** Every guide you already have is an original in the default language, and the Worker cannot read which language a text is in. With the order wrong, nothing moves and nothing is lost: each guide keeps its address and its text. But its page is announced in the wrong language, with the interface text and the `lang` attribute of the first entry, until you correct the order and deploy again. Correct it before you create a translation. A translation is stored with its language code, so changing the first entry once translations exist is unsupported: a translation stored under the new default code is no longer shown.

### Addresses

| | Default language | Another language, here `en` |
| --- | --- | --- |
| Home | `/` | `/en/` |
| Guide | `/a/SLUG` | `/en/a/SLUG` |
| Markdown copy | `/a/SLUG.md` | `/en/a/SLUG.md` |
| Index for agents | `/llms.txt` | `/en/llms.txt` |

The default language keeps the addresses it always had. A translation has its own slug, and no two guides share a slug in any language. /sitemap.xml, /robots.txt, /studio, /api and /mcp have no language form.

- A language is offered once it has a published translation. Until then its addresses answer 404 and nothing links to it.
- Three kinds of address answer with one permanent redirect to the address in the table: a language without its closing slash (`/en`), the default language written with its code (`/es/a/SLUG` on a site whose default is Spanish) and a translation's slug without its language (`/a/SLUG`). Everything else is 404, including `/en/studio` and a code that is not in LANGUAGES. With LEGACY_HOST, the old hostname redirects straight to the final address. Nothing redirects by browser language.
- The language comes from the address alone. The reader sets no cookie for it. The header lists the offered languages as plain links, which work without JavaScript. From a guide, a link opens the same guide in that language when it is published there, otherwise that language’s home.
- A link inside a translation can keep the address of the original guide, such as `/a/change-sailing` or the full address of this site. Readers are taken to that guide in the language they are reading when it is published, and to the default language otherwise. A link to a section then opens the guide at its start. A link from a translation to its own original stays as written.
- A second language lists and searches only its own guides. Its home says how many more guides the default language has, such as **11 more guides in Spanish**, and links there. When every guide is translated the line is left out.
- A translation is public only while its original is. It cannot be published before its original, and unpublishing the original takes its translations out of the reader, the sitemap and search until the original is published again. In Studio they read **Not public** until the original is published again, and **Behind** from then on, until someone selects **Matches the original** or updates them.
- Each page names itself as canonical. A guide published in several languages links them with `hreflang`, with the default language as `x-default`. The sitemap lists every language with the same links. A Markdown copy carries `Content-Language`. /llms.txt stays the default language’s index and links each other language’s index.
- `GET /api/public?lang=en` returns that language’s catalog and `POST /api/suggest` accepts `"lang":"en"`. A missing or unoffered language gets the default. `site.languages` lists the offered languages, `site.default` the default and `site.base` the address prefix of the catalog returned, `""` or `"/en"`. Each article has its `lang` and `alternates`, the addresses of the same guide in the other languages. The catalog of another language also has `site.untranslated`, the number of published guides of the default language that have no published translation in it. The default language’s catalog has no such field.

Accent color, logo, browser icon, support link and footer credit are shared by all languages. The name and welcome message are shared too unless you give a language [its own](#a-name-and-welcome-message-per-language).

### Create a translation

A translation is an article of its own with its own slug, history, votes, checks and due date. The Worker makes the slug from the words of the translated title, such as `cambiar-salida`. If another guide has it, in any language, the slug ends in the start of the article’s id: `cambiar-salida-8592f4a8`. It records its `basis`: the published version of the original its text follows.

With two or more languages in LANGUAGES, **Articles** in Studio lists one entry per guide, with a chip for each language: **Published**, **Behind**, **Draft** or **Missing**. A published text with a newer saved draft reads **Draft · previous version live**, the original included, and a behind translation whose draft follows the current original reads **Update waiting**. Open a guide and choose a language above the editor.

1. Publish the original. A language that is **Missing** opens an empty editor marked **New translation**, beside the published text of the original. On a narrow screen the original sits above the editor.
2. Write the translation, its topic included, and select **Save draft**. This creates it. A writer or a reviewer can do this.
3. A reviewer selects **Review & publish**. **Open public article** then leads to its address under the language. While the original is unpublished Studio answers **Publish the original first.**

The topic and product of a translation are its own text, so translate them too. Their suggestions come from the guides in the same language.

### When the original changes

A translation is **behind** when it was published from an older version of its original than the one readers see now. Every publish of the original leaves its published translations behind. Before you publish, **Review & publish** names them next to **Publish**. Publishing is never held back for a translation. A check of the original and a saved draft of it change nothing for a translation.

On the original, a line under the status reads **Behind this original:** and names each behind language as a link to it. Open the behind language. Studio marks it **Behind the original**, shows the current original beside it and lists above it what changed: the section headings and, where they changed, the question, topic, product, search terms, opening text or order of sections.

- If the meaning changed, update the translation, tick **This translation now says what the original shown here says** above **Save draft**, then save and publish. Until a reviewer publishes, the chip reads **Update waiting**. An edit saved without the tick, such as a corrected typo in the translation, changes nothing about its standing: it stays **Behind**, published or not, and **Review & publish** says so next to **Publish**. The box is offered only while the translation follows an older version of the original.
- If the meaning did not change, such as a corrected typo, a reviewer selects **Matches the original**, gives a reason and selects **Publish as matching**. The same text is published again as following the current original. The reason is in **History**. The button is offered only while no draft of the translation is waiting.

If the original was published again after you opened the translation, Studio refuses a save with the tick and asks you to reload, so a translation is never recorded as following a text you did not see.

### Translate with an agent

The [agent tools](#bring-your-own-agent) take the language as an optional argument. An agent drafts. A reviewer publishes in Studio.

- **list_behind** returns one entry for each language of each published original where the translation is missing or behind. Each has `lang`, `save`, the live `original` (`originalId`, `version`, `url`, title, body, product, category and keywords) and `translation`: null when missing, otherwise its `id`, `version`, `basis` and `updateWaiting`, which is true when a saved draft already follows the live original. `save` holds the arguments to pass to save_draft for that translation, beside its text, `reason` and `sources`: `translates`, `lang` and `basis` for a missing one, the translation’s own `id`, `version`, `lang` and `basis` for an existing one. For a behind translation, `changed` lists the headings of the sections of the original that changed or were added since the version at `basis`, `removed` the headings that are gone and `fields` what else changed among `title`, `product`, `category`, `keywords`, `opening` (the text before the first heading) and `order` (the same sections in another sequence). `changed` is null for a missing translation, and for a behind one whose earlier original text was not kept. Then compare the whole text. A translation that was never published is in neither state and is not listed. An optional `lang` narrows the list.
- **save_draft** creates a translation with `translates` (the `id` of the original), `lang` and `basis` (the `version` of the original it was translated from), without `id` and `version`. It is refused when the original is not published at that version, when the guide already has a translation in that language (the message names its id and version) or when `lang` is not one of the site’s other languages. To update a translation pass its `id` and `version`, `lang`, and `basis` when the text now follows the live original. A `basis` that is no longer the live version of the original is refused and the message names the live one. Without `basis` the draft keeps the one it had.
- **The language guard.** On a site with several languages, `save_draft` and `record_check` require `lang` with `id`: the language of the text being saved or checked. A call with an `id` and no `lang` is refused, and the message names the language of that article. The message says whether the id is an original or a translation. If the `id` belongs to an article in another language than `lang`, nothing is written and the message names the id and version of the right article, or says that the translation does not exist yet. The id of an original sent with the original’s own language edits the original itself. The Worker cannot read which language a text is in, so a translation saved that way becomes a waiting draft of the original: use the `save` arguments of list_behind, where the original’s id appears only as `translates` and, under `original`, as `originalId`.
- **list_drafts** adds `lang` to each entry. A translation also has `translates`, `basis`, `behind` and `updateWaiting`. An original also has `languages`, an object keyed by language code with the standing of each language of the guide: `status` (`published`, `behind`, `draft` or `missing`) with the `id` and `version` of that text, `updateWaiting`, `due`, `sentBack` when [a reviewer sent that text back](#send-a-draft-back), and `draftWaiting`, which is true when a published text has a newer saved draft that was not sent back. An optional `lang` narrows the list.
- **search** and **list_due** take an optional `lang`. Search covers one language per call, the default without `lang`. Results carry `lang` and the address under that language as `url`.

`GET /api/manage` returns the same entries as list_drafts, and `languages`, the configured list. `GET /api/manage?behind=ID` returns the list_behind entry of one behind translation under `behind`, or null. `POST /api/manage` accepts the same `translates`, `lang` and `basis` on a save, `lang` as a guard on every action, and `{"action":"match","id":ID,"version":VERSION,"reason":"..."}` from a reviewer for **Matches the original**. A refusal about a translation adds a `code` beside `error`: `originalFirst`, `originalMoved`, `translationExists` or `wrongLanguage`. The other refusals a person can cause in Studio have one too, and Studio shows them in the interface language.

### A site with one language

Without LANGUAGES nothing changes for readers or editors: the same addresses, canonical links, sitemap, search results and Studio. Nothing is removed or renamed. These are the differences from the release before languages:

- `GET /api/public` gains `site.languages`, `site.default`, `site.base` and each article’s `lang` and `alternates`.
- `GET /api/manage` gains `site.languages`, `site.default` and `site.base`.
- An article no reader ever saw carries `neverPublished` in `GET /api/manage` and `list_drafts`.
- Each result of the MCP `search` tool gains `lang` and `alternates`.
- `POST /api/suggest` answers 400 when `lang` is present but is not a string.
- A Markdown copy gains the `Content-Language` header.
- The filter links on the home page lost a stray space in their markup, so the browser no longer replaces the home page’s content with identical content after it loads.
- When the guides cannot be loaded, the message is in the page’s language, not the browser’s.
- The Worker adds an empty `translations` table on its first request.

The release with Studio in German changes nothing more for a site with one language in English or Spanish: Studio and the consent page show the same words, and a branding request from Studio is the same request. A request that names `i18n` is refused there, because the site has no other language.

Studio and the agent tools for translations add these, and change no existing result:

- The tool list gains `list_behind`, which returns an empty list.
- `search`, `list_drafts`, `list_due`, `save_draft` and `record_check` accept an optional `lang`. It must be the site’s one language, and any other value is refused. `save_draft` also accepts `translates` and `basis`, which are refused.
- The descriptions of these tools mention languages.
- `POST /api/manage` accepts `lang` in the same way and refuses the action `match`.

### Rolling back

Until a translation exists, an earlier Worker version runs on the same database as before. Until one is published, readers see no difference. After that, the first version with languages is the oldest one to roll back to. An earlier version knows nothing of languages and would list every published translation as an ordinary guide at `/a/SLUG`, in the default catalog, the sitemap and search. Unpublish the translations first if you must go further back. A translation’s draft is also affected on an earlier version, published or not: Studio shows it as an ordinary draft, it can be published there even while its original is unpublished, and saving it drops its `basis`.

### A name and welcome message per language

Without this, every language shows the name and welcome message from **Settings → Branding**, so an English home on a Spanish site greets readers in Spanish. With several languages in LANGUAGES, **Settings → Branding** has a **Company name** and a **Welcome message** for each language other than the default, below the main ones. Fill them in and select **Publish branding**. A field left empty uses the main text. Only a reviewer can.

The same can be sent as a branding request with the editor key and `i18n`:

```sh
SITE=$(curl -s https://YOUR-WORKER/api/manage -H "Authorization: Bearer $EDITOR_TOKEN" | jq -c '.site + {i18n:{en:{description:"Tickets, boarding and travel around the islands."},de:{name:"Cove-Fähre",description:"Fahrkarten, Boarding und Reisen zwischen den Inseln."}}}')
curl -s https://YOUR-WORKER/api/manage -H "Authorization: Bearer $EDITOR_TOKEN" -H 'Content-Type: application/json' -d "{\"action\":\"branding\",\"site\":$SITE}"
```

The example needs `jq`. The first line reads the current settings, which carry the `revision` the save must match, and adds the texts. `i18n` maps a language code to `name` (up to 80 characters), `description` (up to 320) or both. A missing or empty field uses the shared one. The codes are the languages in LANGUAGES other than your default, whose texts are the main name and welcome message. Anything else in `i18n` is refused with 400 and nothing is saved, including a language that is available but not in LANGUAGES. A language's name and description appear on its home, in its page titles and in its `/llms.txt`.

A branding request without `i18n`, which is what Studio sends on a site with one language, keeps the stored texts. On a site with several, Studio sends the fields of its form. Send `"i18n":{}` to remove those of the languages in LANGUAGES. Texts stored for a language you later take out of LANGUAGES are kept through every save, not shown, and shown again if the language returns. Once stored, `site.i18n` is part of `GET /api/manage` and `GET /api/public`. A site that never saved any has no such field and renders as before.

### German

Add `de` to LANGUAGES for German guides, or set LANGUAGES to `de` alone for a German help center. LOCALE accepts only `en` and `es`. The reader, Studio and the agent consent page address people formally, with “Sie”. The consent page follows the default language of the site.

With one language, Studio is in that language. With several, each person chooses under **Settings → Interface language** among English, Español and Deutsch. Until they do, Studio uses the first of those their browser asks for, and the site’s default language otherwise. The choice is kept in that browser and does not change with the language being edited.

Inside a sentence a language is named in the language of the page: a German home reads **7 weitere Anleitungen auf Englisch**. The switcher keeps each language’s own name.

German guides are searched with rules of their own. English and Spanish search is unchanged, and so are suggestions for them.

- `ß` and `ss` are the same letter: **Strasse** finds **Straße** and the reverse.
- A guide’s word with an umlaut is also found by its `ae`, `oe` or `ue` spelling and by the bare vowel: **Änderung**, **Aenderung** and **Anderung** all find it. The question is never respelled, so **aktuell** stays as typed. A guide written **Aenderung** is found from **Änderung** only through typo matching, in titles and search terms.
- A word of five or more letters also finds a compound that holds it in a title, the search terms or the words of the address: **Änderung** finds **Fahrplanänderung**, **Karte** finds **Speisekarte** and **melde** finds **anmelden**. Such a match ranks below a guide where the word starts a title word. Topics and the text of a guide are matched by whole words and their beginnings only, so add the parts of an important compound as search terms.
- The word has to start a part of the compound, and three rules decide that. At least two letters with a vowel come before it, so **Reise** does not find **Preise**. After **ver**, **zer**, **ent** or **emp** the consonants that follow belong to the next part, so **Essen** does not find **vergessen**. An umlaut typed in the question is an umlaut in the guide, so **Fähre** does not find **Zahlungsverfahren**. These rules look only at what comes before the word, so a short word can still match the tail of a longer part: **Reise** finds **Fahrpreise** and **Arten** finds **Fahrkarten**, ranked below exact matches and beginnings.
- A typo is accepted only when the first letter is right. **Lastschrfit** finds **Lastschrift**, and **Reise** is not read as **Preise** with a letter missing.
- German has its own list of filler words, such as **wie**, **kann**, **darf**, **die**, **mich** and **nicht**: **Wie kann ich mich anmelden?** searches for **anmelden** and **Darf mein Hund auch mit?** for **Hund**. On English and Spanish pages those words still count.
- A guide saved without a topic is listed under **Allgemein**. On English and Spanish pages it stays under **General**.
- The topic counters know German words for each topic on German pages. Adjust `german` in public/topics.js for your audience.

A site without `de` in LANGUAGES behaves as before this release, with these differences:

- The home of a second language counts the guides it lacks in place of **Every guide is available in Spanish**, and its catalog has `site.untranslated`.
- `POST /api/events` accepts `lang` with a search or miss on a site with several languages. Sites with one language refuse it, and their stored counters are unchanged.
- The branding request accepts `i18n`, for the languages in LANGUAGES other than the default.

## Organize guides by product

In Studio choose **Product** above **Topic**. Reuse a suggested product name or type a new one. The product appears when its first guide goes live. A single product opens directly to its topics. With two or more products, readers can switch between them or browse all products. Unassigned guides remain accessible under Other guides. Product names are case-sensitive.

On the homepage, search covers all products. Selecting a product narrows search and keeps related links within that product. Article links are independent of product and topic. Moving a guide keeps its URL, votes and history. MCP search accepts an optional exact `product` filter. The `save_draft` tool accepts `product` alongside `category` (topic). Omit product on an update to preserve it or pass an empty string to remove it.
