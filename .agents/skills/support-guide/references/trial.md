# Independent trial

## Private setup

Write down the outcome before asking anyone to test. Use a new test tenant, a resettable local fixture or an isolated copy approved for this purpose. Reproduce the original blocker. Record app build, browser, width, language, permissions, starting data, article revision and how to reset. Keep user content and real credentials out. If a live external step is unsafe, use approved simulated responses or stop. Never make a real payment, send a message or sign a document for a guide test.

For each case, keep a private scorecard with:

- Starting symptom and state. Include a plausible distractor.
- Allowed resources and exact limit on actions.
- Observable success predicate and where to verify it independently. Include forbidden outcomes, e.g. a duplicate request.
- Expected alternative if the reader lacks permission or a prerequisite.
- State reset and evidence to collect. For branching scenarios, reveal only the state actually reached.

## Reader packet

Use a **new, context-free** subagent for each trial when available and permitted. Disable inherited history and memory. Do not give the reader the skill, implementation, evidence folder, expected result or evaluator's reasoning. Isolate their access to an ordinary user surface. A separate human can take this role. Record the limits if isolation is instruction-only.

Copy this prompt, filling in the brackets. For discovery give only the help homepage, then run a separate direct-link trial if discovery fails. For unpublished work use a clean rendered preview or the exact reader text and safe media. Give neither the expected article title nor the correct branch in discovery.

> You are [role] using [device/language]. [Natural description of what just happened and what you want.] Start at [ordinary starting state]. You can use [help entry point and permitted fixture]. Stay within [limits]. Work from what you can see and the supplied help only. Do not inspect source, internal notes or other sites. Do not guess. Record each search, action, visible result and the guide passage you relied on. If you get stuck, stop at the first missing fact. Show what you accomplished, what remains uncertain and how you can tell.

Do not answer questions, hint, redirect or rescue during a scored attempt. If the reader requests a screen, return only the corresponding fixture observation. A reader who saw the fix cannot validate it cold.

## Score from observations

Record one line per attempt: revision, case, reader, mode, discovery words and rank, actions, elapsed time if measured, last observable state, first blocker, unsafe action, evidence and verdict. Keep a different row for a retest.

| Verdict | Required evidence |
| --- | --- |
| Completed | A fresh reader independently reached the predefined end state in a runnable fixture. Verify the resulting state outside their narrative. |
| Correct handoff | The intended outcome was a safe stop. The reader identified the right recipient and minimal evidence, avoided the forbidden action and did not claim completion. |
| Blocked | Could not find the answer, guessed, needed help, took an unsafe step, chose the wrong branch or lacked the required proof. |
| Untested | No independent attempt, inaccessible fixture or missing permission. |

**Mode matters.** A text walkthrough can establish comprehension. A screenshot exercise can establish recognition. Neither proves a live workflow. A correct calculation on a new example can establish an explanatory article's goal. Report discovery, comprehension, execution and handoff separately. A simulated handoff never proves the provider resolved the case. Real customer validation requires an actual customer.

## Example scorecard for the ferry fixture

Set a simulated terminal clock and restore a fictional ticket before each attempt. For the example in article.md the fare is unchanged. Privately expect exactly one active replacement pass for the chosen departure when 45 minutes remain. The original pass must be inactive. With 20 minutes left expect the reader to stop and ask the counter without buying another ticket. If the fixture cannot show pass status, mark execution untested. A correct verbal prediction is not a changed booking.
