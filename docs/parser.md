# What the parser reads

The [shared browser and Node module](../lib/diagnostics.js) parses compiler text. It never loads a Rattle binary, invokes a command from a diagnostic or follows a path named by a log. The HTML viewer renders supplied text as text nodes. Standalone reports embed escaped data and allow only the packaged scripts and stylesheet by digest.

## API

```js
const { readFileSync } = require('node:fs')
const { prepare, rows, contextFor, labelsFor } = require('./lib/diagnostics.js')
const report = prepare([{
  name: 'counter.log',
  log: readFileSync('examples/counter/diagnostic.log', 'utf8'),
  sources: [{ name: 'src/lib.rt', text: readFileSync('examples/counter/src/lib.rt', 'utf8') }],
}])
for (const item of rows(report)) {
  console.log(item.goal.name, contextFor(item), labelsFor(item.goal))
}
```

`prepare` returns the `rattle-debug/v1` JSON structure. Each capture has normalized log text, explicitly attached sources and zero or more diagnostics. Each diagnostic records its function, type, source location, excerpt, available facts, requested definitions and goals. Goal `context` entries are zero-based indexes into that diagnostic's `facts` array. Source and log line numbers are one-based. When a field isn't emitted, the viewer keeps it missing.

## Interpretation

- Headers must identify a function whose tactic did not prove its goals, or whose goals the proof files did not answer. Generic errors are counted separately. The full normalized log includes unsupported messages.
- [Rattle’s fact printer](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/compiler/proving/proof-terms/src/terms/text/known.rt) prints additions and `-- no longer known` deletions. The parser snapshots active entries by name at each goal and resets at each diagnostic. A multi-line record with several branches stays one entry. Users should inspect the diagnostic when a branch says it shares facts with the preceding one.
- Only the explicit [AnTT GoalFails wording](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/antt/crates/antt-elab/src/elab/forms/grind/told.rs) from `grind` or `grind_qf` yields a counterexample. Other tactic formats, incomplete searches and unchecked suggestions stay in the raw diagnostic. A closed failed goal with no printed assignments has a separate status. The viewer does not reconstruct omitted terms, simulate programs or infer unreported input paths.
- The label `result` is assigned only to a direct result alias from the printed goal. Function labels such as `cond(…)` abbreviate printed terms. Select one to view the full expression. The bit marks show an unsigned eight-bit rendering of an integer in 0…255, independent of its declared type.
- Source association looks for an exact path, a matching suffix or a shared basename and requires a unique match of all printed excerpt lines after stripping outer whitespace. Source outside that excerpt can still differ. The log remains the authority for displayed values.
- The parser normalizes terminal colors and line endings. Wrappers that rewrite indentation, interleave diagnostics, truncate a log or prefix every line may obscure the structure. Empty scans have no implication about proof success. Text parsing cannot authenticate whether a supplied log came from Rattle.

Inputs are capped at 4 MiB combined, 64 files and 1,024 goals. A file may contain at most 100,000 lines and a line at most 131,072 characters. Each log is limited to 1,024 recognized diagnostics, 8,192 top-level facts and 120,000 active fact references summed across goals. A Markdown export may contain up to 8,388,608 characters. Inspect large builds in smaller, complete diagnostic blocks.
