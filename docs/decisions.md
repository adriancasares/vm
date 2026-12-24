# Decisions

Short log of design decisions, with the reason and what we rejected. Add to it
when something is settled; mark superseded entries rather than deleting them.

## Platform

**The notebook is the working document.** Markdown orders blocks, explicit
inputs connect them and TOML records dataset references. Authors own source,
analysis and the choice to publish. Models manages revisions, validation,
run coordination, result storage and sharing. Git remains optional. A
notebook can live alongside others in one repository.

**Compute runs on a paired device.** The initial implementation supports
DuckDB SQL and Python in disposable containers. Visualization code runs in
the browser sandbox. Promotion creates an independent snapshot. See the
[notebook guide](notebooks.md) for the current limits.

**Artifacts are React code, written by people or their coding agents.**
A small typed SDK is what lets an agent build a forecast in minutes. Product
features (swingometer, compare view) are artifacts, not built-ins. No
drag-and-drop builder; Claude is the no-code layer.

**Artifact code runs in a sandboxed iframe.**
The iframe owns its `<canvas>`: user code computes colors and deck.gl uploads
them to the GPU inside the frame. Nothing rendered crosses back to the host.
Remote-dom (serialize the tree, render in the host) would mean shipping colors
every frame and driving deck.gl remotely. It's for non-browser hosts or
untrusted-pixel UIs, neither of which applies. If we ship a mobile app, use a
WebView running the same runtime.

