# Connection and tools

## Two ways to connect

The address is `https://YOUR-WORKER/mcp` over Streamable HTTP. [The setup guide](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#bring-your-own-agent) owns the steps and has an example request with its headers and JSON-RPC body. Neither way can publish or change branding.

| | A person connects a client | An unattended job uses the key |
| --- | --- | --- |
| Needs | [Google sign-in](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#google-sign-in) on the installation and a client that supports OAuth and dynamic registration. No custom headers. | The AGENT_TOKEN secret set on the Worker, sent as an Authorization bearer token from the job's secret storage. |
| Who starts it | A writer or reviewer signed in with Google chooses **Settings → Connect an agent → Copy MCP address**, then approves the client in a browser. | The owner sets the secret and gives it to the job. |
| Recorded as | That person's Google address and the client's name, as the client registered it. The first 120 characters are kept. The name is unverified. | `agent-key`, with no client name. Studio shows **the agent key**. A change the key made before the two keys were told apart reads `key`, and Studio shows **an access key**. Name the automation at the start of every `reason`. |
| Ends | 30 days after approval at the latest. Earlier when the member is removed. A person approves again. | When the owner changes or removes the secret. |
| Limits | A person must be at a browser to approve. A job can reuse the approval only while its client keeps the grant between runs. | One key per installation. It identifies no person and no job. Whoever holds it can read and replace every draft, read reports and record a check of any published article. |

The Worker accepts the key only when AGENT_TOKEN has at least 32 characters, differs from EDITOR_TOKEN and matches the bearer token exactly. Otherwise it refuses the request. Never put the key in source, a prompt, a log, a URL, a `reason` or a guide.

## Tools

| Tool | Required | Optional | Returns |
| --- | --- | --- | --- |
| `search` | `query`, 1 to 160 characters | `product`, an exact product name | Up to five published guides, best match first, each with its fields, `id`, `slug` and public `url`. |
| `list_drafts` | | | Every article, most recently edited first. Each has `id`, `slug`, the private `title`, `body`, `product`, `category` and `keywords`, `version`, `publishedVersion`, `published`, the latest change under `change`, the last check under `checked` and `due`. |
| `save_draft` | `title` up to 160 characters, `body` up to 24,000, `reason` of 1 to 300 | `id` and `version` together, `product` and `category` up to 64 each, `keywords` up to 300, `sources` | The saved article in the same shape, with its new `version` and your change under `change`. |
| `list_due` | | | Published articles that are [due](https://github.com/fellowship-dev/ask-the-keeper/blob/main/docs/setup.md#check-published-articles), the longest wait first. Each has `id`, `slug`, `title`, `url`, `published` and `checked`. |
| `record_check` | `id`, `reason` of 1 to 300 characters | `sources` | The article in the same shape as `list_drafts`, with your check under `checked`. |

`sources` is a list of up to 10 strings of 1 to 300 characters each. Pass `save_draft` only the arguments in this table. Other fields of a `list_drafts` entry, such as `slug`, are refused. `usefulness_report` is not part of these jobs.

## The version rule

- Without `id` and `version`, `save_draft` creates a new private article at version 1. The Worker derives its address from the title.
- With both, it replaces the draft of that article and adds one to the version. Publishing adds one more, so the version you saved is not the version a reviewer publishes. It succeeds only when `version` equals the article's current version. A published guide keeps its public text until a reviewer publishes.
- A replacement is complete. An omitted `category` or `keywords` becomes empty. An omitted `product` keeps its value and an empty string removes it. The address never changes.
- `publishedVersion` is null for an article that is not published: never published, or withdrawn. When it equals `version`, no edit is waiting. When `version` is higher, a draft is waiting for review.
- A check changes no text and no version. Only a published article can be checked.

## Errors

A refused call comes back as a JSON-RPC error with code -32602.

| Message | Cause |
| --- | --- |
| Invalid tool or arguments | An unknown tool, or an argument the tool does not define. |
| Invalid field type | An argument of the wrong type. `version` must be an integer and `sources` a list. |
| Supply id and version together | `save_draft` received one without the other. |
| Enter a query of 1–160 characters | An empty or overlong `query`. |
| Give a reason of 1–300 characters. | A missing, blank or overlong `reason`. |
| Give up to 10 sources of 1–300 characters each. | Too many sources, or one that is blank or overlong. |

A call the store rejects comes back as a tool result with `isError` true and the message as its text.

| Message | Cause |
| --- | --- |
| The article changed. Refresh before retrying. | No article has that `id` at that `version`. Call `list_drafts` and use the current version. |
| The article changed or its URL is taken. Refresh before retrying. | Another save reached the article first. Call `list_drafts` and retry. |
| Check the article fields and length limits. | A blank `title` or `body`, or a field over its limit. |
| ID required. | `record_check` received no `id`. |
| Only a published article can be checked. | `record_check` named a draft, a withdrawn article or an unknown `id`. |
| The check was not recorded. Try again. | The check did not reach the history. Call `record_check` once more, then stop and report. |

A refused connection is an HTTP 401 or 403, not a tool result. Stop and report it. A person approves again or the owner checks the key.
