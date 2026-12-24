# Move your guides in

You have guides in another help center, a wiki or a folder. Give this page to your own agent, with the export and [a connection](../../docs/setup.md#bring-your-own-agent). It saves private drafts. Nobody sees one until a reviewer publishes it.

The help center has no importer of its own. It reads no other service and stores no key for one.

## What you need

- The guides as files, each with its title, its text and its old address. HTML, Markdown and JSON all work.
- The right to use the text and the pictures.
- A reviewer with time to read each draft. Old guides are often out of date, and moving is a good moment to find out.

## Steps for the agent

1. **Read everything first.** Call `list_drafts`, so that nothing is created twice. List every guide of the export with its topic. Leave out guides marked as drafts, internal or archived, and name them in the report.
2. **Give each guide an address.** Up to 80 lowercase letters, digits and hyphens, such as `change-sailing`. It never changes, so use the task and no dates or numbers from the old system. Keep a table of the old address and the new one.
3. **Convert the text.** The reader shows paragraphs, `##` headings, `- ` bullets, **bold**, `code`, links and pictures. It has no tables, numbered or nested lists, third-level headings, quotes or HTML. Write numbered steps as paragraphs that start with a bold number and task. Turn a table into bullets that repeat what each column means. Keep every fact, number and warning. Change no meaning and correct nothing: put what looks wrong or out of date in the report.
4. **Point links at the new addresses.** Replace a link to a guide you move with `/a/ADDRESS` from the table. A link to a guide you do not move, or to a place in the old help center, goes in the report.
5. **Handle pictures.** The help center shows pictures only from its own `/media/` folder, and an agent cannot upload there. List each picture with its guide, its file and its alt text. Put nothing in the draft where the picture was, unless the text makes no sense without it. Then say so in the report.
6. **Save one draft per guide** with `slug`, title, body, category and keywords. Use the words of the old title as `keywords` when you changed it. Give the old address in `sources` and say in `reason` that the guide was moved. When an address is taken, find that guide in `list_drafts` before you do anything else.
7. **Check your work.** Call `list_drafts` again. Compare the number of drafts with your table, and confirm that every `/a/` link in them is an address in the list.
8. **Report** the table of addresses, the guides you left out, the links and pictures that need a person, and every statement that looked wrong.

## After the reviewer publishes

- Add the pictures and check the guides that needed them.
- Redirect each old address to the new one, from the table. The old help center or your domain does that. Ask the Keeper only redirects [its own previous hostname](../../docs/setup.md#move-a-help-center).
- Move translations last. A translation is saved against a published original, so publish the originals first. Then follow [Translate with an agent](../../docs/setup.md#translate-with-an-agent) and use the old translation as the text.
- Name [the sources](sources.md) each guide rests on, so that the next change finds it.

Votes, views and the history of the old help center do not move.
