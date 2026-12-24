# Keep the help center current with your own agent

A help center falls behind in two ways. A change ships and a guide still describes the old screen. Or nothing announces itself and a guide drifts until a customer finds out. Your own agent can watch for both. It proposes drafts and records checks over MCP. It never publishes. A reviewer does that in Studio.

The help center stores what the agent sends. It has no scheduler, never reads your repository, never signs in to your product and does not retake screenshots. Your agent runs where you run agents, such as a CI job, a scheduled agent or your own session, with the access you give it. It follows [the keep-current skill](../../.agents/skills/keep-current/SKILL.md). Copy `.agents/skills/keep-current` and `.agents/skills/support-guide` from this repository into the agent's skills folder. The first links to the second for the article pattern and the capture checklist. Fresh agents have tried three of the jobs: merged changes and changed sources against a local help center with a fictional product, and naming sources on the guides of this project's own help center and of a product in daily use. There it found sentences to correct before any source had changed. The scheduled check of a real product and the translations have not been tried this way, and no team uses the skill in its daily work yet. Review its first drafts closely.

## The jobs

- **After a change ships.** When a pull request merges into your product repository, the agent reads the merged change and decides whether a user would notice it. It searches the help center for the affected guides and saves one draft per guide, with a reason and the pull request as a source. If no guide covers a new feature, it proposes a new one and says so. It skips changes a user cannot see, and says in its own output that nothing was needed and why. A revert of a visible change is handled like any other change.
- **Name the sources, once.** For guides that name none yet, the agent finds what decides each one in your repository, compares the two and records it. A guide that is wrong gets a draft. See [Know which guides a change makes stale](sources.md#name-the-sources-of-a-guide).
- **When a source changes.** A script compares the files your guides name with your repository, without a model, and marks exactly the guides that rely on a changed one. The agent then works through those. [A GitHub workflow](sources.md#on-github-by-itself) can run it on every pull request and merge.
- **On a schedule.** The agent calls `list_due` and follows each [due](../../docs/setup.md#check-published-articles) guide in your real product. If every step still matches, it records a check. If a step, label or screen changed, it saves a draft with the correction. If it could not verify a guide, it records nothing and reports the step where it got stuck. [The periodic check guide](check.md) covers this job alone.
- **Translate what changed.** On a site with [several languages](../../docs/setup.md#offer-more-than-one-language), the agent calls `list_behind`. For a translation that is behind its original it translates again only the sections that changed and leaves a person's wording elsewhere alone. For a missing one it translates the whole guide. Each is saved as a draft with a reason and the original as its source. It never publishes and cannot use **Matches the original**.

## Set it up

1. Choose how the agent [connects](../../docs/setup.md#bring-your-own-agent). A writer or reviewer signed in with Google can approve an MCP client from **Settings → Connect an agent**. Each change is then recorded with that person's address and the client's name. The approval lasts 30 days at the latest and needs a person at a browser, so it suits an agent someone starts. An unattended job uses [a key of its own](../../docs/setup.md#a-key-for-each-job), created in Studio with the power **All agent tools and pictures** and kept in the job's secret storage. Its changes are recorded with the name of the key. With AGENT_TOKEN, the one key set on the Worker, they are recorded as `agent-key` with no name, so tell the agent to name the automation in every reason. Neither key identifies a person. Whoever holds one can read and replace every draft, record a check of any published article and put pictures on the web at your address, up to 50 a day for all keys together.
2. Choose the level and write it into the agent's instructions. The help center has no setting for it. Also tell the agent whether a merge counts or only a release does. A merge behind a flag or a staged release is not yet what your users see.
3. For merged changes, start the agent when a pull request closes as merged, and pass it the pull request. It needs read access to that repository. This project ships no CI workflow for this job and has not run one. The [source check](sources.md#on-github-by-itself) has one, and it needs no model. In the trials the pull requests were fictional and given as files; no `gh` call or product sign-in was involved.
4. For the schedule, start the agent from your own scheduler, such as a weekly job. Give it a test account in your product, never a customer's.
5. For translations, start the agent from the same scheduler or after a reviewer publishes an original. It needs no product access. Put the vocabulary your translations must keep, such as product labels in each language, into the agent's instructions. The help center has no glossary.

| Level | The agent drafts when |
| --- | --- |
| Major features only | A merge adds, removes or replaces something you would tell users about. |
| User-facing changes | A merge changes anything a user would notice, such as a label, a step, a limit or an error message. This is the default. |
| Every merge | Any merge, including one that looks internal, made a guide untrue. |

> Use the keep-current skill at the level User-facing changes. Read merged pull request 212 in the Cove Ferry app. If a passenger would notice the change, find the affected guides and save one draft for each, with the reason and the pull request as its source. Leave out anything the change does not confirm. If nothing is needed, say why.

## What the reviewer sees

In **Articles**, a guide with a proposed edit shows **Draft · previous version live**. A proposed new guide shows **Draft**. Readers still see the published text.

Open the guide. Under it, the latest change reads **Draft saved by** with the person's address, **through** and the client's name, then the time, the **Reason** and the **Sources**. For the key of a job it reads **Draft saved by the key “Weekly check”**, with the name it was given, and for AGENT_TOKEN **Draft saved by the agent key**. **Review & publish** starts with **What changes**: the paragraphs and list items that differ from the published guide, with removed words struck through and new ones underlined. Below the finished text it lists the latest 10 changes since the published version, so an earlier reason stays visible after a later edit. **History** holds the latest 50 entries. If the help center does not need a proposed new guide, select **Delete draft**. To turn down an edit of a published guide, open **History** and select **Use this text** at the text readers see now, then save.

On a site with several languages, **Articles** shows a chip per language. A translation the agent updated reads **Update waiting** until a reviewer publishes it, and a new one reads **Draft**. Open the language to read the draft beside the published original. [When the original changes](../../docs/setup.md#when-the-original-changes) covers what the reviewer can do.

A due guide carries **Check due** in **Articles** and beside its status. When the agent records a check, the mark goes and **History** shows **Checked by** with the reason and sources. A draft does not clear the mark. Publishing does, unless a source changed and the draft did not name its new revision.

These are the English labels. In Spanish, Studio shows **Borrador · versión anterior publicada**, **Borrador**, **Borrador guardado por**, **mediante**, **la clave «…»**, **la clave del agente**, **Motivo**, **Fuentes**, **Historial**, **Comprobación pendiente** and **Comprobado por**. In German it shows **Entwurf · vorherige Version veröffentlicht**, **Entwurf**, **Entwurf gespeichert durch**, **über**, **den Schlüssel „…“**, **den Agentenschlüssel**, **Begründung**, **Quellen**, **Verlauf**, **Prüfung fällig** and **Geprüft durch**. A site with one language uses that language. On a site with several, each person chooses under **Settings → Interface language**.

The agent replaces the waiting draft of a guide instead of adding a second one. If a person edited the draft first, the agent builds on that text. Read the proposed text before you publish, and publish when the change is live for your users. The agent treats merged code as the truth, and leaves out what the change does not confirm. When a draft it would save is already waiting, it saves nothing and reports that.

## Limits

- The agent cannot publish, unpublish or change branding by either connection.
- With AGENT_TOKEN or a key that has all agent tools and pictures, the agent can replace an outdated screenshot: it adds the new picture and saves a draft that shows it. The picture's address is public at once, though nobody can guess it. An agent connected through Google names the outdated picture instead, and a person adds the new one in Studio. The agent takes the screenshot with its own tools, in your test account.
- Reasons and sources are private to the team, and to the channel you name in NOTICE_URL. Keep customer names, secrets and customer or account identifiers out of them anyway. Keep screenshots and recordings in the tenant's private storage, as [the evidence decision](../decisions/evidence.md) describes.
- A reviewer hears of a new draft only if you [set NOTICE_URL](../../docs/setup.md#tell-reviewers-when-something-waits). Otherwise read the agent's own report, or look for **Draft** in **Articles**.
- With REVIEW_DAYS set to 0, the scheduled job finds only guides with a changed source.
