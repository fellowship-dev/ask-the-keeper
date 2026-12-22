# Turn the answer you keep typing into a link your customer can open.

**Ask the Keeper** is a self-hosted help center for small support teams. Keep your inbox. Publish in English or Spanish on your own Cloudflare account.

[**Install with your agent**](#install-with-your-agent) · [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/fellowship-dev/fellowship-help) · [Set up by hand](docs/setup.md)

![Cove Ferry help center with search and nine guides about tickets, boarding and travel](docs/desktop-home.jpg)

[Add your logo and colors](docs/setup.md#brand-your-help-center), link to support and choose whether to keep the small footer credit. Readers can browse by topic or copy a link straight to the part of an answer they need.

[Explore the interactive Flowchad example](.flowchad/README.md) with fictional ferry data.

## Install with your agent

Copy this into a coding agent with terminal access.

```text
Set up my help center on Cloudflare using this guide.
https://raw.githubusercontent.com/fellowship-dev/fellowship-help/main/docs/agent-install.md
Stay on the free plan. Keep keys out of chat. Help me publish
one approved answer and verify its link signed out.
```

[Read the install guide](docs/agent-install.md) · [Connect your agent over MCP](docs/setup.md#bring-your-own-agent)

[Public project wiki](openwiki/index.md) · [Record a walkthrough](openwiki/guides/recording.md) · [Suggest guides before a ticket](openwiki/reference/suggestions.md)

## Can someone solve the problem from the guide?

[Use the support-guide skill](.agents/skills/support-guide/SKILL.md) with a fresh agent. Give it an approved example and an isolated test environment.

```text
Read .agents/skills/support-guide/SKILL.md. Turn this support question into a
guide. Test it with a new reader who has never seen the answer. Give me the
draft, the first point of confusion and the evidence for each outcome.
Keep the source conversation private. Stop before publishing.
```

## The second time someone asks, send the link

**“Can I move my ferry ticket to a later sailing?”** You already wrote a good reply yesterday. Paste it into Studio or ask your agent to turn it into a draft. Check the cutoff, preview the steps and publish.

![An editor reviewing a guide before making it public](docs/desktop-preview.jpg)

**Share it with confidence.** Studio checks the public page and published content without your editor key before enabling Copy link. Edit the next version privately while customers keep reading the current one.

<img align="right" width="195" alt="A search for sailng finds How do I change my sailing?" src="docs/mobile-suggestions.jpg">

**Make the next answer easy to find.** Type `sailng` and the right guide still appears. Search handles missing accents, partial words and common typos. Helpful votes move useful guides up among equally relevant results.

**Keep control of publishing.** Your agent can search, read drafts and propose edits. Only an editor can publish. Use the editor on its own or connect a trusted MCP client.

**Own the whole thing.** One Worker, one D1 database and an MIT license. No required AI subscription. Designed for small libraries with a shared editorial team. Every published guide is public.

<br clear="right">

[Hosting and limits](docs/setup.md#how-search-works) · [Local development](docs/setup.md#run-it-by-hand) · [Release checklist](docs/release.md) · [License](LICENSE)
