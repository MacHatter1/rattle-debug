# <img src="docs/icon.svg" width="42" alt=""> Sidewinder · Rattle Debug

**Read a failed proof beside the line that caused it.**

Sidewinder turns [Rattle](https://github.com/anthropics/rattle) diagnostics into a local explorer. Move between goals, inspect the assumptions available on each branch and see concrete solver values when the compiler supplies them.

**[Inspect the failed proofs ↗](https://machatter1.github.io/rattle-debug/)** &nbsp;·&nbsp; [Import a build](#inspect-a-build) &nbsp;·&nbsp; [Real compiler captures](docs/captures.md)

[![Following a failed return condition from source to the solver’s local assumptions](docs/demo.gif)](https://machatter1.github.io/rattle-debug/)

## Try the examples

Open [index.html](index.html) locally to inspect eight real obligations from five functions. The examples work offline without a compiler or server.

1. In `neon_fixed`, the condition asks for **224** when the signal is **226**. The model gives **0** for the result. Select any number to see the original solver expression and all five bindings.
2. Press **J** to move to `nudge`. Open **Assumptions** and step through the next two goals. The addition assumes `rising ≡ true`, the subtraction assumes `false`, and the return goal joins the branches.
3. Select **No model**. The two `bump` obligations need answers. Neither has a reported counterexample.
4. Select **All**, then `duotone`. Expand the bindings. The solver says 74 additional terms have values but leaves them out. The viewer keeps that gap visible.

A counterexample here belongs to a proof obligation under its local assumptions. A weak invariant or incomplete contract can admit states that would never occur during execution. The viewer reads text and neither runs the program nor checks the proof.

## Inspect a build

Choose **Open log**, paste a diagnostic or drop a log file, and optionally attach matching `.rt`, `.rs` or `.antt` sources. Use the original revision. Matching checks the filename and compiler excerpt, so a later edit outside the excerpt can go undetected. You can also attach a source after importing the log.

**J** and **K** move between goals. **1**, **2** and **3** select Source, Assumptions and Diagnostic. Press **/** to search by function, source, obligation, claim or model value. Press **?** for the guide.

**Export** saves the full JSON report, Markdown for filtered goals or a clipboard summary. All processing stays local. Paths, logs and source may contain private information. Review them before sharing.

## Use the CLI

Node 22.12 or newer is sufficient. The CLI has no runtime dependencies.

```sh
node bin/rattle-debug.js examples/counter/diagnostic.log \
  --source examples/counter/src/lib.rt \
  --html report.html --json report.json --markdown goals.md
```

Open `report.html` on its own. It contains the interactive viewer, the supplied log and any attached files. It requires no connection back to this checkout.

For a log already on disk, use `-` to read stdin or emit one output to stdout.

```sh
node bin/rattle-debug.js - --json - < examples/open/diagnostic.log
node bin/rattle-debug.js examples/neon/diagnostic.log --require-goals
```

Repeat `--source FILE` for multiple files. Existing outputs are preserved. Without an output option, the CLI prints a summary. Exit status **0** means inspection completed, **1** means `--require-goals` found no recognized goals and **2** reports a usage or processing error. None is a verifier verdict. Preserve the original build status separately.

## Evidence and scope

The parser recognizes the Rattle research preview's text for unanswered goals and tactic failures. It follows the compiler's additions and removals of assumptions and preserves joined branches. Only an explicit supported solver report that the hypotheses hold and the goal fails can produce concrete bindings. Other diagnostic forms remain accessible in the log.

See [capture provenance](docs/captures.md), [parsing and data limits](docs/parser.md) and [the raw examples](examples). The project is independent of Anthropic. Use Rattle only with trusted code in an isolated environment, per the [upstream warning](https://github.com/anthropics/rattle#rattle).

## Development

```sh
npm test
npm run check:examples
npm ci --ignore-scripts
npx playwright install chromium firefox webkit
npm run test:browser
DEBUG_BROWSER=firefox npm run test:browser
DEBUG_BROWSER=webkit npm run test:browser
```

Tests cover the parser, the CLI, offline HTML export, keyboard and touch interactions, source mismatch handling, browser imports, JSON downloads, narrow layouts and automated accessibility checks. Regenerate the embedded examples with `npm run examples` after replacing a capture.

[MIT license](LICENSE). Example directories preserve their source credits.

---

[Three-step tour](https://machatter1.github.io/rattle-arcade/guide/#debug/1) · [Rattle Field Guide](https://machatter1.github.io/rattle-arcade/guide/) · [Related project · Boomslang (Rattle Lens)](https://github.com/MacHatter1/rattle-lens)
