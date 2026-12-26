# apps/web

The [standalone playground](playground/README.md) runs editable drafts on a
dedicated static Worker. Its build, deploy and test commands are independent
of the authenticated app below. The host saves source drafts and compiles each release.

The trusted host on the main domain (`models.app`), **and** its API. One
Cloudflare Worker: React Router v8 (framework mode) server-renders the host
pages, `/api/*` lives in the same app, Better Auth handles sign-in. First-party
code, so it imports the SDK directly where it needs it; artifact code runs
in the sandboxed iframe served by `workers/usercontent` (a separate Worker on a
separate domain — never folded in here).

## Stack

| Piece | Choice |
|---|---|
| Framework | React Router v8 framework mode, SSR, `@cloudflare/vite-plugin` (dev runs in workerd) |
| Database | D1 via Kysely, behind `Store` (`app/server/store`) |
| Files | R2 (`ARTIFACTS` binding) |
| Auth | Better Auth: Google provider, encrypted cookie cache (`jwe`, ~5 min), API-key plugin for agents |
| Tests | vitest; `Store` contract suite runs on SQLite (better-sqlite3) **and** PGlite |

## Local CLI previews

[Build the CLI](../../packages/cli/README.md) and open
`/notebook/local/:project/:block?` from its report. Old `/preview/` links redirect here. The main Worker supplies the
session, page, compiler and sandbox URL. The browser pairs directly with
the local daemon. A preview ID only routes requests. First use exchanges a
ten-minute, single-use URL fragment on loopback. Opening a clean URL in a
new profile shows **Request pairing code**. A user-initiated POST to
`/pair-code` prints an eight-digit code in the matching terminal via its
registration socket. The response has no code. The browser redeems the code
via the same loopback `/pair` endpoint as the fragment. This requires the
updated CLI and daemon. Stop older preview commands and restart after upgrading.
Each notebook has a private
grant stored in the browser and outside the checkout in a user-only directory.
The browser derives a bearer token for the current daemon using HMAC-SHA256
over its random nonce. The host API never receives these credentials.
Edit, run and publish permissions last only while a terminal is open.
Unless it uses `--read-only`, the CLI includes the source and its revision in the
paired response. Browser saves go to the loopback `/edit` endpoint. A 409
means the files changed on disk. The shared editor keeps the unsaved draft.
The untrusted frame
gets the selected table via the existing preview channel. It receives
neither the pairing token nor the session. Deployed previews require a matching
[usercontent build](../../workers/usercontent/README.md).

The local Publish dialog looks up pages by release ID from the project’s
`models.toml` and older browser receipts. New pages go through
**Choose how to share** before confirmation. The opening view is independent
of full notebook access. Existing pages go straight to confirmation with
their current title, visibility and access. **Sharing settings** opens an
optional draft for updates, with the opening view fixed. Applying changes
refreshes the local review. The update receipt is the third step.
Full and reproducible plans retain the complete notebook even when the
link opens a visualization or dataset. A presentation shares the CLI's
projected report or just the requested result. Review reads the local
plan and compares content digests against the current page. The file list
shows new, changed and deleted files and tables first, followed by
unchanged and excluded items. Included rows preview source or sample data
on hover, focus or tap. The final button names the audience and confirms the
upload. The CLI records the destination after a successful release.

After confirmation the signed-in browser calls `/api/v1/cli/plan`, uploads
missing Arrow ranges to `/api/v1/cli/part` in chunks up to 4 MiB, then calls
`/api/v1/cli/finalize`. The host checks ownership, revision, byte counts,
SHA-256 and Arrow framing. New local releases use the verified Arrow objects
directly. Their internal source key has a `local:` prefix and has no editable
notebook or working run. Existing draft-backed publications keep their
revision checks. The owner-only `GET /api/v1/cli/destinations` accepts up to
25 release IDs and returns current settings and content digests for comparison.
The public response excludes these digests.
On retry, the same owner can reuse uploaded parts and completed tables.
Plans expire after an hour. Configure a one-day R2 lifecycle rule for
`staging/cli/` to remove abandoned uploads and expired plans. Keep
`releases/cli/` durable for retained results, forks and published versions.

Run `pnpm --filter web local:test cli-preview.spec.ts` with Bun, the compiled
binary, uv and Playwright Chromium. It uses an isolated daemon on a temporary port. This uses the local sign-in form,
creates unlisted test versions in local storage and checks the reader in a
fresh browser context after closing the CLI.

## Notebook development

See the [notebook guide](../../docs/notebooks.md) and
[personal worker](../../workers/local/README.md). Migrate the local database
before starting the host. The browser saves complete private source snapshots
to `/api/v1/notebooks/:id`. A stale revision returns 409. A run request on
`/api/v1/notebooks/:id/run` targets a saved revision and one registered
worker. The host builds the plan and checks input visibility. Run history
retains the resolved versions after the worker completes.

For targeted runs the host [checks upstream snapshots](app/server/incremental.ts)
at claim time. It keeps the full plan for retries and records which producer
runs supply the current lease. The worker receives the remaining steps and
only their required inputs. Reused tables are private frozen Arrow aliases.
The host rechecks input visibility and retention before serving each alias.
**Run all** always executes the full plan.

The editor adds `&labels` to `GET /api/v1/notebooks?input=…` to receive
`{ status, labels }` together. Labels contain filenames and dataset titles
only for references the signed-in user can read. Without that flag the
endpoint returns just the version map.

A session can manage devices at `/api/v1/workers` and runs at `/api/v1/runs`.
Each worker claims runs with its own credential. A device must hold a current
lease to complete a run. While running it reports a phase (`inputs`,
`container`, `step` with the step ID, `uploading`) and on completion the
milliseconds per step. Runs record when they were claimed and finished.

`/api/v1/events` is a WebSocket held by one `RunEvents` Durable Object per
owner, using the hibernation API. Workers connect with their bearer credential
and get `wake` when a run is queued for them. Notebook tabs connect with the
session cookie from the site's own origin, get `runs` when that notebook's runs
change and `presence` listing the workers holding a socket. Messages are only
hints to re-read over HTTP. Without the binding (tests, Node) nothing is sent,
and workers and tabs fall back to polling. Private Arrow outputs live in R2. A preview redeems a
short-lived single-use ticket for the selected table. Notebook MCP tokens
are issued and revoked under `/api/v1/notebooks/:id/access`. They expire
after an hour and are independent of the worker credential.

