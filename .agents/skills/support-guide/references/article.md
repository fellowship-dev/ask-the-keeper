# Reader pattern

Use only the sections a reader needs. The structure below describes decisions, not headings to paste into every guide.

| Field | Ask the Keeper behavior |
| --- | --- |
| title | Up to 160 characters. One task in the reader's words. |
| product, category | Up to 64 characters each. Product is optional, category is the topic. Match existing spelling. |
| keywords | Up to 300 characters. Use searchable, safe terms that the title misses, first of all the everyday words of someone who does not know yours. |
| body | Up to 24,000 characters. Put the answer in the first 150 plain characters for search. Use blank lines, `##` headings, `- ` bullets, **bold** labels, inline code, links and tables. |

Use separate headings for numbered phases. Plain numbered lines do not become ordered lists. The renderer does not support nested lists, fenced code or raw HTML. Keep API fields copyable and use an example response the reader can recognize. Use one short line for a simple ordered diagram:

```text
!flow Change your booking | Open My trips | Pick a departure | Check the new boarding pass
```

Use a table only for values that need a row and a column, such as prices, limits or times. Name every column, start each row with what it is about, keep the cells short and put the unit in the header or in each cell. [The rules for a table](../../../../docs/setup.md#add-a-table) say what a cell can hold.

```text
| Route | Adult | Child |
| --- | --- | --- |
| North Cove | €12 | €6 |
```

Write choices as separate **If…** paragraphs. Never draw alternatives as sequential steps. Link related answers with `[title](/a/slug)`. Avoid relying on numbered section anchors if headings may move.

## Worked example

Fictional policy for a demonstration. Never copy these rules into a customer's guide.

**Product** Ferry · **Topic** Tickets & changes · **Keywords** rebook, move ticket, change departure

### How do I move my ferry ticket to a later departure?

You can change a ticket online when at least **30 minutes** remain before departure. For a 14:00 ferry, the last time to make the change online is 13:30. After that, ask the ticket counter about your booking before buying another ticket.

**1. Find the ticket.** Sign in with the account you used to book. Open **My trips** and select the crossing. Check the route and departure date.

**2. Choose a departure.** Select **Change sailing**. Choose the new time. Check the fare difference and the date before you confirm. If the new departure is missing, keep your current ticket and ask the counter about availability.

**3. Confirm once.** Confirm the change. Open **My trips** again. Look for the new time on the active boarding pass. Download it and use it instead of the original pass.

**If the confirmation page freezes**, open **My trips** before trying again. If the original time still appears or both passes look active, ask the ticket counter to check the booking. Tell them the route, date and requested time. Keep your boarding QR code private.

## Capture checklist

- Map each hard decision to one frame. Record step, source version, viewport, locale, fixture, expected visible landmark, public permission and filename privately. Keep a matching text instruction next to it. A reader on a phone must be able to see the named control.
- Start from approved synthetic data in the real product. Label simulations and diagrams accurately. Prefer a tight crop with one landmark and enough surrounding context to locate it. Preserve warnings and the selected state. Avoid numbers on the image that can drift from the text.
- Never upload raw tickets, private provider decks or screenshots from a live customer session. Recreate with fictional data. If authorized redaction is unavoidable, permanently remove names, IDs, addresses, account details, QR/barcodes, invitation URLs, tabs and notifications. Flatten and strip metadata, inspect the exported bytes and alt text separately. Do not rely on blur, CSS overlays or an opaque layer in an editable file. Reject any doubtful asset.
- Embed a reviewed local asset on its own line, for example `![Change sailing beside the selected trip](/media/change-sailing.png)`. A person adds a PNG, JPEG or WebP in Studio with **Picture** above the answer, which writes that line. Other files are deployed under public/media in the correct installation. A draft can reference a publicly served file. Treat the file as public before publication. A job with AGENT_TOKEN or a key that has all agent tools and pictures adds one with [the picture command](../../keep-current/references/tools.md#pictures). Keep client assets out of generic example repositories.
- Supported images are PNG, JPEG, WebP, AVIF and GIF. MP4 and WebM use the same syntax. Keep an equivalent written path. Check the real URL, MIME type, image decoding or playback, visual clarity, and reading order at 390 and 1280 pixels. If a required visual is unavailable, record the exact missing screen privately.

## Why these checks

- [Knowledge-Centered Service](https://library.serviceinnovation.org/KCS/KCS_v6/KCS_v6_Practices_Guide/030/030/020/010) separates the reader's issue, context and resolution. Capture the reusable part of a support exchange.
- [Diátaxis](https://www.diataxis.fr/how-to-guides/) and [Google procedures](https://developers.google.com/style/procedures) guide task scope, sequence and observable results.
- [Carroll, The Nurnberg Funnel](https://mitpress.mit.edu/9780262031639/the-nurnberg-funnel/) motivates realistic work and recovery. [Mayer, Multimedia Learning](https://www.cambridge.org/core/books/abs/multimedia-learning/spatial-contiguity-principle/0824E3ABE3556D77AADBE7714EFA7BCD) informs image placement.
- [GitHub screenshot guidance](https://docs.github.com/en/contributing/writing-for-github-docs/creating-screenshots) and [W3C informative images](https://www.w3.org/WAI/tutorials/images/informative/) inform selective illustration and alternatives.
- [GOV.UK moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing) informs realistic prompts and observing behavior. A model replay is a diagnostic tool, not user research with real customers.
