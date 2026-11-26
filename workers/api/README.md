# workers/api

Main-domain Worker (`models.app/api/*`): auth, artifact writes, and the
`ArtifactDO`. Also the HTTP API agents use to create and edit artifacts (no CLI
for now).

## Endpoints (sketch)

| Method | Path | What |
|---|---|---|
| `POST` | `/api/artifacts` | Create (optionally from a template or `forkedFrom`) |
| `GET` | `/api/artifacts/:id` | Metadata + file list + revisions |
| `PUT` | `/api/artifacts/:id/files` | Save files → new revision; returns `codeHash`, diagnostics |
| `POST` | `/api/artifacts/:id/publish` | Point "published" at a revision |
| `POST` | `/api/artifacts/:id/fork` | Copy files to a new artifact, record lineage |
| `GET` | `/api/artifacts/:id/live` | WebSocket: revision broadcasts for drafts |
| `GET` | `/api/data/tables[/:name]` | Catalog + column metadata + sample rows (for agents) |

## ArtifactDO (one per artifact)

- SQLite: source files, revisions (`hash`, author, time, message), pointers
  (`draft`, `published`), metadata.
- On save: `compile` → write compiled files to R2 at
  `artifacts/{id}/{hash}/…` → record revision → broadcast `{ hash }` to
  connected draft frames (WebSocket hibernation API).
- On publish: set KV `pub:{id} = hash`; purge the cached shell for `/a/{id}/`.
- **Never on the read path for viewers.** Published and draft files are served
  from R2 via `workers/usercontent`.

## Depends on

`protocol`, `compile`. Cloudflare: DO, R2, KV.

## Work on it independently

`wrangler dev` with local R2/KV; contract tests against `protocol` types.

## Open questions

- Auth provider; how agents authenticate (API tokens per user).
- Single editor lock vs last-write-wins for v1.