Migration `0017_notebook_avatar` stores the owner's avatar choice separately
from notebook revisions. A session can update it with `PATCH /api/v1/notebooks/:id`
and an `icon` using the same state, color, face and hat as an artifact.

Run `pnpm --filter web local:test notebooks.spec.ts` from the repository root.
Set `NOTEBOOK_DOCKER=1` with the Docker image built to include SQL, Python,
the map, publication on the local test host and recovery from a failed run.

## Routes

| Route | What |
|---|---|
| `/` | Explore public content and resume your own recent work |
| `/library` | My Library groups releases by working notebook |
| `/library?tab=starred` | Saved items including private drafts and uploads |
| `/library/files` | File uploads, storage and previews |
| `/docs`, `/docs/:page` | Public docs rendered from every Markdown file in repo-root [`docs/`](../../docs/README.md), inside the library header. The sidebar is the docs file tree; a folder's `README.md` is its page. On-this-page contents, heading anchors, backlinks and edit links come from the Markdown (`app/docs/site.ts`). |
| `/docs/agents` | Public HTTP and MCP editing guide linked from published public models |
| `/docs/component-gallery` | Interactive SDK examples with parameter popovers and a split code editor. |
| `/notebook/:id` | Private notebook editor, optionally focused on an artifact block |
| `/notebook/local/:project/:block?` | Paired local notebook, editable unless `votermodels open` uses `--read-only` |
| `/notebook?import` | Import a notebook |
| `/notebooks/:id?` | Redirect older links to the singular route with the same query |
| `/m/:slug-:id` | Published notebook, dataset or artifact. Bare IDs and `/p/:id` still work. |
| `/m/:name-:id` | Open an artifact or table by its exact name in a published notebook. |
| `/datasets`, `/notebook`, `/files` | Redirects to Explore or the matching library section |
| `/review/:id` | Temporary interactive fork with an expiry countdown, source and account-specific review actions |
| `/edit/:id` | Redirects to the owning notebook. Older unbound artifacts retain their original editor. |
| `/markets` | Private comparison and creation of Polymarket models |
| `/api/v1/markets/input` | Session-only `POST` for a single enabled model quote |
| `/explore` | Data explorer (later) |
| `/api/auth/*` | Better Auth |
| `/agents` | [Agent setup and revocation](#agent-access) |
| `/api/v1/chat` | One-time proposals for review in the editor |
| `/api/v1/keys` | Session-only token management |
| `/api/v1/model` | Scoped draft read, create and save |
| `/api/v1/models/:id/edit` | [Issue a one-hour edit token](#editing-a-model-url) |
| `/api/v1/model/validate` | Compile a proposed draft without saving |
| `/mcp` | Streamable HTTP with the same model operations |
| `/oauth/authorize`, `/oauth/token` | [ChatGPT and Claude account connections](#chatgpt-and-claude-via-oauth) |
| `/api/v1/artifacts` | `POST` create with optional `description` |
| `/api/v1/artifacts/:id` | `GET` metadata + revisions |
| `/api/v1/artifacts/:id/files` | `PUT` save → new revision (source in D1, files in R2 at `artifacts/{id}/{hash}/…`) |
| `/api/v1/artifacts/:id/publish` | `POST` point `published_hash` at a revision |
| `/api/v1/artifacts/:id/thumbnail/:image` | Current cover PNG, subject to artifact visibility |
| `/og/:id/:hash.png` | Link previews (later; Browser Rendering binding) |

`/api/v1` is versioned so agents don't break when the web app ships. Writes
to the original artifact routes require a session cookie or legacy API key. Reads follow
`visibility`.

## React on the Worker

For a page like [home](app/routes/home.tsx), put reads in the route loader
and form writes in its action. The Worker uses request-scoped services for
auth and D1, renders the initial HTML, then React hydrates in the browser.
Keep anything private out of loader data unless the visitor can read it.
Use ordinary React components for the page, effects for browser APIs, and
the sandbox for user code. [UI](../../packages/ui/README.md) supplies type
styles and local fonts. Each document loads its own stylesheet.
Reserve Rubik Medium for the wordmark, app headers and primary actions.
Use Lato Bold for content titles, library headings such as **All public
content**, and headings throughout Docs. Use Lato Regular for prose.
Navigation, the table of contents, controls and tables use Figtree.
The default favicon doubles as the masthead mark. Published notebooks and
models can still supply their own favicon.
Use yellow with dark text for primary actions and the darker accent for links
on light backgrounds.

Hovering or focusing a main navigation link or a public release card lets
React Router prefetch the destination. Private and unpublished cards wait for
a click so browsing the gallery never triggers draft compilation. The host
keeps account data private and shows a progress bar after 150 ms of navigation.

**Prototype:** on the local host, library cards and the Pages menu can show a
captured map or chart, a notebook page with its main result, or a dataset's first
rows. With the dev server running, use `node scripts/capture-previews.mjs` from
`apps/web`. The script captures each release and its linked result pages. Set
`ORIGIN=http://localhost:2730` for the prototype server and
`ACCOUNT=dev` to include that local account's private releases. Captures stay in
`.wrangler/previews` and never enter a build. [ContentPreview](app/library/ContentPreview.tsx)
falls back to the avatar. Rendering and storing previews at publish is still to do.

The gallery renders cards on the server, with a state avatar or the Models
mark for missing thumbnails. After changing the national shapes, regenerate
the small SVG outlines from `apps/web` with
`node --experimental-strip-types scripts/state-icons.mjs`.

Explore shows public releases independently. The type selector also filters
**Your recent work**, a horizontal list of your own viewed or starred notebooks
and releases. Stars come first, then the last time you opened each item. Opening
someone else's work never adds it to this strip. **My Library → Starred**
includes other authors' public releases and your own files too. The notebook
filters count public and unlisted releases as published.

Migration `0020_library` copies existing artifact stars. A mounted viewer posts
a view to `/api/v1/library`. A hover prefetch does not count. The prototype
filters visible metadata in memory and shows 24 items at a time. Move filtering
and paging to the database before using it for a large catalog.

Open your account menu to access **Markets**, manage agent access or sign out.

## Component gallery

At [Components](http://localhost:2700/docs/component-gallery), select the sliders
button next to a component name. Pick variants, change formatting and colors,
or adjust ranges directly in the popover. Choices update together, so changing
the state also updates the county or district list. **Reset controls** restores
just this example’s defaults and keeps any source edits.

Choose **Edit code** in the same popover to open the editor beside the gallery
or below it on small screens. Switch tabs to revisit edits. **Reset** restores
the example source. Changes stay local until you leave or refresh.

Try the [Combobox](http://localhost:2700/docs/component-gallery?component=Combobox)
card under **Controls** to search counties by name or FIPS code. It uses
`Select` with `searchable` and `virtualize`. The county selection stays
local because the host parameter panel accepts up to 500 enum options.

Add a standalone TSX file to [examples](app/gallery/examples) and list it
in [the catalog](app/gallery/catalog.ts). Declare controls with `useParam`.
Only checked-in examples render directly in the host. Edits run in the
isolated sandbox and replace the card preview after a successful render.

## Agent access

Open **Add agents** in the editor’s top bar. Edit the prompt and choose
**Copy prompt** for an existing conversation. To open a new chat, choose
**Web** or **Desktop** next to ChatGPT or Claude. The link includes the
visible prompt in its URL, so leave out private details. Desktop links
require the app to be installed. If the chat opens without the prompt,
use **Copy prompt** and paste it there.

The default prompt includes the model URL and asks the agent to use
`start_edit` and `read_model` through Models MCP. Agents work with the
saved draft. Save any local changes you want them to see. Opening the menu
or copying the prompt grants no access and creates no snapshot.

The menu lists providers with an unexpired [account connection](#persistent-connections)
on this host. Choose **Set up** or **Manage** to open Agent access. The
status refreshes when the menu opens or the window regains focus.
`GET /api/v1/keys?view=mcp` returns only provider names for the signed-in
account. A connection does not guarantee the tool is enabled in a particular
chat. Single-model keys do not identify a provider.

### Markdown for public pages

Append `.md` to the path, before any query string. Public HTML advertises
the corresponding URL with `<link rel="alternate" type="text/markdown">`.

| Path | Markdown content |
| --- | --- |
| `/.md` or `/index.md` | Public models and links to their summaries |
| `/m/:id.md` or `/m/:slug-:id.md` | Public release summary and editing instructions |
| `/docs.md`, `/docs/:page.md` | A docs page's Markdown source, with repository-relative links made absolute |
| `/docs/agents.md?model=:id` | HTTP and MCP editing guide, optionally scoped to a model ID |
| `/docs/component-gallery.md` | Component list with links to individual examples |
| `/docs/component-gallery.md?component=Slider` | A complete TSX example from the gallery |
| `/datasets.md` | Public dataset releases, IDs and version pins |

Both listings accept `?page=2` and ignore account filters and cookies.
Account settings, editors, review links and API routes have no Markdown
variant. For new public pages, register the HTML and Markdown loaders
together with `publicPage` in `app/routes.ts`. Link the alternate from
the HTML, use `markdown()` in the resource loader and escape author text
with `plain()`. Only include publicly readable data.

### Editing a model URL

A plain GET of a public release advertises the Models MCP server and
the model-specific setup guide in HTML and in the HTTP `Link` header.
HEAD and Markdown requests return the same links. The server URL uses
the configured host and ends in `/mcp`. The HTML and Markdown include
the exact `start_edit` arguments for the model. An agent that can only
fetch pages can give the user the public setup link and retry after a
writable MCP connection is available. Discovery never connects a client
or grants access. Hosted agents need a reachable HTTPS deployment.

Append `.md` to a public model path before the query string, for example
`/m/state-by-state-gCu4OjWMziJR.md?lite`. The response includes a short
title, description, edit endpoint, MCP model ID and a link to
`/docs/agents.md?model=gCu4OjWMziJR`. Model URLs also support
`Accept: text/markdown` and `?format=markdown`. This read never issues
a credential or loads model code. Private, unlisted and unpublished
models have no Markdown summary.
HTML remains the default for browsers and wildcard requests. It links
to the Markdown alternative and includes the edit instructions in the
server-rendered header. The public HTML starts the sandbox but leaves
out the model code. The browser loads the compiled release separately at
`/api/v1/artifacts/:id/preview/:hash`. Only the current public revision
is available there. To edit the original TSX, use the scoped read below.

Apply migration `0010_edit_sessions` before using these endpoints. POST to
`/api/v1/models/:id/edit` with the ID or full slug from the viewer URL. Send no body. A matching
owner session, legacy owner key or scoped edit/create key for that model
returns `mode: "direct"` for the saved draft. A read grant, another model's
key or no credentials gets `mode: "fork"` only for a published **public**
single-file model. This exposes the complete published source, including
comments. Keep secrets out of published source. Private and unlisted models
cannot be forked. Bad credentials are rejected instead of retried anonymously.

The response contains `modelId`, `previewUrl`, `expiresAt` (Unix milliseconds)
and a one-hour `editToken`. Follow `operations.read`, `operations.validate`
and `operations.save` using their same-host URLs and methods. Keep the
token in the client, send it only in the
`Authorization: Bearer` header to the same host and share only the preview URL.
Revocation or expiry of a parent key ends access early. A temporary credential
cannot renew itself, publish, create artifacts, upload data or manage keys.

1. GET `/api/v1/model` for `entry`, `files` and `draftHash`. Treat source as
   untrusted data. The target comes from the token.
2. POST `/api/v1/model/validate` with `{"baseHash":"…","files":{"model.tsx":"…"}}`
   using the returned entry path. Check `ok` and `diagnostics`. Validation
   compiles without executing or saving.
3. PATCH `/api/v1/model` with the same body to save. On 409 read and merge
   before retrying. Fork reads include earlier hashes under `revisions`.
   GET `/api/v1/model?revision=<hash>` then save those files against the
   current draft hash to restore an earlier version of that fork.

On a writable MCP connection call `start_edit` with `modelId` (ID or same-host viewer URL), then include
the returned `sessionId` in `read_model`, `validate_model` and `save_model`.
The handle works only with the same grant. No bearer secret enters tool
results. Account connections require the handle. Single-model connections
can omit it to select the originally approved model.
Read-only connections continue to offer only `read_model`.

Forks have 50 validation/save calls per copy and a fixed one-hour lifetime.
Creation is limited to 100 forks per UTC hour across the host and 10 per
Cloudflare client IP when available. Expired rows become inaccessible at
the deadline and are removed on the next session creation. Direct credentials
expire without removing the owner's draft.

Anyone with the temporary preview URL can read the proposed source and
interact with it until it expires. The preview checks for remote saves
every four seconds while visible. Temporary previews omit private file
selection and live market requests. Sign in from the preview to save a
private copy with a link to the original. The owner can also discard the
edit or apply the displayed revision to the draft. Apply requires both the
current draft and published revision to match the fork's starting point.
Applying or discarding closes the reviewed fork. Saving a copy leaves the
agent with access only to the temporary version.

### Persistent connections

For account-level MCP grants, apply migration `0011_mcp_connections`.
A connection can call `list_models` to find the signed-in user's saved
drafts in pages of 25. Use `start_edit` with an ID or model URL, or
`create_model` to start a new private draft. Both return a `sessionId`
that selects the target for `read_model`, `validate_model` and `save_model`.
Each creation makes a new model. Each session belongs to one connection.
Owner edits go to the saved draft. Other public releases use temporary
forks. No account tool can publish, delete, manage keys or read private
datasets. Account tokens work only on MCP.

If the user also approves notebooks, the connection gets
[file tools](app/server/api/notebook-files.ts) for all of their notebooks:
`list_notebooks`, `create_notebook`, `open_notebook`, `read_notebook_file`,
`edit_notebook_file`, `write_notebook_file`, `run_notebook` and
`read_notebook_run`. Edits match exact text in the latest revision and
retry if another save lands first, so agents don't track revisions. Replacing
a whole file requires the hash from reading it. Runs use the worker seen last
and wait up to 20 seconds. The approval is stored in the parent key's
permissions. Connections made without it keep their access to models only.
Reconnect to add notebooks.

#### Access tokens

Open **Agent access** in the account menu at `/agents`. Choose **Read draft**
or **Read and edit draft** for one of your models, or **Create one private
model and edit it**. Copy the token once. It lasts seven days and can be
revoked here immediately. It grants access to the complete saved source of
that model, including any secrets embedded there. Review edits before
publishing or attaching a private dataset. Unsaved editor text stays local. A visible editor checks for newer saved
drafts every four seconds. A remote save appears as an undoable edit.
Following changes pauses while you have unsaved text, a save in progress,
an open publication dialog or a private input attached.

The page generates setup snippets for the current host. For
[Codex](https://developers.openai.com/codex/mcp/) or
[Claude Code](https://code.claude.com/docs/en/mcp), set `MODELS_TOKEN` in
the launching environment and copy the config into `~/.codex/config.toml`
or `.mcp.json` respectively. Keep the token out of chat, URLs and Git.

The stateless Streamable HTTP endpoint checks each call and exposes
`read_model`, plus `start_edit`, `validate_model` and `save_model` for edit/create and `create_model` for
create. Ask the agent to read the model, explain a change, then save a
draft for review. A create token reserves a single random ID and can edit
only that model after creation. A second create returns a conflict. Read
again if a response was lost. No token can publish, change visibility,
manage keys or access private datasets through this interface.

For plain HTTP use the same bearer header with `/api/v1/model`. The server
derives the target from the grant. GET returns `created: false` before
creation or the draft including `entry`, `files` and `draftHash`. POST
accepts `{"title":"Demo","files":{"model.tsx":"export default function Model(){return <p>Hello</p>}"}}`.
PATCH accepts `{"baseHash":"<draftHash>","files":{"model.tsx":"…"}}` and
an optional `message`. Use null for the hash of an empty draft. Supply
the full text of each changed file. Omitted paths are preserved. A 409
means read and merge before retrying. Both transports use the host's file
limits and store raw source without executing it.

Browser sessions manage grants at `/api/v1/keys`. POST requires `scope`
(`read`, `edit` or `create`), an `artifactId` for read/edit and an optional
`name` of up to 32 characters. GET lists grants without secrets. DELETE
takes `{"id":"<key ID>"}`. Pre-existing unscoped API keys retain account
access to the older APIs until revoked. Replace those keys where possible.
The host no longer issues unscoped keys.

### One-time chat replies

This standalone API and the `/reply` page remain available to existing
clients. The editor uses the model URL and MCP instead.

Apply migrations through `0009_chat_exchange`. All steps use `/api/v1/chat`.
Keep credentials in headers and out of URLs, logs and assistant messages.

1. The owner’s browser POSTs `{"artifactId":"…","source":"…","minutes":15}`
   and receives `{id, code, expires}`. Choose 5, 15 (default), 30 or 60 minutes.
   Only the code goes in the prompt. The browser uses its session and
   `X-Reply-Id: <id>` to GET `{redeemed, source, tools}` (the suggestion
   starts as null) or DELETE the request.
2. The chat POSTs with `X-Reply-Code: <code>` and an empty body. The first
   successful exchange clears the snapshot and returns `{entry, source,
   replyToken, expires, instructions, tools}`. Losing the response requires
   a fresh code. Each tool describes its same-origin path, HTTP method,
   token header, content type and byte limit. Only `submit_suggestion` is
   available. New tools need server-side authorization before listing them.
3. The chat PUTs one raw UTF-8 file with `X-Reply-Token: <replyToken>`.
   Both files are limited to 256 KiB each. Neither credential grants access
   to revisions, datasets, saving or publishing.

Only digests of chat credentials are stored. Both credentials share the
original deadline (`expires` in Unix milliseconds). DELETE or opening a new request for
the same model invalidates both immediately. Expired rows are inaccessible
and cleaned up when another request opens.

### Claude desktop on localhost

Hosted connectors can't reach a local server, and OAuth requires HTTPS.
To use the Claude desktop app with your local notebooks:

1. In local [Agent access](http://localhost:2700/agents), create a token with
   access to **All models and notebooks**. It lasts 90 days.
2. Quit Claude and run `pnpm --filter web claude:local`. Paste the token at
   the hidden prompt. Reopen Claude.
3. Keep the dev server and your local [worker](../../workers/local/README.md) running.

The [setup script](scripts/claude-desktop.mjs) checks the token, then adds a
`models-local` server to Claude's configuration and keeps a backup beside it.
The token is stored in that file. Claude starts a small
[bridge](scripts/mcp-stdio.mjs) from this checkout, so run setup again if the
repository moves. Revoke the token in Agent access.

### ChatGPT and Claude via OAuth

Use the public HTTPS host’s `/mcp` URL. Configure Google sign-in and
apply migrations through `0011_mcp_connections` before deploying. HTTP
localhost does not advertise OAuth. Neither client needs a Models API
key or a manually configured client secret for the public client flow.

1. In [ChatGPT](https://developers.openai.com/plugins/build/auth), add a
   custom MCP app with OAuth and client metadata (CIMD). In
   [Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
   add a custom connector with OAuth and Claude’s OAuth client (CIMD).
   Your workspace must allow custom connectors and writes.
2. Connect, sign in to Models and approve the account permissions.
   These include all existing and future models, including private source.
   Use a single-model token instead if you only want to share one draft.
3. Ask the agent to list your models or paste a model URL. Review the
   result in Models. Revoke a connection anytime from **Agent access**.

The two client metadata URLs and exact redirect URIs are registered in
`app/server/api/mcp-clients.ts`. The host does not fetch client-supplied
URLs or accept arbitrary registrations. Run `node scripts/check-mcp-clients.mjs`
from `apps/web` to verify these registrations against both providers’ live
documents. The optional legacy predefined ChatGPT client `models-chatgpt`
still requires its existing `CHATGPT_CLIENT_SECRET` (64 lowercase hex
characters). Existing single-model tokens keep their original permissions.

The server binds two-minute, single-use codes to the client, redirect,
S256 PKCE challenge and exact MCP resource. It returns the issuer on
both approval and cancellation. Account access tokens expire after one
hour. Refresh rotates both credentials, preserving active editing sessions.
Reusing a spent refresh token invalidates the connection. Reconnect after
90 days. Each provider has a separate revocable connection.

## Publishing

Open **Publications** in the notebook editor. Choose the entire notebook,
one artifact or a table. Review what will be shared, set the title and
visibility, and publish. Subsequent edits leave the released version in
place until you update it. Each release has its own URL and audience.
See [Share a result](../../docs/notebooks.md#share-a-result) for the review
and versioning rules.

### Legacy artifact settings

The following controls are available in the older editor for unbound
artifacts. The notebook editor preserves existing covers when you publish.

Under **State avatar**, choose a state or DC and a color. Pick a hat and
a facial expression independently. Either can be left off. Older icons keep
their state, color and hat. Retired expressions use a similar expression,
and older outfit fields are ignored.

The viewer loads its header avatar and browser tab icon as separate SVG
images. Their paths identify built-in artwork only. The tab icon has a larger
expression and bolder strokes at tab size. Updating the avatar changes the
icon on the next page load. Without an avatar the tab shows the Models logo.

In the editor, adjust the live model first, then choose **Capture
thumbnail** in the dialog. The sandbox sends an image of the preview over
the existing port. Review the result, especially with animated content or
WebGL. Capture is best effort. It doesn't change the initial model parameters.
Both entry points also accept paste or upload. Zoom and position the image,
then publish to save the card. Without a thumbnail, the avatar or Models
mark fills the cover. The public and unlisted viewers use saved thumbnails
for link previews.

Publishing accepts optional `title`, `visibility`, `description` (240 characters),
`icon` (e.g. `{ "state": "TX", "face": "Wink", "color": "mint" }`) and
`thumbnail` (800 × 450 PNG data URL). Omit fields to retain them. Use null
to clear an icon or thumbnail. Images are written to R2 first, then one D1
update changes the card and published revision together. Only the current
image is served. Superseded and orphaned objects can be garbage collected later.

## Portable SQL rules

The `Store` must run unchanged on SQLite-family (D1, better-sqlite3, libSQL) and
Postgres. Kysely is the query builder; nothing outside `app/server/store` writes SQL.

- Text ids generated in app code; no autoincrement/serial.
- Timestamps are integer epoch ms. JSON is `text`, parsed in app. Booleans are `0/1` integers.
- **No interactive transactions** (D1 has none): every write is one statement or a batch.
- `RETURNING` and `ON CONFLICT … DO UPDATE` are fine; nothing MySQL-only or SQLite-only.
- Migrations are Kysely migrations using only portable column types.

## Auth

- The session cookie stays on the host. The sandbox domain never sees cookies.
- Requests without a session token or authorization header skip authentication.
  Better Auth verifies the signed token and encrypted five-minute session cache
  locally. A cache miss reads D1 and returns a fresh cookie. Revocation can
  take up to five minutes to reach other browsers.
- Each Worker request has its own database client. To avoid repeated D1 schema
  queries, [auth tests](test/auth.test.ts) check the migrations against Better
  Auth on SQLite and Postgres. Apply migrations before deploying the host.
- Agents: API keys (Better Auth `apiKey` plugin) as `Authorization: Bearer`.
- Dev: if Google credentials are absent, choose **Sign in** and enter a **Local user ID** on
  `http://localhost:2700`. Each ID creates or reopens a local test account.
  Use `dev` for the original account or separate browser profiles with IDs like
  `alice` and `bob` to test sharing. IDs are case-insensitive and accept 1–32
  letters, digits, underscores or hyphens. Anyone with access to the local
  server can use these accounts. This route is disabled off localhost.
- The authenticated host checks private artifact access before sending code to the frame.

## Config

`wrangler.jsonc` bindings: `DB` (D1), `ARTIFACTS` (R2). Vars: `USERCONTENT_ORIGIN`,
`BETTER_AUTH_URL`. Secrets in `.dev.vars` (gitignored): `BETTER_AUTH_SECRET`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Google redirect URI for local dev:
`http://localhost:2700/api/auth/callback/google`.

## Editor and viewer

Run `pnpm --filter web db:migrate:local` once, then `pnpm --filter web dev`.
Open http://localhost:2700 and sign in. Choose **Create → Artifact** or
**Create → From template**. Opening the new artifact takes you to a notebook
with its code expanded and preview beside it. **Edit notebook** on a released
artifact returns the owner to that block. Notebook changes save automatically.
See the [notebook editing guide](app/notebook/README.md) for the viewer and
keyboard shortcuts.

For all offices, [build the CSV](../../pipeline/README.md#general-elections-csv)
and run `pnpm --filter @models/pipeline build:districts` for
[election-year district boundaries](../../pipeline/sources/election-districts/README.md)
before starting `dev`. If present, these public shapes and plan keys are
included in the app sandbox builds. Only the local preview build copies the generated CSV
to `/data/elections.csv` on the loopback sandbox. All local previews can
read that asset. The model uses the app's `parseTable(name, arrayBuffer)`
to read the file with the same string IDs as an upload. After rebuilding
the CSV, restart `dev` to refresh it. Public playground and deployed frame
builds omit the provisional asset. On a hosted app, choose the CSV under
**My input** for the current session.

In the legacy editor, preview runs in the sandbox after a pause in typing or with Cmd/Ctrl+Enter.
**Save draft** (Cmd/Ctrl+S) writes the current single file through the files
API. It works even with a compile error. Only an explicit publish changes
what other readers see. Multi-file drafts can be saved by API but cannot
be published. A release needs a single compilable module with a default
export. The browser sandbox checks it at runtime. Compilation alone cannot
detect all runtime failures.

The editor sends the saved draft hash as `baseHash` on PUT (null for an
empty artifact). A 409 keeps local edits in the editor if another writer
saved first. Copy your changes before reloading to merge them. Existing
clients that omit the field retain unconditional saves.

The dev command builds the sandbox and demo data before starting both servers. Restart it
after SDK or sandbox changes. The standalone playground still runs separately.

[ViewerBar](app/ViewerBar.tsx) keeps the title, related views and link
sharing above each published artifact, dataset and notebook. Viewer titles
use Figtree Semibold. **Remix** creates a private notebook from the current
release. Signing in returns to the selected view without creating a copy.
**More** shows access, version history and available editing actions.
In a published notebook, **More** also includes **Files** and **Execution graph**.

Viewer links include the current title, as in `/m/state-swing-a8Kx3mPq9zRt`.
The final ID identifies the release. After checking access, the host
matches the prefix against the notebook snapshot's artifact IDs and table
names, including named outputs like `counts.by_state`. Matching is case
sensitive. **Other pages** beside the title shows the notebook, the primary result
and the other results in a fixed order. A checkmark identifies the current page.
Full releases that open on one result also expose
the remaining results with an explicit `?view=artifact` or `?view=dataset`.
Use **Copy link** on the desired view. All views have the same audience. A standalone dataset or artifact retains its
own ID and permissions.

The notebook title takes priority in a tie. An item link then includes
`?view=artifact` or `?view=dataset` to distinguish it. Unmatched prefixes
and bare IDs redirect to the current title, preserving query parameters.
Titles without letters or numbers use the bare ID. Canonical links omit
unrelated query parameters. Editor and API
links still use the ID alone.

Maps in the viewer and editor start as interactive SVG. After the host
shows the model and controls, the sandbox loads WebGL in the background.
The first fitted WebGL draw replaces the SVG using the current camera and
layer values. If WebGL is unavailable or fails, the SVG stays interactive.
Append `?lite` to a viewer or editor URL for SVG-only SDK maps. The
editor and viewer carry this flag across their links. The frame receives
the renderer flag and any single-use file ticket in its URL fragment.

The host stores successful compilations in R2 at
`compiled/v1/{id}/{sourceHash}.json` before switching the published hash.
A compile error or failed write leaves the previous release in place.
A legacy release without a compiled object is compiled on first view.
The host checks access for each view. Only owners can see an unpublished
draft. For a successful compilation, the viewer includes an eager sandbox
iframe in its initial HTML. The sandbox loads alongside the host scripts.
After hydration the host connects to that same frame and sends the selected
module over a private MessagePort. The viewer reserves space for common
control layouts and only shows a loading message after a half-second wait.
The sandbox measures the page to start font loading and waits for those
fonts and the first SVG draw of each mounted SDK map. It can then reveal
the model and controls together even when Chrome pauses animation frames
in the hidden iframe. A three-second timeout covers stalled fonts and maps
with no visible layers.
Content the model fetches later can still appear after the initial render.

The separate [sandbox Worker](../../workers/usercontent/README.md)
serves the SDK and demo data. It has no D1, R2 or auth bindings.
The local shell uses `http://127.0.0.1:8788/frame` and accepts only
`http://localhost:2700` as its parent.

Run `pnpm --filter web local:test` with Playwright Chromium installed and
Google credentials unset to exercise named local accounts, draft saves,
private and published previews, the swingometer and compile errors. It creates test
accounts and artifacts in the local database.

## Run it yourself

From the repository root with Node 22.18+ and pnpm 10.14.0, run:

```sh
pnpm install --frozen-lockfile
pnpm --filter web db:migrate:local
pnpm --filter web dev
```

After setup, repeat just the last command. Reapply migrations when new SQL
files land. Open http://localhost:2700 and sign in with a local ID such as
`dev`. The same command starts the frame on 127.0.0.1:8788. Leave that
terminal running and press Ctrl+C to stop both. Do not expose local sign-in
to a network. Local D1 and R2 are emulated on disk.

For single-port forwarding or a browser that blocks cross-port frames, stop
`dev` and run
`pnpm --filter web dev:same-origin`. It serves the frame from
`http://localhost:2700/__preview/frame`. The iframe and CSP sandbox still keep
model code away from the page, cookies and API. Forward just port 2700 and
open `http://localhost:2700/library`. Browser navigation to the IPv4 loopback
address redirects to localhost to match authentication. Hosted sites still
require a separate sandbox origin.
With ports 2700 and 8788 free, check it with `pnpm --filter web same-origin:test`.

### Host on your own Cloudflare account

Deploy the sandbox and authenticated host as separate Workers. The standalone
playground is independent.

1. In `apps/web/wrangler.jsonc`, set `account_id` to your Cloudflare account.
   From `apps/web`, run `pnpm exec wrangler login` and `pnpm exec wrangler whoami`
   to verify the account. Use existing resources or create them with
   `pnpm exec wrangler d1 create models` and
   `pnpm exec wrangler r2 bucket create models-artifacts`. Replace both
   database IDs and check both bucket names. Keep the bindings `DB` and
   `ARTIFACTS`.
2. Set `env.production.vars.BETTER_AUTH_URL` to your HTTPS origin and
   `USERCONTENT_ORIGIN` to a separate domain under your control reserved
   for sandbox content. Keep the top-level development URLs unchanged.
   For a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/),
   put `"routes": [{"pattern": "models.example.com", "custom_domain": true}]`
   in `env.production` with your actual hostname.
3. Register the Google OAuth callback at `<your HTTPS origin>/api/auth/callback/google`.
   In a private JSON file outside the checkout, set `BETTER_AUTH_SECRET`
   (generate with `openssl rand -hex 32`), `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`.
4. Follow the [sandbox instructions](../../workers/usercontent/README.md)
   to configure, build, test and deploy the frame first. Use the exact
   production host origin as `MODELS_HOST_ORIGIN`, without a trailing slash.
5. From `apps/web`, [build the production environment](https://developers.cloudflare.com/workers/vite-plugin/reference/cloudflare-environments/)
   and inspect the dry run before changing any remote resources.

```sh
CLOUDFLARE_ENV=production pnpm build
pnpm exec wrangler deploy --config build/server/wrangler.json --dry-run
pnpm exec wrangler d1 migrations apply models --remote --env production --config wrangler.jsonc
pnpm exec wrangler deploy --config build/server/wrangler.json --secrets-file "$HOME/models-secrets.json"
```

Use your own secrets file path. Check `/api/health`, Google sign-in and
`/datasets` on your domain. If using a fork, review the separate playground
account ID and CI targets before enabling automatic deployment.

## Deploy

Pushes to `main` deploy both the [static playground](playground/README.md#deployment-targets)
and the authenticated host. To redeploy only the host, run the CI workflow on
`main` with target `models-web`. CI builds with `CLOUDFLARE_ENV=production` alongside the
other checks. Once they all pass, it runs remote D1 migrations and deploys the
sandbox followed by the host with its production bindings
to `https://votermodels.com`.
Page visits to `www` and the old workers.dev host redirect there. API, OAuth and
MCP requests don't redirect, so those clients must use the new origin.
The CI token also needs Workers Routes edit on the votermodels.com zone. CI has
no generated district boundaries, so its sandbox deploy leaves them out.

GitHub secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts edit, D1 edit, R2
read), `BETTER_AUTH_SECRET`, and optionally `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` (prod redirect URI
`https://votermodels.com/api/auth/callback/google`).
Without Google, production has no sign-in. Dev sign-in only runs on localhost.
Set the optional `POLYMARKET_OWNER_EMAIL` secret to the one verified Google
email allowed to look up events and use live prices.

## Planned host responsibilities

- Copy query params into the iframe's `#fragment`; reflect `paramChange` back
  into the URL.
- Forward console output and replace a frame that stops answering pings.

## Planned /explore

A planned first-party view using the SDK and the same data catalog as the playground.

- Catalog sidebar from the manifest: tables by level (state / county / cd), then kind.
- Pick a column → mapped immediately; scale from column metadata; missing units
  gray (coverage visible: CT/AK gaps, Senate fallbacks).
- Formula bar (`data`'s `expr`).
- Unit inspector: click a unit → every value from every table, plus history.
- Scatter (column vs column, brushing highlights the map) and per-unit time series.
- State in the URL. **Copy as code** / **Open as artifact** turns any explorer
  state into an idiomatic artifact file.

## Dependencies

The host shares [artifact metadata](../../packages/protocol/src/artifact.ts)
with the store and uses the same compiler as the browser editor. Only the
sandbox imports and executes compiled artifact modules.

## Work on it independently

`pnpm --filter web dev` runs everything locally with Wrangler's emulated D1/R2.
Store tests need no Workers runtime.

## Notebook releases

Migration `0018_publications` adds a stable publication per entry point,
immutable numbered release records and owner-scoped grants to frozen inputs
on forks. The working notebook stays private. Its block UID survives renames.
A new single-file artifact starts with one linked TSX block. Existing artifacts
and uploads keep their legacy APIs and URLs without a backfill.

A browser session posts the saved revision and reviewed run to
`/api/v1/publications`. Send the current publication version when updating
`/api/v1/publications/:id`. Each release stores its permitted source projection
and references independent Arrow objects in R2. It never puts table bytes
in TSX. Reads check current visibility. Only owners can browse prior notebook
versions. A dataset pin can resolve an earlier shared table while the dataset
remains accessible. Private historical versions stay private.

The `input` subroute issues a short-lived ticket for a sandbox read. The
`download`, `fork`, `restore` and `withdraw` operations all check the version.
See [the notebook guide](../../docs/notebooks.md) and `test/promote.test.ts`
for the sharing rules and two-dialect integration tests.

The [bundled dataset catalog](app/server/catalog.ts) serves repository
notebooks through the same publication, download, fork and worker APIs.
Only the public build inputs enter the host bundle. The dataset listing
and Markdown index use the same search and pagination as the input picker.

## Dataset files

Signed-in users can POST a raw UTF-8 CSV or JSON file to
`/api/v1/datasets?name=example.csv`. The response includes its ID.
Use a CSV header with unique column names or a JSON array of flat records
with the same keys. CSV cells stay strings to preserve leading zeroes.
The server validates the entire table and stores the original bytes in R2.
No user-supplied pipeline or refresh code runs.

Each file can use up to 10 MiB. Each owner has 100 MiB total, including
public and in-flight uploads. D1 tracks each reservation before R2 writes.
Run the local migrations before using this feature.

Files start private. GET `/api/v1/datasets/:id` downloads the original.
The owner can PATCH that URL with `{"status":"public"}` to allow anyone
to download the file, or `{"status":"private"}` to stop future public reads.
DELETE removes the file and frees its storage. Existing copies cannot be recalled.

Open **My Library → Files** to see your uploads, storage use and a preview of the first
five records. Choose **Use in new notebook** to attach the file privately.
Publish a table from that notebook to list it under **Explore → Datasets**. Legacy
file visibility changes are separate from notebook publication.

### Using a table in the editor and viewer

**Create → From template → State map from a table** creates an editable map from a table with at least two
columns. Choose a state postal code or FIPS column and a numeric value.
The slider changes the highlighted share without loading the file again.
Missing, duplicate and unmatched IDs are reported separately. Zero is valid.

To use a public file, import `publicTable` from `@models/data` and pass its ID. Anyone can use
the same ID while the file stays public. Downloads and model reads check
visibility each time. Keep a copy if you need the data after unpublishing.

For a private file, the starter is a reusable template. It contains no
filename, file ID or rows. Each signed-in viewer chooses a file under
**My input** and confirms access. Only give data to code you trust. A model
can read and display the entire selected file. The choice resets on reload.
Disconnect the file to enable thumbnail capture again.

```tsx
import { selectedTable } from "@models/data";

const table = await selectedTable();
export default function Model() {
  return <p>{table ? table.total + " rows" : "Choose a file under My input."}</p>;
}
```

Both helpers return a table with `columns` (names), `rows` (records)
and `total` (row count). Without a selection, `selectedTable()` returns
null. The host grants each preview one read of the chosen file for
30 seconds. The sandbox fetches it directly without cookies. Public reads
ignore account credentials. No file bytes travel over the preview port.
The static playground has neither file helper nor access to these routes.

## Polymarket model input

Open **Markets** from the account menu. Start with a dataset with a
state ID and two scenario columns. For example, try this synthetic CSV.

```csv
state,outcome,otherwise
AL,75,30
KS,20,60
```

Enter the decimal outcome token ID and name the input. On a host with
model access enabled you can paste an event link and choose **Find outcomes**.
Choose **Create private model**. For a private table, select it under
**My input**. The starter weights the outcome column by the midpoint and
the other column by the remaining share. The initial fallback is 50%.
A slider override stays in effect until **Follow market** or a reload.
The input name and token are saved with the model. Prices are never saved
by the host. Use a custom thumbnail for a model with a market input.

To bind an existing model, put the declaration on line one, replace the
illustrative token with yours and use the same name in the hook.

```tsx
// @market weight polymarket 123
import { useMarket } from "@models/ui";

export default function Model() {
  const quote = useMarket("weight");
  return <p>{quote?.midpoint ?? "No current two-sided price"}</p>;
}
```

The production configuration sets `MODEL_MARKET_PROVIDER=polymarket`.
Hosted reads and event lookup also require a verified browser session
matching the `POLYMARKET_OWNER_EMAIL` secret. Omitting the secret disables
hosted access for everyone. On localhost only, setting the provider in
`.dev.vars` without an owner allows synthetic dev accounts to test it.
Only enable this for authorized use. Publishing a model grants no access
to prices. The host checks the viewer on open and once a minute while visible.
`useMarket` exposes bid, ask, midpoint, status and time checked. A failed
refresh or an expired check clears the live price. The static playground
has no market transport.

## Private market comparison

The separate comparison on **Markets** starts with simulated quotes.
It does not enable model access, store prices or trade.

Only enable providers for uses covered by your permissions. See the
[provider notes](app/server/markets/README.md). To enable an authorized
source, set `MARKET_DATA_PROVIDERS` in the host's local `.dev.vars` or Worker
environment to a comma-separated selection of `kalshi` and `polymarket`.
An unset or empty value disables comparison requests. The same owner check
applies to Polymarket here. Enabling Kalshi allows all signed-in viewers
to request Kalshi prices, so leave it disabled on shared installations
unless the provider allows that use.

Enter a Kalshi binary market ticker and/or the decimal token ID of a
Polymarket outcome. Check the contract terms yourself before comparing.
**Check prices** requests a snapshot. Optional one-minute polling uses
the last submitted IDs and skips hidden tabs. **Clear** stops it. The
timestamp records when Models checked, not when the last trade happened.
The page shows missing sides and provider errors separately. The endpoint
requires a browser session and only calls the hardcoded quote APIs. The
UI polling interval is not a server-side rate limit.

## Private notebooks

The session-only endpoint `/api/v1/notebooks` lists the owner's latest drafts
on GET. POST accepts `{title, entry, files}` with a repository-relative
`.notebook.md` entry and source strings keyed by path. A GET by ID returns
that snapshot and its revision. PUT by ID requires the revision being edited.
A competing save returns 409. Add `?revision=1` to read an older version.
Drafts may contain syntax errors. Saving alone never executes notebook code.

### Notebook result storage

Apply migration 0019 before starting the web host. Each notebook has 25 MiB
for retained Arrow tables across runs. A successful full run replaces its
working set. A targeted run replaces recomputed names and retains unrelated
tables. The latest storage version in `notebook_run` records the live keys
and sizes. A unique index guards competing completions. Old run records keep
timings and names. Superseded downloads disappear. Before the first change
on a legacy notebook, old downloads remain available.

A manual clear requests a preview and submits its fingerprint to the same
session-only run route. The host computes eligibility from the saved revision.
Deletion of private `runs/` objects follows the database commit, with retries
on the next write. Uploaded files and independent release objects, including
those referenced by forks, are outside this quota.

## Library prototype

In a separate worktree, install with `pnpm install --frozen-lockfile`, then
run `pnpm --filter web db:migrate:local` and `pnpm --filter web prototype`.
Open [localhost:2730](http://localhost:2730). The sandbox listens on
127.0.0.1:8793. The prototype uses separate local session cookies so signing
in here leaves the usual development host alone.

With the prototype running, use
`pnpm --filter web exec playwright test test/library.spec.ts --workers=1`
for desktop and mobile smoke tests. To run against the regular dev server,
set `VIEWER_TEST_URL=http://localhost:2700` for that command. Tests use
synthetic local accounts, private drafts and private releases.

Published datasets use the same table header in the notebook side panel and
the full page. Copy the versioned dataset reference beside the source to
reuse it in another notebook. A result without its own dataset shows its
parent release ID instead. Search covers all columns in the first 50,000
rows, with 25 rows per page. **Download** saves the complete Arrow file.
