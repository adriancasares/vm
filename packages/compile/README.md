# @models/compile

[Compile and CompileResult](src/index.ts) are types only. The
[preview fixture](test/preview.ts) connects successful output to the
[iframe protocol](../protocol/README.md) without a browser or transpiler.
Run `pnpm --filter @models/compile typecheck`.

## Implementation target

Use the same asynchronous function in the editor and on Worker saves.
Inputs are source files keyed by relative path plus the entry path. Success
returns a runnable draft, deterministic code hash and used SDK exports.
Failure returns diagnostics with source paths and optional one-based positions.

- Transpile TS/TSX with Sucrase, automatic React JSX runtime, preserved line
  numbers and one ES module per file. Keep relative imports resolvable.
- Allow React, its JSX runtime, supported SDK modules and local files.
  Diagnose other imports. The frame import map supplies a single React.
- Hash the sorted emitted files. Track imported SDK names for the future
  [runtime floor](../../docs/runtime-versioning.md). Coordinate any change
  to persisted hashes with web storage and the sandbox Worker.

Use in-memory files and, as they land, artifacts under `examples/` for tests.
Type checking, rendering, storage and serving belong to other packages.
