# Model sandbox Worker

Serve the editor and viewer sandbox from a dedicated HTTPS site. The only
binding is the static assets directory. The [host](../../apps/web/README.md)
checks access, chooses a revision and transfers compiled JavaScript over a
private MessagePort. This Worker never receives artifact files, credentials,
database bindings or auth cookies.

## Build and test

1. Choose separate origins for the host and sandbox. Reserve the sandbox site
   for this Worker. Keep host cookies scoped to the host. For self-hosting,
   change `account_id` in [wrangler.jsonc](wrangler.jsonc) and set the web
   Worker's production `USERCONTENT_ORIGIN` to this Worker's HTTPS origin.
2. At the repository root, build with the web Worker's production
   `BETTER_AUTH_URL` as `MODELS_HOST_ORIGIN`. Use a canonical HTTPS origin
   without a trailing slash. Rebuild after changing the host or the SDK.

```sh
pnpm install --frozen-lockfile
MODELS_HOST_ORIGIN=https://votermodels.com pnpm --filter web usercontent:build
pnpm --filter web exec playwright install chromium webkit
pnpm --filter web usercontent:test
pnpm --filter web exec wrangler deploy --config ../../workers/usercontent/wrangler.jsonc --dry-run
```

The Chromium and WebKit tests start the built Worker locally on 127.0.0.1:8798. It
simulates a trusted HTTPS parent, a compiled module, a public CSV and a
viewer-selected JSON file. The browser loads the actual SDK, synthetic
manifest and state geometry through Wrangler.

## Deploy

Verify the Wrangler account and the configured origins. From the repository
root, deploy the sandbox before enabling the [web host](../../apps/web/README.md#host-on-your-own-cloudflare-account).

```sh
pnpm --filter web exec wrangler deploy --config ../../workers/usercontent/wrangler.jsonc
```

Check a model on the trusted site. Opening `/frame` directly leaves it blank
because the runtime waits for the configured parent. For local editor
development use `pnpm --filter web dev`, which builds a separate localhost
shell. The [standalone playground](../../apps/web/playground/README.md) also
has its own output directory and deployment.

## Isolation

- The parent uses `sandbox="allow-scripts"`. The shell's CSP enforces the
  same restriction and limits framing to the build-time parent. The runtime
  checks the parent's window and origin before accepting a port.
- The frame loads SDK modules and public demo data from this Worker.
  The only additional fetch destination is the host's `/api/v1/inputs/`
  path. File reads omit credentials. A selected file requires a short-lived
  single-use ticket in the URL fragment. Only share files with models you
  trust. The code runs in the browser and can display every row.
- Wrangler runs the [request guard](index.mjs) before serving any assets.
  It rejects service worker scripts even on paths for existing modules.
  The CSP also disables workers. The Worker names its own origin in
  `connect-src` because WebKit never matches `'self'` in a sandboxed frame.
