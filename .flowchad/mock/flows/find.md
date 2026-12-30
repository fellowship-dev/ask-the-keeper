# Change a sailing

- **Value moment:** See how to change a ticket before departure (`find.guide`).

The search path, starting on the home page with the public catalog loaded.

```mermaid
stateDiagram-v2
    state "find.home<br/>Browse help" as home
    state "find.results<br/>Suggestions" as results
    state "find.miss<br/>No matches" as miss
    state "find.guide<br/>Read an answer" as guide
    [*] --> home
    home --> results : type sailng
    home --> miss : type zeppelin
    miss --> home : clear search
    miss --> results : replace with sailing
    results --> home : clear search
    results --> guide : choose a suggestion
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `find.home` | Search and topics | Directory |
| `find.results` | Matching titles and snippets, or the closest guides when none has every word | Results with links |
| `find.miss` | No guide matched, a way back and the topics | Clear button above the directory |
| `find.guide` | Article and related guides | Article heading |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `find.home` | `find.results` | you: type sailng |
| `find.home` | `find.miss` | you: type zeppelin |
| `find.miss` | `find.home` | you: clear search |
| `find.miss` | `find.results` | you: replace with sailing |
| `find.results` | `find.home` | you: clear search |
| `find.results` | `find.guide` | you: choose a suggestion |
