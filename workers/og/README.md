# workers/og

**Design only.** This directory has no Worker implementation yet.

Link-preview images: `models.app/og/:id/:hash.png?swing=3`. Maps spread as
images, so this matters as much as the editor.

- Cloudflare Browser Rendering loads the published artifact with params in the
  fragment, waits for `ready` + first map paint, screenshots the frame.
- Overlay: title, "Model, not results" when projected, base election, credits.
- Cached immutably per (hash, normalized params); popular combos stay warm.
- The same renderer powers the runtime release gate's screenshot diffs.

Starts as a route inside `apps/web` (Browser Rendering binding) and splits out when it needs its own limits.