**Data never crosses `postMessage`.** The iframe fetches Arrow tables and shapes
from the data CDN itself. Messages are small: code/revision, params, theme in;
ready, errors, console, params schema, param changes, resize out. (For scale,
county RGBA is ~13 KB and precinct ~680 KB, so even if we needed to, it'd be fine.)

**Trusted chrome lives in the host, around the frame.** Params panel (drawn from
the iframe's `paramsSchema`), share/fork, the "Model, not results" label.
User code can't draw or fake these.

**One shared sandbox origin on a separate registrable domain.**
`models-usercontent.com/a/{id}/…`, not a subdomain of the main site and not one
subdomain per artifact. There's nothing secret on that origin. Mitigations for
artifacts sharing it: service workers are blocked (reject requests with
`Service-Worker: script`), user files only under `/a/{id}/`, SDK storage helpers
namespace by artifact id, storage documented as not private. URL building lives
in one function so per-artifact subdomains stay a cheap switch.

**Transpile-only with sucrase, no bundler.** Imports resolve through an import
map; each user file is its own ES module served by path, so relative imports
work natively. Sucrase preserves line numbers, so stack traces are right
without source maps. Runs in the browser, Workers, and DOs.

**One React, provided by the runtime.** `react` resolves only via the import
map; bundling a second copy breaks hooks. Compile rejects other React sources.

**Hot reload = re-import + re-render, not Fast Refresh.** SDK modules (dataset
caches, geometry, GPU buffers) are never reloaded; params live in the URL; only
the user component's local state resets. An error boundary keeps the last good
render on screen and reports the error.

~~**Durable Objects for writes and live editing; reads never touch them.**
One `ArtifactDO` per artifact: source files (SQLite), revisions, pointers,
WebSocket fan-out to draft viewers.~~ Superseded by the SQL store below.

**One SQL database behind a portable `Store`; files in R2.** Artifacts,
revisions, sources, and users live in D1 through Kysely. The store sticks to
SQL that runs unchanged on SQLite-family and Postgres (app-generated text ids,
integer-ms timestamps, JSON as text, no interactive transactions since D1 has
none), and its contract tests run on both SQLite and PGlite. Moving providers
means swapping the Kysely dialect, not rewriting queries; data migration isn't a
goal. Revision files are written to R2 and served from the edge; viewer reads
never touch the database except the published-pointer lookup behind a cached
shell. A Durable Object returns later only for live-edit WebSocket fan-out, with
no storage.

**The host and the API are one Worker (`apps/web`).** React Router v8 SSR pages,
`/api/v1/*`, `/api/auth/*`, and later `/og/*` share one deploy, one database
handle, one session, one origin (no CORS). `/api` is versioned so agents don't
break when the site ships. The sandbox domain stays a separate tiny Worker with
no auth secrets or write access: a security boundary, not a scaling choice.

**Better Auth for sign-in.** Google provider; sessions verified from an
encrypted cookie cache (`jwe`, 5 min) so most requests skip the database; its
tables go through the same Kysely connection, so they're as portable as ours.
Agents use API keys as `Authorization: Bearer`. Cookies live on `models.app`
only; the sandbox domain never sees them. Dev-only email sign-in on localhost
when Google isn't configured.

**Every revision is immutable; only pointers move.** Code hash = sha of compiled
files. `/a/{id}/@{hash}/*` is `immutable`. "Latest published" is a pointer in the database;
the shell HTML that resolves it is cached `s-maxage=60, swr` and purged on publish.

**Params go in the iframe's hash fragment; the host page uses query params.**
Fragments don't fragment the HTML cache; crawlers need query params on the host
URL to get the right link-preview image.

**Runtimes are versioned bundles kept forever; artifacts store a semver range.**
See [runtime-versioning.md](runtime-versioning.md).

**Agents edit one draft at a time.** The [HTTP and MCP editing operations](../apps/web/README.md#editing-a-model-url)
target the owner's saved draft when authorized. Otherwise a public release
can be edited in an isolated one-hour copy. Every save checks the draft
hash. Applying a copy checks both the reviewed revision and the original
draft. Publishing stays with the owner.

## SDK

**Components don't depend on the dataset.** `<Fill values={…}>` accepts a
Record keyed by id, a Map, a function, or a typed array aligned to the
geometry. Geometry belongs to `map` (`geography="county"` or custom topojson).
`@models/data` is optional. This gives bring-your-own-data on day one.

**Per-unit arrays never go through React state.** Components cache by array
identity and re-upload only colors. Dev mode warns when a same-length array is
new every render (usually a missing `useMemo`).

**No module-level singletons in map/ui.** Several maps per page (small
multiples, compare). Shared caches (geometry, dataset) are fine; per-map state
lives in context.

**Declared params (`useParam`) are the unit of interactivity.** They sync to the
URL, drive the host's params panel, and are overridable by embeds.

**Congressional districts are a first-class level** alongside state and county,
with crosswalks — not a Maine/Nebraska special case.

**The map renders with WebGL2 through deck.gl.** Our code hands deck.gl data
and layers and never touches GL directly; no hand-written GLSL-only shaders, so
a backend switch stays a config change. Small multiples share one GL canvas
with a view per map (browsers cap live WebGL contexts at ~16 per page).

**The data layer stays framework-free** so it runs in workers (simulations),
on the server (link previews), and in tests.

## Product

**Model, not results.** Projections are labeled automatically in the frame and
in link previews; users can't turn it off.

**No live election-night results.** Different business (AP licensing). We do
certified results and models. The [proposed replay pilot](roadmap.md#5-election-replay-and-live-pilot)
starts with simulation. A live service would require revisiting this decision.

## Rejected / deferred

| Idea | Status | Why |
|---|---|---|
| remote-dom rendering in host | rejected | GPU map must render where the data is |
| Subdomain per artifact | deferred | Shared origin is fine with SW blocked; switch later if private data needs it |
| DO serving viewer reads | rejected | Single-location, serialized; use R2 + edge |
| DO-per-artifact storage | superseded | Portable SQL store; DO only for live fan-out later |
| Separate API Worker | rejected | Same DB, session, and origin as the SSR host; one deploy |
| Hand-rolled JWT auth | rejected | Better Auth gives stateless cookie sessions + API keys with portable tables |
| Bundling user code | rejected | Import map + per-file modules is simpler and cacheable |
| Arbitrary npm imports | deferred | Curated set first; maybe esm.sh later |
| React Fast Refresh | rejected | Painful in a sandbox; remount is good enough |
| CLI | deferred | Web editor + HTTP API first |
| Real-time co-editing | deferred | One editor + live viewers first |
| Precinct data | deferred | Large and messy per state |
| Separate light/full runtimes | rejected | Import map only loads what's imported |
| WebGPU rendering | deferred | deck.gl support experimental, uneven browser support in sandboxed iframes; WebGL2 covers our needs |
