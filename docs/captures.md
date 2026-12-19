# Capture provenance

The viewer ships text emitted by a real Rattle compiler on x86-64 Linux. Each example includes its exact source, specifications, proof configuration and original log. The commands below reproduce the same obligations. Absolute paths, invocation IDs, goal order and solver choices can vary.

The Rattle source and library came from [anthropics/rattle at 3237c14](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56). The compiler was a prebuilt binary from the unofficial [rattle-tools release 0.1.0](https://github.com/rattle-tools/rattle-toolchain/releases/tag/v0.1.0), SHA-256 `f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0`. The compiler itself was not bootstrapped for this capture. Neither it nor a proof cache ships with the viewer.

| Capture | Actual check | What it demonstrates |
| --- | --- | --- |
| [neon](../examples/neon/diagnostic.log) | Bazel rejection of the Rattle Arcade target `//controls/bad:bad` | The broken brightness limit meets a branch with signal 226. [Source credit](../examples/neon/LICENSE) |
| [counter](../examples/counter/diagnostic.log) | Contracts and theorem stages | Addition, subtraction, return and division. The caller's available assumptions change between goals. |
| [open](../examples/open/diagnostic.log) | Contracts and theorem stages | No default tactic. Two open goals have no reported model. |
| [alpha](../examples/alpha/diagnostic.log) | Contracts and theorem stages | A deliberate change to the Rattle Image kernel returns alpha 255. The solver omits values for 74 terms. [Source credit](../examples/alpha/LICENSE) |

For the final three captures a local wrapper printed the two initial stage names. The compiler ran its contracts and theorem stages against the checked Rattle core without `--trial`. The failures precede a final program verdict. The default tactic in the counter and alpha examples is the one distributed in the core library.

The [two smaller fixtures](../test/fixtures) are also real captures from the Rattle Mutate audio example. One is a type mismatch, the other an impossible closed postcondition with no input assignments. They are used only in tests. The [MIT credit](../test/fixtures/LICENSE) accompanies them.

## Reproduce on a trusted checkout

Follow [the upstream build instructions](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md#building-from-source) to prepare the toolchain. Use an isolated workspace with a private cache and trusted samples. Set `RATTLE_HOME` to the upstream checkout containing its `rattle/` directory.

Each of these targets intentionally fails. Run them individually from the `examples` directory. For a different target, replace `//counter:counter` with `//neon:bad`, `//open:open` or `//alpha:image_kernels`.

```sh
cd examples
bazel build --override_module="rattle=$RATTLE_HOME/rattle" \
  --color=no --curses=no //counter:counter > counter.log 2>&1
node ../bin/rattle-debug.js counter.log --source counter/src/lib.rt --html inspect.html
```

Inspect the log before interpreting it. A missing dependency or toolchain failure can also cause a nonzero build status. The compiler's original check for neon used a different package path from this copied example.
