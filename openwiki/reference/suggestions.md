# Suggest guides before a ticket

From the ticket form's **server**, POST a short, scrubbed question to the tenant help center. Never send a transcript, email, signature link, ID or secret. There is no editor or agent credential. Cross-origin browser calls are intentionally unsupported.

~~~sh
curl -fsS --max-time 2 https://YOUR-WORKER/api/suggest \
  -H 'Content-Type: application/json' \
  -d '{"query":"I lost my boarding pass. Where can I find it?","product":"Ferry"}'
~~~

The response shape is `{"articles":[{"title":"Where is my boarding pass?","url":"https://YOUR-WORKER/a/find-ticket"}]}`. Supply 1–160 characters. Omit product to search all products. When supplied, the product name must match exactly. On a site with [several languages](../../docs/setup.md#offer-more-than-one-language), add `"lang":"en"` to search that language. Its links carry the language, as in `https://YOUR-WORKER/en/a/find-ticket`. Without `lang`, or with a language the site does not offer, the default language answers. Only published versions are eligible. No query is added to the application analytics table by this route.

Return up to three links. Show titles as text and keep the original form and send action available if suggestions fail, time out or miss the task. Debounce, cancel older requests and ignore late results. Apply rate limits at your integration boundary. To keep the question inside your network, cache GET /api/public server-side and call `suggest(catalog, query, product)` from public/search.js instead. For another language cache `GET /api/public?lang=en` and build each link from `site.base`, `/a/` and the slug. It returns article objects. Expose only their title and canonical article URL.

When a one-word search finds just one guide, the ticket form suggests it only if its title, search terms or article address support the match. If the word is found only in the article text, topic or product name, the help center shows the guide as a partial match. For a longer question, search first requires every meaningful word, then tries combinations of at least two of the first 16 distinct substantive words. The help center can also show close guides with just one word in the title, search terms or address, labelled as partial matches.

A question that asks what this site is can find a definition title that names the help center, such as “What is Cove Ferry?” or “¿Qué es Cove Ferry?”. The name comes from the help center's branding in the requested language. If there is no such guide, search leaves the question unanswered.

When the reader finds no guide, the search offers the configured support link. A help center without a support link prompts the reader to refine the search. Its directory stays available below the search on the home page, and a guide page links back to it.

Search matches words. Test real phrasing, misspellings, similar questions that need different answers and questions with no answer before enabling a form. A click alone cannot establish a prevented ticket.

## Check a question set before enabling a form

Write the questions people actually ask, each with the slug of the guide that should answer it, or `null` when no guide does:

~~~json
[{"query":"I lost my boarding pass","expect":"find-ticket"},
 {"query":"Can I bring a kayak?","expect":null}]
~~~

Then run `node scripts/eval-suggest.mjs cases.json https://YOUR-WORKER`. It downloads the public catalog and ranks locally, so the questions stay on your machine. Each line shows whether the expected guide was among the three suggestions. The command fails unless at least 80% of answerable questions reach their guide and at most one question with no guide is offered a link; pass other limits as the third and fourth arguments. A case without `expect`, or a file it cannot read, stops the run with exit code 2 so a mislabelled question is never counted as a pass. Keep real questions out of this repository.
