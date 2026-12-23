# Ask the Keeper

A self-hosted help center for small support teams. Send customers a link to an answer, revise it privately, and publish the update at the same address.

[Try it locally](#try-cove-ferry) · [Host your own](#host-your-own-help-center) · [Contribute](CONTRIBUTING.md)

![Cove Ferry’s help center with search and nine guides about tickets, boarding and travel](docs/desktop-home.jpg)

## Try Cove Ferry

Clone this repository and run the following command from its root with Node.js 24 and npm. The first run installs dependencies. You don’t need a Cloudflare account.

```sh
npm run demo
```

When the terminal says **Cove Ferry is ready**, open the [reader](http://127.0.0.1:8787/) in a private window. Try typing `sailng`. Open **How do I change my sailing?** A passenger can change their ticket up to **30 minutes** before departure.

### Change the cutoff

Cove Ferry now needs **45 minutes**. Open [Studio](http://127.0.0.1:8787/studio) in another window and use the demo key printed in the terminal. Edit the same guide and choose **Save draft**. Reload the passenger’s page. It still says 30 minutes.

Choose **Review & publish** to check the revised answer before anyone else sees it.

![The Studio preview showing the new 45-minute cutoff for changing a sailing](docs/desktop-preview.jpg)

### Check the link as a passenger

Choose **Publish**. Studio checks the public page and its contents without your editor credentials before it enables **Copy link**. Reload the original link in the private window. The same page now says **45 minutes**.

<img src="docs/mobile-answer.jpg" width="292" alt="A passenger reading the updated 45-minute cutoff on a phone">

Press Ctrl+C to stop. The next run starts with the original nine fictional guides. [Full demo instructions](docs/setup.md#try-cove-ferry-locally)

## Host your own help center

[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/fellowship-dev/ask-the-keeper) · [Set up by hand](docs/setup.md#your-first-answer) · [Install with a coding agent](docs/agent-install.md)

Run a Worker and a D1 database in your Cloudflare account. Each installation starts empty. Choose English or Spanish, [add your logo and colors](docs/setup.md#brand-your-help-center), and decide whether to show the footer credit. Published guides and their search terms are public.

Write in Studio or [connect an agent over MCP](docs/setup.md#bring-your-own-agent). An agent can search guides, read feedback reports and save drafts. Each agent draft records who connected the agent, its reason and its sources. Publishing takes a reviewer in Studio. Published guides come [due for a check](docs/setup.md#check-published-articles) against your product, by a person or by your agent. The same agent can [propose drafts when a change ships](openwiki/guides/keep-current.md). You can also [invite writers and reviewers with Google](docs/setup.md#invite-your-team) or [suggest guides before someone opens a ticket](openwiki/reference/suggestions.md).

## Work on Ask the Keeper

[Contributor guide](CONTRIBUTING.md) · [Starter tasks](docs/starter-issues.md) · [Design system](docs/design.md) · [Project handbook](openwiki/index.md) · [MIT license](LICENSE)
