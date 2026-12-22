# Interactive reader preview

Download the HTML preview from the Check workflow artifacts, unzip and open
`help-preview.html` in a browser. Choose **Typo** and pick the first answer.
Choose **No results**, clear the search, then pick a topic. **Rebrand** switches
between two fictional ferry lines. **Phone** caps the reader at 390 pixels.

The gallery uses the production reader, HTML renderer and CSS. Flowchad's
`installMock` answers catalog and event requests in memory. The gallery has its
own navigation inside a sandbox. Browser history, external links, clipboard,
feedback delivery, the real logo upload and Studio are outside this preview.
The Check workflow separately walks the running app.

## Updating the preview

Install the agent skills in a development environment with
`npx skills add Fellowship-dev/flowchad --skill '*'`. CI uses a pinned
Flowchad checkout in `.flowchad/flowchad`. Keep the search chart in
[find.md](mock/flows/find.md) and the state detectors in [entry.js](mock/entry.js)
together. Run the Check workflow against an isolated Wrangler database only.
After the fixture walk, the flowfile checker validates the chart and
`node .flowchad/mock/build.mjs` writes and exercises the single HTML file at
390 and 1200 pixels. This is a custom host for Flowchad's gallery runtime.
The scripted walk covers selected paths. It does not exhaustively explore
transitions or compare branches.
