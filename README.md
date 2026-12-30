# Ask the Keeper

A self-hosted help center for small support teams. Send customers a link to an answer, revise it privately, and publish the update at the same address.

[Try it locally](#try-cove-ferry) · [Host your own](#host-your-own-help-center) · [Contribute](CONTRIBUTING.md)

![Cove Ferry’s help center with search and nine guides about tickets, boarding and travel](docs/desktop-home.jpg)

## Try Cove Ferry

Clone this repository and run the following command from its root with Node.js 22.19 or newer and npm. The first run installs dependencies. You don’t need a Cloudflare account.

```sh
npm run demo
```

The demo uses port 8787. If something else is using it, choose another with `npm run demo -- --port 8788` and the terminal prints the addresses to open.

When the terminal says **Cove Ferry is ready**, open the **Reader** address it prints in a private window. Try typing `sailng`, typo included. Open **How do I change my sailing?** A passenger can change their ticket up to **30 minutes** before departure.

### Change the cutoff

Cove Ferry now needs **45 minutes**. Open the **Studio** address in another window and paste the editor key printed in the terminal into **Editor key**. In **Articles**, open the same guide, edit it and choose **Save draft**. Reload the passenger’s page. It still says 30 minutes.

Choose **Review & publish** to check the revised answer before anyone else sees it.

![The Studio preview showing the new 45-minute cutoff for changing a sailing](docs/desktop-preview.jpg)

### Check the link as a passenger

Choose **Publish**. Studio checks the public page and its contents without your editor credentials before it enables **Copy link**. Reload the original link in the private window. The same page now says **45 minutes**.

<img src="docs/mobile-answer.jpg" width="292" alt="A passenger reading the updated 45-minute cutoff on a phone">

### See what else is waiting

The demo also has an agent key, a draft an agent saved for review and a check interval of one minute instead of 90 days.

- **An agent’s draft.** In **Articles**, open **Can I bring a bicycle?** Under the editor it says **Draft saved by the agent key**, with the agent’s reason and sources. **History** lists every change. **Review & publish** shows the reason again first, then marks what changes for readers word by word.
- **A guide that came due.** A minute after its last publish or check, a guide is due. In Studio, select **Reload** above the question to see **Check due** in **Articles**. Reloading the browser page instead signs you out, because Studio does not store the key. Open one, compare it with the product and choose **Still correct**.
- **Your own agent.** The terminal prints a `curl` call that searches the guides over MCP with the demo’s agent key.

The demo has no Google sign-in, so it has no **Team**, no writers and no agent connected by sign-in. For those, set up [Google sign-in](docs/setup.md#google-sign-in) on your own installation.

Press Ctrl+C to stop. The next run starts with the original nine fictional guides. Run `npm run demo -- --languages` to see the same ferry with four guides also in Spanish and two in German. One Spanish translation is behind its original, and the other guides have no translation yet. [Full demo instructions](docs/setup.md#try-cove-ferry-locally)

## Host your own help center

Every route needs a Cloudflare account and an editor key you generate, at least 32 random characters. Each one creates a Worker with its static files, a D1 database and a KV namespace there. This default setup can start on Workers Free, which Cloudflare offers [without a payment card](https://workers.cloudflare.com/), within its [free-plan limits](https://developers.cloudflare.com/workers/platform/pricing/). [Measure your own usage](docs/setup.md#public-discovery) before you rely on it. Your own domain is optional.

| Route | What else it asks of you |
| --- | --- |
| [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/fellowship-dev/ask-the-keeper) | A GitHub or GitLab account, where Cloudflare puts your copy of the code. You enter the keys in a form in the browser, then set the site name and language in that copy. |
| [Set up by hand](docs/setup.md#run-it-by-hand) | A terminal with git, npm and Node.js 22.19 or newer. You sign in to Cloudflare from the terminal, deploy, and store each key with one command. |
| [Install with a coding agent](docs/agent-install.md) | The same terminal, and a coding agent you trust to run commands in it. You sign in to Cloudflare, keep the keys and publish the first answer yourself. |

Each installation starts empty. Choose English, Spanish or German, or [publish guides in several of them](docs/setup.md#offer-more-than-one-language), [add your logo and colors](docs/setup.md#brand-your-help-center), and decide whether to show the footer credit. Published guides and their search terms are public. Nothing updates by itself: [get a new version](docs/setup.md#get-a-new-version) when you want one.

Write in Studio or [connect an agent over MCP](docs/setup.md#bring-your-own-agent). An agent can search guides, read feedback reports and save drafts. Each agent draft records its reason and its sources. An agent connected through Google sign-in is also recorded with the address of the person who approved it and the name the agent gave. An unattended job uses [a key of its own](docs/setup.md#a-key-for-each-job) and is recorded with that key’s name. Publishing takes a reviewer in Studio. Published guides come [due for a check](docs/setup.md#check-published-articles) against your product, by a person or by your agent. Name the files a guide rests on, and it comes due [when one of them changes](openwiki/guides/sources.md). The same agent can [propose drafts when a change ships](openwiki/guides/keep-current.md). You can also [invite writers and reviewers with Google](docs/setup.md#invite-your-team) or [suggest guides before someone opens a ticket](openwiki/reference/suggestions.md).

## Work on Ask the Keeper

[Contributor guide](CONTRIBUTING.md) · [Starter tasks](docs/starter-issues.md) · [Design system](docs/design.md) · [Project handbook](openwiki/index.md) · [MIT license](LICENSE)
