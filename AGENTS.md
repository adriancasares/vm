# Working in models

Start with the [current status](README.md) and the README in your area. Check
the actual exports and tests before using an API from a design sketch.
`nov25` means historical commit `6e6b7bc`. Port individual pieces where useful.
Keep the current web host, map renderer and workspace intact.

## Parallel work

Pick the row that matches the task. Each row has a separate write area and a way
to test without waiting for another track. For concurrent tasks use separate
branches/worktrees from the same base. Include the paths you own and the
contract you consume or produce in the task description.

| Task | Own these paths | First independently verifiable result |
| --- | --- | --- |
| Playground | `apps/web/app/routes/edit*`, `apps/web/app/editor/`, editor tests | A fake frame receives the newest successful edit. Controls follow its schema, stale replies are ignored and diagnostics leave the previous preview visible. |
| Compiler | `packages/compile/` | A TSX fixture emits importable modules or a file diagnostic per [Compile](packages/compile/src/index.ts). Test in memory. |
| Iframe | `packages/runtime/`, `workers/usercontent/` | Use a static fake parent and [sample messages](packages/compile/test/preview.ts) to mount, re-import and report errors without auth or a database. |
| Host persistence | `apps/web/app/server/`, API routes, migrations and store tests | Preserve API visibility and revision semantics on both existing SQL dialects. Keep draft preview independent of saves. |
| Maps | `packages/map/`, `apps/components/src/map*.stories.tsx` | Exercise a layer or geography in Ladle with keyed values. Test focus, missing values and event IDs. |
| UI | `packages/ui/`, `apps/components/src/ui*.stories.tsx` | Show a control or chart with plain inputs. For params, test local state and a fake [ModelsHost](packages/protocol/src/preview.ts). |
| Dataset reader | `packages/data/` | Use an in-memory DataSource to exercise a v2 manifest, reordered rows and missing IDs. No browser or network needed. |
| Source adapters | One `pipeline/sources/<source>/` per task, including its own test inputs | Emit a [TableFragment](pipeline/sources/contract.ts) with string IDs, provenance and a pinned geography. Use a small local extract. |
| Boundaries and releases | `pipeline/crosswalks/`, `pipeline/validate/`, `pipeline/publish/`, `pipeline/test/` | Check a correction and a redistricting against the [release rules](pipeline/README.md). Generate local output before any upload. |

Directories for planned tasks may not exist yet. Create only the ones your task
needs. The [working examples](examples/README.md) exercise the SDK and public preview. Keep election-specific
model behavior in examples.

## Handoffs

- The host, compiler and runtime share [preview types](packages/protocol/src/preview.ts).
  Compile in the browser or Worker. Run artifact code only inside the sandbox.
  The frame loads SDK modules, shapes and tables directly. Keep trusted labels,
  credentials and auth in the host. Use one React instance per frame.
- Map and UI take plain inputs. Neither imports data or the other. UI can
  import protocol types. Map [values](packages/map/src/values.ts) use geometry
  IDs or arrays in geometry order. A table's row order carries no such guarantee.
- Pipeline and reader share [Manifest](packages/data/src/index.ts). Keep data
  framework-free. The map accepts the shape index structurally. Production
  libraries never import app, worker or pipeline internals. Tests may read
  checked-in story fixtures.
- When changing a shared type, update its example and check both consumers.
  Prefer additive changes. Coordinate incompatible changes in a separate
  contract change first. Avoid private copies of boundary types.
- Assign one integrator per overlapping change to route registration, package
  exports, shared fixtures, workspace scripts or CI. Keep stories and source
  fixtures in separate files. For dependency changes edit the owning package,
  regenerate the lockfile with the pinned pnpm and re-run after merging.
  Preserve unrelated edits. Never hand-merge generated output.

## Verification

Run from the root after `pnpm install --frozen-lockfile`.

| Area | Checks |
| --- | --- |
| Protocol, compile, data and pipeline | `pnpm contracts` for the current contracts. Add implementation tests in the owning package as it grows. |
| Map and stories | `pnpm --filter @models/map test`, `pnpm --filter @models/components typecheck`, `pnpm --filter @models/components build` |
| Playground | `pnpm --filter web playground:build` then `pnpm --filter web playground:test`. See the [Worker guide](apps/web/playground/README.md) for Chromium setup. |
| Web | `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web build` |
| Integration | `pnpm typecheck` and `pnpm test` cover the workspace. CI also builds both apps. Main targets `models` when the Cloudflare secret is configured. Use `pnpm deploy:preview` for local deploys to `models-playground`. |

In your handoff list what now works, tests run, any simulated inputs and what
still needs integration. Update the owning README when a sketch becomes real.

## Cloud sandboxes (Boat)

Use a Boat sandbox for builds, tests, untrusted code, Docker, and long jobs. Never run them on this computer.
Docs: https://docs.boat.dev/llms.txt. Prices and limits: run `boat limits`; never quote prices from memory.

- Create: `id=$(boat new --json | jq -r 'select(.event=="ready") | .id')`
- One-shot job: `boat run --push . -- npm test` (new sandbox, run, cost, delete; exits with the test exit code)
- Run: `boat exec "$id" --cwd my-app "npm test"` (30 s timeout; `--timeout 0` = no limit)
- Server: `boat exec "$id" --detach "npm run dev"`, then `boat exec "$id" --status <pid>`
- Copy files: `boat push "$id" ./my-app` (git-tracked files, to /home/user/my-app) or clone the repo inside the sandbox
- Public URL for a port: `boat ssh "$id" "host 3000 --private"`
- Always pass the sandbox id. `current` does not work in a non-interactive shell.
- When done: `boat stop "$id"` (keeps the disk for at least 14 days) or `boat delete "$id" --yes` (erases it)
