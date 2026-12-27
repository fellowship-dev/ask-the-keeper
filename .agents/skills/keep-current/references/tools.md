# Connection and tools

## Two ways to connect

The address is `https://YOUR-WORKER/mcp` over Streamable HTTP. [The setup guide](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#bring-your-own-agent) owns the steps and has an example request with its headers and JSON-RPC body. Neither way can publish or change branding. With the key and no client, `KEEPER_URL=https://YOUR-WORKER AGENT_TOKEN=... node scripts/keeper.mjs list_due` in this skill's folder calls one tool and prints its answer. Give a file with the arguments as JSON after the tool's name, or `-` to read them from standard input. The answer can hold unpublished drafts, so keep it out of a public log.

| | A person connects a client | An unattended job uses the key |
| --- | --- | --- |
| Needs | [Google sign-in](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#google-sign-in) on the installation and a client that supports OAuth and dynamic registration. No custom headers. | [A key for the job](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#a-key-for-each-job) created in Studio, or the AGENT_TOKEN secret set on the Worker. Sent as an Authorization bearer token from the job's secret storage. The scripts read either from AGENT_TOKEN. |
| Who starts it | A writer or reviewer signed in with Google chooses **Settings → Connect an agent → Copy MCP address**, then approves the client in a browser. | The owner creates the key, or sets the secret, and gives it to the job. |
| Recorded as | That person's Google address and the client's name, as the client registered it. The first 120 characters are kept. The name is unverified. | `agent-key`, with the name of the key as `agent`. Studio shows **the key “Weekly check”**. AGENT_TOKEN has no name: Studio shows **the agent key**, in the reviewer's interface language (**la clave del agente**, **den Agentenschlüssel**). A change the key made before the two keys were told apart reads `key`, and Studio shows **an access key**. Name the automation at the start of every `reason`. |
| Ends | 30 days after approval at the latest. Earlier when the member is removed. A person approves again. | When the owner ends the key, or changes or removes the secret. |
| Limits | A person must be at a browser to approve. A job can reuse the approval only while its client keeps the grant between runs. | It identifies no person. A key made to report changed sources only can call `list_sources` and `record_source` and is refused everything else. To it, `list_sources` returns only `source`, `revision` and the published `guides` with `id`, `slug`, `title` and `revision`, and `record_source` returns only the `id`, `slug` and `title` of each guide. Whoever holds any other key can read and replace every draft, read reports, record a check of any published article and put pictures on the web at your address, up to 50 a day for all keys together. |

The Worker accepts AGENT_TOKEN only when it has at least 32 characters, does not start with `keeper_`, differs from EDITOR_TOKEN and matches the bearer token exactly. Otherwise it refuses the request. Never put the key in source, a prompt, a log, a URL, a `reason` or a guide.

## Tools

| Tool | Required | Optional | Returns |
| --- | --- | --- | --- |
| `search` | `query`, 1 to 160 characters | `product`, an exact product name. `lang` | Up to five published guides in one language, best match first, each with its fields, `id`, `slug`, `lang` and public `url`. |
| `list_drafts` | | `lang` | Every article, most recently edited first. Each has `id`, `slug`, the private `title`, `body`, `product`, `category` and `keywords`, `version`, `publishedVersion`, `published`, the latest change to the text under `change`, the last check under `checked` and `due`. One a reviewer sent back has `sentBack`: the `person`, the `reason` and the `time`. |
| `save_draft` | `title` up to 160 characters, `body` up to 24,000, `reason` of 1 to 300 | `id` and `version` together, or `slug` for a new guide, `product` and `category` up to 64 each, `keywords` up to 300, `sources`, `relies`. `translates`, `lang` and `basis` | The saved article in the same shape, with its new `version` and your change under `change`. |
| `list_due` | | `lang` | Published articles that are [due](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#check-published-articles), those with a changed source first, then the longest wait. Each has `id`, `slug`, `title`, `url`, `published` and `checked`. One whose source changed also has `sourceChanges`: for each, the `source`, the revision the text `follows`, the latest `revision`, its `reason`, who recorded it and when, and `draftWaiting`, true when a saved draft already follows it and waits for a reviewer. An article whose draft was sent back has `sentBack`. Its `check` holds the `id` and `relies`, every source at its latest revision, to pass to `record_check` or, as `relies`, to `save_draft`. |
| `list_behind` | | `lang` | One entry per language of each published original where the translation is missing or behind. Each has `lang`, `original` (`originalId`, `version`, `url` and its live title, body, product, category and keywords), `translation`: null when it is missing, otherwise its `id`, `version`, `basis`, `updateWaiting` and, when a reviewer sent its draft back, `sentBack`, and `save`: the arguments to pass to `save_draft` for this translation beside its text, `reason` and `sources`. For a missing one they are `translates`, `lang` and `basis`. For an existing one they are its own `id`, `version`, `lang` and `basis`. A behind one also has `changed`, the headings of the sections of the original that changed or were added since the version at `basis`, `removed`, the headings that are gone, and `fields`, what else changed among `title`, `product`, `category`, `keywords`, `opening` (the text before the first heading) and `order` (the same sections in another sequence). `changed` is null for a missing one, and for a behind one whose earlier original was not kept. Empty on a site with one language. |
| `record_check` | `id`, `reason` of 1 to 300 characters | `sources`, `relies`. `lang` | The article in the same shape as `list_drafts`, with your check under `checked`. |
| `list_sources` | | | Every source a guide names, with its latest `revision`, who recorded it, when and why, and its `guides`: `id`, `slug`, `title`, the `revision` the live text follows and the one a waiting draft follows under `drafted`. |
| `record_source` | `source`, `revision`, `reason` of 1 to 300 characters | | `recorded`, false when that revision was already the latest or no guide names the source, and `guides`: those due because of this source, in the shape of `list_due`. |

`sources` is a list of up to 10 strings of 1 to 300 characters each. `relies` is a list of up to 20 objects with a `source` of 1 to 200 characters and a `revision` of 1 to 100, no source twice. Pass only those two fields. The history adds them to your `sources`, so do not repeat them there. In `save_draft` it replaces the list the article had and cannot be empty. In `record_check` it has to include every source the article names, or be empty to remove them all. Pass `save_draft` only the arguments in this table. Other fields of a `list_drafts` entry are refused, and so is `slug` with an `id`. `usefulness_report` is not part of these jobs.

## Pictures

A tool call cannot carry a picture. With the key, `node scripts/keeper.mjs picture FILE` in this skill's folder adds a PNG, JPEG or WebP image of up to 500 KB and prints its `path`. Write that in the draft on a line of its own: `![What it shows](PATH)`. The description cannot be empty or hold a `]`. Anyone who has the address can open the picture at once, before a reviewer publishes, and only a person can remove it. The same file gets the same address again. Photos keep the place and device a camera wrote into them, so send only screenshots you made for this. A client a person connected cannot do this: name the picture and its step in your output instead. Name in your output too a picture you added and no draft shows.

| Message | Cause |
| --- | --- |
| Send a PNG, JPEG or WebP image. | Another kind of file. |
| Request too large. | Over 500 KB. Crop it to the part that matters, or save it as JPEG or WebP. |
| This key can only report changed sources, with list_sources and record_source. | The key was made for the source check alone. This job needs one with all agent tools. For a picture the message ends after "sources". |
| Agent keys added 50 pictures in one day. Add this one in Studio, or wait. | The limit for all keys together. Look for a job that takes the same screenshot again and again. |
| Check your access key. | The key is wrong, or the installation is older and takes pictures only in Studio. |

## The version rule

- Without `id` and `version`, `save_draft` creates a new private article at version 1. Its address is `slug`, up to 80 lowercase letters, digits and hyphens. Without it the Worker makes one from the words of the title. If that one is taken, it ends in the first eight characters of the `id`, such as `change-sailing-8592f4a8`. Choose it when guides you draft together link to each other.
- With both, it replaces the draft of that article and adds one to the version. Publishing adds one more, so the version you saved is not the version a reviewer publishes. It succeeds only when `version` equals the article's current version. A published guide keeps its public text until a reviewer publishes.
- A replacement is complete. An omitted `category` or `keywords` becomes empty. An omitted `product` keeps its value and an empty string removes it. The address never changes.
- `publishedVersion` is null for an article that is not published: never published, or withdrawn. When it equals `version`, no edit is waiting. When `version` is higher, a draft is waiting for review.
- A save without `relies` whose text, topic, product, search terms and `basis` equal the published ones drops the waiting draft: both numbers move to the new version, nothing waits, and translations stay as current as they were.
- A source that follows `unrecorded` belongs to an earlier text a person brought back, which did not name that source. Compare the guide with it like with a changed one.
- A check changes no text and no version. Only a published article can be checked.

## Several languages

A site has one language unless its owner configured more. Then every `list_drafts` entry has a `lang`, and the first language is the default.

- An original is written in the default language. A translation is an article of its own, with `translates` (the `id` of its original) and `basis` (the published version of the original its text follows). Its `version` and `publishedVersion` work as for any article.
- `lang` is a two-letter code of the site. It is required with `id`: the language of the text you send or checked. Without it the call is refused. An article in another language is never written: the call is refused and the message names the right `id`. The id of an original with the original's own language as `lang` edits the original itself, whatever language the text is in, so pass the `save` arguments of `list_behind` and never the `originalId` under `original` as `id`.
- To create a translation, call `save_draft` with `translates`, `lang` and `basis`, without `id` and `version`. A guide has one translation per language.
- To update one, pass its `id`, `version` and `lang`. Add `basis` only when the text now follows the live original. It must be the original's current published version. Without `basis` the draft keeps the one it had.
- A translation is `behind` when it was published from an older version of its original than the live one. A check of the original never causes that. `updateWaiting` is true when a saved draft already follows the live original and waits for a reviewer.
- An original's `languages` gives each language's `status`: `published`, `behind`, `draft` or `missing`.
- A translation is public only while its original is. `search` covers one language per call, the default without `lang`.

## Errors

A refused call comes back as a JSON-RPC error with code -32602.

| Message | Cause |
| --- | --- |
| Invalid tool or arguments | An unknown tool, or an argument the tool does not define. |
| Invalid field type | An argument of the wrong type. `version` must be an integer and `sources` a list. |
| Supply id and version together | `save_draft` received one without the other. |
| Enter a query of 1–160 characters | An empty or overlong `query`. |
| Unknown language. This site has es, en | `lang` is not a language of the site. The message lists them. |
| Give a reason of 1–300 characters. | A missing, blank or overlong `reason`. |
| Give up to 10 sources of 1–300 characters each. | Too many sources, or one that is blank or overlong. |

A call the store rejects comes back as a tool result with `isError` true and the message as its text.

| Message | Cause |
| --- | --- |
| The article changed. Refresh before retrying. | No article has that `id` at that `version`. Call `list_drafts` and use the current version. |
| A reviewer sent this draft back: REASON The text is still the same, so nothing was saved. Answer the reason with a corrected text, or leave the draft alone. | The draft has `sentBack` and you sent its text unchanged. |
| The article changed or its URL is taken. Refresh before retrying. | Another save reached the article first. Call `list_drafts` and retry. |
| body has 26685 characters. Give 1–24000 characters. | A field over its limit, or a blank `title` or `body`, which ends in "is empty". The message names the field and what fits. An older installation says only "Check the article fields and length limits." |
| SOURCE is recorded at revision REVISION. Read it again, or call record_source with its new revision first. | `relies` named another revision than the latest recorded one. |
| This guide also names SOURCE. Add it at the revision you compared. To remove a source, record a check with an empty list first. | `relies` in `record_check` left out a source, perhaps one added since you read the guide. |
| The waiting draft of this guide names 17 sources and can have 20. Add fewer, or have the draft published first. | A source a check adds goes to the waiting draft too. A check that adds none is never refused for this. |
| A source of this guide changed. Give relies: every source it rests on, each at the revision you compared. | `record_check` without `relies` for a guide with `sourceChanges`. Read each source, then pass the entry's `check`. |
| Only an original names its sources. A translation follows its original. | `relies` was sent for a translation. |
| ID required. | `record_check` received no `id`. |
| Only a published article can be checked. | `record_check` named a draft, a withdrawn article or an unknown `id`. |
| The check was not recorded. Try again. | The check did not reach the history. Call `record_check` once more, then stop and report. |
| This site has several languages. This id is the es original of its guide. With lang es it edits the original itself. A translation is saved with translates, lang and basis, or with the id of the translation: take the `save` arguments of its list_behind entry. | `save_draft` or `record_check` received the `id` of an original without `lang`. The code varies. If your text is a translation you hold the wrong `id`: call `list_behind` and use `save`. Send that `lang` only to change or check the original itself. |
| This site has several languages. This id is the es original of its guide. Send lang es with it to check the original. | `record_check` received the `id` of an original without `lang`. Send that `lang` when the original is what you compared. |
| This site has several languages. This id is the en translation of its guide. Send lang en with it. | The same, with the `id` of a translation. Send that `lang` when your text is in it. |
| This site has several languages. Send lang with id. | The same, with an `id` no article has. |
| This id is the es text of the guide. Its en text is ID at version N. | `lang` does not match the article. The codes vary. Use the `id` the message names. When it ends "It has no en translation yet", create one. |
| This id is not a translation of that guide. Read the drafts again. | `translates` was sent with an `id` that belongs to another guide, or to an original. |
| A new guide is written in the default language. A translation names its original with translates, lang and basis. | A call without `id` named another language or a `basis` without `translates`. |
| A translation names the original, one of the other languages of this site and the published version it follows. | A creation with `translates` lacked `lang` or `basis`, or named the default language. |
| This guide already has a translation in en: ID at version N. | The translation exists. Update it by that `id`. |
| The address change-sailing is taken. Choose another, or edit the guide that has it. | Another guide has that `slug`, published or not. Find it in `list_drafts`. |
| The address of a guide never changes. Leave out slug. | `slug` was sent with an `id`. |
| The original is not published at that version. Refresh before retrying. | A creation named a `basis` that is not the original's live version. Call `list_behind` again. |
| The original is now published at version N. Read it again and save with that basis. | The original was published again after you read it. Call `list_behind` again and redo the entry. |
| The original is not published. A translation can follow only a published version. | `basis` was sent while the original is withdrawn. Save without `basis`, or wait. |
| Only a translation has a basis. | `basis` was sent with the `id` of an original. |

A refused connection is an HTTP 401 or 403, not a tool result. Stop and report it. A person approves again or the owner checks the key.
