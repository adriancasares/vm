# workers/usercontent

**Design only.** This directory has no Worker implementation yet.

Worker for the sandbox domain (`models-usercontent.com`). Serves the shell HTML
and artifact files. A separate registrable domain from the main site; one
shared origin for all artifacts (not a subdomain each).

## Routes

| Route | What | Cache |
|---|---|---|
| `/a/:id/` | Shell for the latest **published** revision: resolve the published pointer (read-only D1) + runtime range, inline import map | `s-maxage=60, stale-while-revalidate`; purged on publish |
| `/a/:id/@:hash/` | Shell pinned to a code revision (runtime still floats in range; `?runtime=x.y.z` freezes it) | immutable |
| `/a/:id/~draft` | Editor preview shell; runtime gets live revisions from `apps/web` | `no-store` |
| `/a/:id/@:hash/*` | Compiled files from R2 | `max-age=31536000, immutable` |

Params live in the `#fragment`, never the query, so they don't fragment the cache.

## Security

- Nothing secret on this origin: no cookies, no auth.
- CSP: `script-src` self + runtime CDN; `connect-src` data CDN + `/api` live
  socket (+ allowlist later); no `frame-ancestors` restriction (embeds are a feature).
- **Service workers blocked**: reject any request with `Service-Worker: script`.
  Without that, one artifact could take over others' URLs on the shared origin.
- User files only under `/a/:id/`.
- Host frames it with `sandbox="allow-scripts allow-same-origin allow-popups"`
  (no `allow-top-navigation`); `allow-same-origin` is safe because the domain is separate.

## Depends on

`protocol`, runtime index format. R2, KV (runtime index), D1 read-only (published pointer). No auth secrets.

## Work on it independently

`wrangler dev` with a seeded R2 bucket and a fake runtime index.
