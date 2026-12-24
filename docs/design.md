# Keeper design system

A reader should find an answer quickly. An editor should know exactly what will go public. The lighthouse belongs to the default identity and can be turned off independently of a tenant logo.

## Building a view

Load [system.css](../public/system.css) first. It owns the marine ink, warm paper, white surfaces, signal orange, sea green links, spacing scale, corner radii, elevation, focus ring, controls and typography. Use the serif for the question and titles, the sans for reading, forms and navigation. Use the existing primary button for the action that advances a task. Keep all other actions quieter. Never rely on a color alone to communicate state.

| Surface | Owner | Rule |
| --- | --- | --- |
| Identity | [Reader header](../public/header.js) and [mark](../public/mark.svg) | Use the same header in the isolated Studio preview. Keep links legible with light or dark tenant colors. With several languages the header lists them as plain links. |
| Reading | [Reader layout](../public/reader.css) | Give search the full mobile width. Collapse the introduction while typing. Put the answer first for a single section. |
| Editing | [Studio layout](../public/studio.css) | Keep the question and answer together. Keep the primary action in sight at both widths without a scroll. After a publish the next waiting draft is offered beside the public link and becomes the one primary action. Studio never opens it by itself. A status message never moves what is already on screen: on the sign-in card it lies over the page under the header, no taller than the gap above the card. Show the publication consequence next to Publish. Show what an edit changes for readers above the finished text, removed words struck through and new ones underlined. Show a translation beside the published original, and under it on a narrow screen. Say each language’s standing in words on its chip. Name a language by its own name where a person picks it and in the interface language inside a sentence. |
| Media | [Shared media](../public/media.css) | Contain images, video and diagrams within the text width. A table wider than the text scrolls in its own box, which the keyboard can reach, and a shaded edge shows that more columns follow. The page never scrolls sideways. |
| Consent | [Consent page](../src/consent.js) | Reuse the sign-in surface. Say in this order which help center, which account, which app, what it can do, what it cannot, and how the connection ends. Then the two choices. Keep the redirect address, the scope and the app’s unverified name in **Details**, closed and below the choices. An app that returns to another site has its host named before the choices. With **Details** closed the page fits a 390 × 844 screen on the fictional ferry with one language, in each shipped language and for either kind of app. Several languages, a long name or a long address can add a scroll. It works without JavaScript. |

## Rendering and maintenance

The Worker fills named slots in the reader shell once. The server and browser use the same directory, article and heading renderers. They escape dynamic content before interpolation. Copy and voting require JavaScript. Section targets survive without it. Persist identifiers in the versioned article and never recycle a retired number. Previously shared positional links are mapped from the last published snapshot available during migration.

Keep layout rules beside their view. Add reusable control states and visual tokens to the system stylesheet. The page tests guard imports and reject independent palette and typeface declarations. Artwork has its own colors.

Check desktop at 1280 × 800 and mobile at 390 × 844 with [the browser walks](../CONTRIBUTING.md#run-the-browser-walks). Check keyboard selection, focus, the longest available translation and a branded installation. For the README, start a fresh local demo, then run `node test/demo.mjs` with Playwright Chromium available. It updates the fictional article, waits a minute for a guide to come due and writes viewport captures to `test-results/story/`. It also renders a long Spanish guide at 320, 390 and 1280 pixels wide into `test-results/` and fails when a title, link or button leaves the screen. CI runs the same walk against `npm run demo`.
