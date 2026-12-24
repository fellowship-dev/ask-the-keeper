# Contributing to Ask the Keeper

Start with the [Cove Ferry demo](docs/setup.md#try-cove-ferry-locally). Follow a reader’s question from search to publication. If something feels awkward, open an [issue](https://github.com/fellowship-dev/ask-the-keeper/issues) with the steps, what you expected and what happened. For a visual problem, include the browser and viewport.

Use fictional examples in issues, pull requests, screenshots and test fixtures. Keep customer questions, private evidence and keys out of the repository.

## Pick a first change

- Try a search phrase a passenger might use. If the right guide is missing, add a case in `test/search.test.js` and compare the top results before and after your change.
- Read a guide in Spanish on a narrow screen. If a long title hides an action, reproduce it with a fictional title in the Spanish guide of `test/demo.mjs` and include both screen sizes in your pull request.

## Check your change

1. Read the [contributor notes](openwiki/INSTRUCTIONS.md) for the files that own each behavior. Work on a branch in a disposable checkout with Node.js 22.19 or newer.
2. Run `npm install` and `npm test`. For a bug fix, include a regression test that fails on the previous behavior.
3. For interface changes, [run the browser walks](#run-the-browser-walks). Inspect the captures at 390 × 844 and 1280 × 800. Try keyboard navigation and empty results. Check the reader link while signed out.
4. Open a pull request describing the user task, the change and the checks you ran. Include before and after screenshots for visible changes. Update the [setup guide](docs/setup.md) if the installation steps changed.

## Run the browser walks

These are the browser commands of the [CI workflow](.github/workflows/check.yml), in its order. They need Node.js 22.19 or newer, npm, `curl` and `openssl`, and ports 8791, 8787, 8788 and 8789 free. They overwrite `.dev.vars` and fill the local database, so use a disposable checkout. Before each run, delete `.wrangler/state` and `test-results`. The team walk expects no published articles. Each walk is one CI step, written for a script that stops at the first failure. Run it as a script. Pasted into a terminal, a failing `exit 1` closes it. Every walk but the demo leaves a server running in the background. Stop it when you are done.

Install the dependencies and the browser. On Linux, `--with-deps` also installs system packages and needs administrator rights.

```sh
npm ci
./node_modules/.bin/playwright install --with-deps chromium --only-shell
```

Sign-in, **Team** and roles in English and Spanish, and the sign-in card and consent page of an agent connection in English, Spanish and German:

```sh
printf 'BETTER_AUTH_SECRET=%s\nGOOGLE_CLIENT_ID=ferry\nGOOGLE_CLIENT_SECRET=fixture\nEDITOR_EMAILS=editor@example.org\nPUBLIC_ORIGIN=https://127.0.0.1:8791\n' "$(openssl rand -hex 32)" >.dev.vars
./node_modules/.bin/wrangler dev test/access-worker.js --local --local-protocol https --port 8791 --log-level error --var "SITE_NAME:Cove Ferry" &
curl -kfsS --retry 20 --retry-connrefused --retry-delay 1 https://127.0.0.1:8791/api/access
node test/access.mjs
node test/team.mjs
```

The README story on the demo, then a long Spanish guide at 320, 390 and 1280 pixels wide. It also needs `timeout` from GNU coreutils and takes over a minute while a guide comes due. The last seven lines start the demo again with Spanish and German, check what a reader, an agent and Studio see of the three languages, and open the link of a translation signed out.

```sh
node scripts/demo.mjs >demo.log 2>&1 &
DEMO=$!
timeout 120 sh -c 'until grep -q "Cove Ferry is ready" demo.log; do sleep 1; done' || { cat demo.log; exit 1; }
node test/demo.mjs
kill $DEMO
wait $DEMO || true
node scripts/demo.mjs --languages >demo-languages.log 2>&1 &
DEMO=$!
timeout 120 sh -c 'until grep -q "Cove Ferry is ready" demo-languages.log; do sleep 1; done' || { cat demo-languages.log; exit 1; }
node test/demo-languages.mjs
node scripts/verify-link.mjs http://127.0.0.1:8787/es/a/bicicletas
kill $DEMO
wait $DEMO || true
```

The reader and Studio on both screen sizes, then the guide preview and the signed-out link check, which use what the walk left. The last six lines are a step of their own: a Spanish Cove Ferry with two guides also in English on a second local database, then the same ferry with German as a third language on a third, where Studio is walked in German.

```sh
export EDITOR_TOKEN=$(openssl rand -hex 32)
printf 'EDITOR_TOKEN=%s\n' "$EDITOR_TOKEN" >.dev.vars
npm run dev -- --local --port 8787 --var "SITE_NAME:Cove Ferry" --var "DESCRIPTION:Tickets, boarding and travel around the islands." &
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 http://127.0.0.1:8787/api/public
node test/walk.mjs
mkdir test-results/media
cp test/preview.json test-results/
if node scripts/preview-guide.mjs test-results/preview.json test-results/missing; then exit 1; fi
cp test-results/result.png test-results/media/
node scripts/preview-guide.mjs test-results/preview.json test-results/rendered
node scripts/verify-link.mjs http://127.0.0.1:8787/a/change-sailing
./node_modules/.bin/wrangler dev --local --port 8788 --persist-to .wrangler/languages --log-level error --var "SITE_NAME:Cove Ferry" --var "DESCRIPTION:Pasajes, embarque y viajes entre las islas." --var "LANGUAGES:es,en" &
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 http://127.0.0.1:8788/api/public
EDITOR_TOKEN=$(cut -d= -f2 .dev.vars) node test/languages.mjs
./node_modules/.bin/wrangler dev --local --port 8789 --persist-to .wrangler/german --log-level error --var "SITE_NAME:Cove Ferry" --var "DESCRIPTION:Pasajes, embarque y viajes entre las islas." --var "LANGUAGES:es,en,de" &
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 http://127.0.0.1:8789/api/public
EDITOR_TOKEN=$(cut -d= -f2 .dev.vars) node test/german.mjs
```

The captures are in `test-results/`, and the story in `test-results/story/`.
