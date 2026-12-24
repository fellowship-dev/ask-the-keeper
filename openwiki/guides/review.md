# Review an article after a product change

To have the help center itself mark the guides that rest on a changed file or decision, use [sources](sources.md). It needs no index beside the guides. The offline check on this page is for a team that keeps its decisions in a private wiki and compares them with a downloaded catalog. It also finds links to withdrawn and newer guides, which sources do not cover. Do not keep the same dependency in both.

Keep a separate private wiki per tenant in a private repository or storage directory. In it, maintain a source page per decision with requirement, reason, evidence, affected roles, owner, date, stable ID, revision, previous revision and successor. Keep older reasoning. Link screenshots and recording timestamps privately. Store internal tags here. Article keywords are public.

Maintain this small JSON index beside the pages. The example timestamps stand for the numeric updated field from GET /api/public. Record it only after checking the published revision.

~~~json
{
  "sources": {
    "cutoff": {"revision": 3, "page": "decisions/cutoff.md"}
  },
  "guides": {
    "change-sailing": {
      "updated": 1780496000000,
      "verified": {"cutoff": 3},
      "tags": ["rebooking"],
      "trial": "trials/change-sailing.md"
    }
  }
}
~~~

Download the same tenant's public catalog to a private file. Run from the checkout with Node.js 22.19 or newer:

~~~sh
node scripts/review-guides.mjs /private/wiki/index.json /private/catalog.json
~~~

A revision change flags every guide pinned to the old value. For replacement decisions add `supersededBy` with the new source ID to the old record. Missing evidence, changed articles, absent sources, withdrawn targets and links to newer articles also need review. Use relative links such as `[Find your pass](/a/find-ticket)`. Only rendered relative article links participate. Check anchors and absolute links manually.

The command prints the queue and exits 1 for findings. It makes no writes. A newer target is a review signal. Verify what changed before rewriting. Read the old and new decision, test the affected branch, update the draft if necessary, and record the independent result. Advance evidence pins only after verification. For a newer target, store its exact updated value under `reviewedLinks` on the referring guide, keyed by target slug. Keep a dated disposition in the wiki. A later change raises a new finding. The script has no scheduler, repository watcher or access to the private wiki over MCP.
