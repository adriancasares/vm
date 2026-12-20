# @models/compile

`compile(files, { entry })` transpiles a single TSX/TS/JSX/JS file with Sucrase,
checks static imports and the presence of a default export with Acorn, and
returns diagnostics or a hashed ES module. The sandbox checks the export at runtime.
[CompileResult](src/index.ts) feeds the [iframe protocol](../protocol/README.md).
Run `pnpm --filter @models/compile test`. Multi-file imports and type checking
are future work.

## Editor and host

The editor uses this function for previews. The [host](../../apps/web/app/server/compiled.ts)
uses it for publication and stores successful results in R2 by artifact ID
and source revision hash. Saving drafts works even on a compile error.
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

## Static model input

An optional first line such as `// @market weight polymarket 123` declares
one outcome token (illustrative ID). Compilation preserves the decimal string
in `draft.market`. The authenticated host checks access and sends snapshots
to `useMarket("weight")`. The compiler never contacts a provider.
