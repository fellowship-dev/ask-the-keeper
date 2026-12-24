# Know which guides a change makes stale

A guide rests on something: the file that sets a limit, the page that states a policy, a decision. Name those sources with the guide, each at the revision you read. When one changes, the guides that name it become [due](../../docs/setup.md#check-published-articles). The others are left alone.

A source has a name and a revision, both plain text. For a file or folder in a Git repository use `NAME:path` and its Git hash, for example `ferry:src/fares.js`. For anything else use a name your team recognizes and a version or date, such as `Fares policy` and `2026-04`. Name what decides the text, not everything you opened. A folder as a source makes the guide due for any change inside it.

A file that many guides share makes all of them due each time. Point at the part a guide rests on instead, after a `#`:

- `ferry:docs/fares.md#refunds` is one section of a Markdown file: the heading with the anchor GitHub gives it, and everything under it up to the next heading of the same or a higher level.
- `ferry:src/limits.js#CUTOFF` is every line of any other file that contains `CUTOFF`. Case counts, and `CUTOFF` also finds `CUTOFF_NIGHT`. A value on the next line is not covered.

## Name the sources of a guide

- **While writing.** Pass `relies` to `save_draft`: `[{"source":"ferry:src/fares.js","revision":"HASH"}]`. They take effect when a reviewer publishes that draft. In a checkout, `node sources.mjs ferry src/fares.js 'docs/fares.md#refunds'` prints this list with the hashes, for as many paths as you give it. The script is [the source check](../../.agents/skills/keep-current/scripts/sources.mjs) below. It needs no key for this, and says which lines each part covers. Read them: what is not in them is not watched. Put each path in single quotes, because a shell reads `$`, `*`, brackets and spaces its own way. Paths start at the root of the repository.
- **For a guide that is already right.** Compare it with its sources and pass `relies` to `record_check`. The text, its version and its translations stay as they are.
- **For a help center that names none yet.** Give your agent [the keep-current skill](../../.agents/skills/keep-current/SKILL.md) and a checkout of the product, and ask it to name the sources of every guide. It records a check for each guide that is right and saves a draft for each one that is not. It asks you when two places in the product disagree, and reports a guide whose steps it could not compare.

The list in a draft replaces the one before. A check can add sources and confirm them, and is refused when it leaves one out. To remove a source, name the rest in the next draft, or record a check with an empty list and then one with the rest. Read the rest from `check` in the guide's `list_due` entry, or from `list_sources`, before the empty check: they give the latest revisions, and the older ones in `list_drafts` would hide a change nobody compared. Without `relies` a saved draft leaves the sources alone. A guide takes up to 20. Only an original names sources. Its translations [follow the original](../../docs/setup.md#when-the-original-changes).

## Notice a change

In a checkout of your product, at the revision your users have, run [the source check](../../.agents/skills/keep-current/scripts/sources.mjs) from the keep-current skill. Give it the name your sources start with.

```sh
KEEPER_URL=https://YOUR-WORKER node sources.mjs ferry --dry-run
```

It reads AGENT_TOKEN from the environment. That can be [a key that only reports changed sources](../../docs/setup.md#a-key-for-each-job). It compares every source that starts with `ferry:` with the files at HEAD, and prints which ones changed, what a named part covers now and which guides rely on them. Under `withoutSources` it lists the published guides that name no source, or only ones that are gone: no change makes those due. `--since COMMIT` in its place records nothing either and looks only at what changed since that commit. Without them it records each change with the last commit as the reason. It calls no model, saves no draft and publishes nothing. Run it after a merge or a release, or from a scheduler. A second run records nothing new. In a shallow checkout it cannot name the commit that changed a file, so give a CI checkout its full depth.

### On GitHub, by itself

[This workflow](../../.agents/skills/keep-current/assets/help-sources.yml) runs the check for you. On a pull request it records nothing and puts a notice on each file that a guide rests on and the pull request changes, with the titles of those guides. So you know before you merge. When the change reaches `main` it records it, and those guides come due.

1. Copy `.agents/skills/keep-current` into your product's repository, and `assets/help-sources.yml` from it into `.github/workflows/`.
2. In that file change `ferry` to the name your sources start with. If your users get releases and not `main`, name the branch they get, or the event: `release` with `types: [published]`, so that editing old release notes records nothing.
3. In the repository's settings, under **Secrets and variables → Actions**, add a variable KEEPER_URL with the address of your help center and a secret AGENT_TOKEN with a key for this job. Create it in Studio under **Settings → Connect an agent**, with the power [**Report changed sources only**](../../docs/setup.md#a-key-for-each-job). The workflow needs no other.

Anyone who can push a branch to that repository can use the key. With the one above they can see the names and revisions of your sources and the published guides that name them. They can record a changed source, which can make a guide due or settle one. If you set NOTICE_URL, that can also post to your team's channel, with a reason of their own of up to 300 characters, again and again by switching a revision back and forth. The message names the key, and ending it stops them. They cannot see who recorded what, and cannot read or change a draft, record a check or add a picture. Do not put a key with all agent tools there: it reads and replaces every draft and puts pictures on the web at your address. A copy of the skill from before named keys reads the drafts too and fails with this key, so copy the skill again. The notices and the log name published guides, their sources and commits. For a part of a file the log also shows up to ten of the lines it covers. In a public repository everyone can read them. GitHub shows ten notices for each run, and the log lists every guide. The run fails when the help center does not answer, so do not make it a required check. Pull requests from forks and Dependabot are skipped, because GitHub gives them no secret.

### Outside a repository

For a source outside a repository, a person's agent calls `record_source` with its name, the new revision and what changed.

## Settle it

`list_due` puts these guides first and lists what changed under `sourceChanges`. Studio marks them **Check due** and names the source and the reason under the title. To hear of it in your team's channel, [set NOTICE_URL](../../docs/setup.md#tell-reviewers-when-something-waits). For each guide, one of two things is true.

- **The text is still right.** Choose **Still correct** in Studio, or call `record_check` with the arguments under `check` in its `list_due` entry: every source at its latest revision. Send them once you have read those revisions and seen that they still hold what decides the text. When a value moved to another file and left its name behind, add the new place to the list in the same check. Otherwise its next change goes unnoticed. Adding it takes an agent: **Still correct** in Studio keeps the list as it is. If a source changes again in between, the check is refused.
- **The text is wrong.** Save a draft with `relies` at the new revisions. The guide stays due, with `draftWaiting` true, until a reviewer publishes it or [sends it back](../../docs/setup.md#send-a-draft-back). A later edit of that draft keeps its sources. An edit published without `relies` in it or in the draft it started from does not settle a change.

If the source goes back to the revision the guide follows, the guide is no longer due.

## What is kept

Every recorded revision stays, with who recorded it, when and why. The history of a guide shows the sources and revisions each draft and check rested on. Sources are private to the team, and to the channel you name in NOTICE_URL. They never appear on the public page, in search or in the public catalog.

## Limits

- The help center does not read your repository or any other source. It knows what your script or agent records.
- A guide can come due for an edit that does not touch it, more often the larger its source is. A check settles that.
- Only headings that start with `#` can be named or end a section, and a second heading with the same words is `#refunds-1`.
- In an `.mdx` file a line that starts with `#` inside a code template ends the section. Name the whole file there.
- A renamed heading or name counts as removed, and the guide comes due. Swap the source for the new part as described [above](#name-the-sources-of-a-guide).
- A value that moves while a line with its name stays makes the guide due once. After that, only the line that stayed is watched, until someone names the new place.
- What a guide says is missing has no line to name: "there is no way to change the date" stays unwatched when that way arrives.
- A change that no named source covers is not noticed. The [other jobs](keep-current.md) and REVIEW_DAYS still find it.
- Studio shows changed sources and settles them. Naming them takes an agent.
