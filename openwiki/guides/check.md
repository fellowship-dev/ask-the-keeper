# Run a periodic check with your own agent

Every help center goes stale. A published article is [due](../../docs/setup.md#check-published-articles) when the newer of its last publish and its last check is older than REVIEW_DAYS days, or when [a source it names](sources.md) has changed. The help center records checks. It does not perform them. It has no scheduler, never signs in to your product and reminds nobody when the interval has passed. Your agent runs on your schedule, in your environment, with the product access you give it.

1. [Connect the agent](../../docs/setup.md#bring-your-own-agent). Start it from your own scheduler, such as a weekly job. Give it a test account in your product, never a customer's.
2. Call `list_due`. An empty list ends the run. Each entry has the article `id`, `title`, public `url`, the `published` time and the last check under `checked`. Those with a changed source come first and name it under `sourceChanges`. Start from that change.
3. Read the published text at the `url` followed by `.md`. Follow the article in the real product, step by step, and compare every screen name, limit and outcome.
4. If the article is still correct, call `record_check` with the `id`, a `reason` that says what was compared and `sources` such as the screen or the decision it rests on. The article leaves the list. Nothing changes for readers.
5. If the article is wrong, call `list_drafts` for its current `version`, then `save_draft` with the corrected text, the reason and the sources. A reviewer publishes it in Studio. The article stays due until then.
6. If the agent cannot reach the product or cannot tell, it records nothing. The article stays due. Report it to a person.

> Call list_due. For each article, read its Markdown and follow it in the Cove Ferry test account. If every step matches, call record_check and say which screens you compared. If the cutoff or a button changed, save a draft with the correction and its source. Never record a check for an article you could not compare.

A person can do the same in Studio with **Still correct**. Each check appears in the article's **History** with the person or the key used, the agent's client name when it signed in, the reason and the sources. Reasons and sources stay private to the team. Keep screenshots and recordings in the tenant's private storage, as [the evidence decision](../decisions/evidence.md) describes. To flag articles when a recorded decision changes, see [Review an article after a product change](review.md). To propose drafts when a pull request merges, see [Keep the help center current](keep-current.md). Its [skill](../../.agents/skills/keep-current/SKILL.md) gives an agent these steps and the tool reference.
