# Starter tasks

Choose one of these small changes and check [open issues](https://github.com/fellowship-dev/fellowship-help/issues) for work already in progress. Follow the [contributor guide](../CONTRIBUTING.md) and use [Cove Ferry](setup.md#try-cove-ferry-locally) for examples.

## Test keyboard focus when switching articles

An editor who picks a guide with the keyboard should be able to start editing immediately. The article list rebuilds when the selection changes. That can leave focus on the page instead of the selected title.

Extend the Studio walk in [test/walk.mjs](../test/walk.mjs). Use the keyboard to open **Articles** if collapsed, select a different guide and press Enter. Check that the title contains the selected question and has focus. Repeat at 390 × 844 and 1280 × 800. On the narrow screen, check that the article list closes.

To verify the test, temporarily omit the title focus call in [public/studio.js](../public/studio.js). The test should fail even though the article still opens. Restore the call and confirm the test passes.

## Check the Spanish version of a guide on a narrow screen

Extend the [demo walk](../test/demo.mjs) with an isolated Spanish fixture. Use a long question, a two-line topic and a multiword section heading. Verify the heading and links at 320 and 390 pixels wide. Check that the full title wraps and the copy button stays reachable. Save the viewport captures in `test-results/`.

Verify the check by temporarily setting a fixed width of 480 pixels on the article in the test browser. The test should fail on both narrow screens.
