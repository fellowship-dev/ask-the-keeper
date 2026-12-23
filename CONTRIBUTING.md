# Contributing to Ask the Keeper

Start with the [Cove Ferry demo](docs/setup.md#try-cove-ferry-locally). Follow a reader’s question from search to publication. If something feels awkward, open an [issue](https://github.com/fellowship-dev/ask-the-keeper/issues) with the steps, what you expected and what happened. For a visual problem, include the browser and viewport.

Use fictional examples in issues, pull requests, screenshots and test fixtures. Keep customer questions, private evidence and keys out of the repository.

## Pick a first change

- Try a search phrase a passenger might use. If the right guide is missing, add a case in `test/search.test.js` and compare the top results before and after your change.
- Read a guide in Spanish on a narrow screen. If a long title hides an action, reproduce it with a fictional title and include both screen sizes in your pull request.

## Check your change

1. Read the [contributor notes](openwiki/INSTRUCTIONS.md) for the files that own each behavior. Work on a branch in a disposable checkout with Node.js 22.19 or newer.
2. Run `npm install` and `npm test`. For a bug fix, include a regression test that fails on the previous behavior.
3. For interface changes, follow the [isolated browser checks](.github/workflows/check.yml) in a clean environment. Delete `.wrangler/state` first if the checkout has run `npm run dev`. Inspect the captures at 390 × 844 and 1280 × 800. Try keyboard navigation and empty results. Check the reader link while signed out.
4. Open a pull request describing the user task, the change and the checks you ran. Include before and after screenshots for visible changes. Update the [setup guide](docs/setup.md) if the installation steps changed.
