# apps/web

The trusted host on the main domain (`models.app`). React + Vite. First-party
code, so it imports the SDK directly where it needs it; user code only ever
runs in the iframe.

## Routes

| Route | What |
|---|---|
| `/m/:id?swing=3` | Viewer: the frame, params panel, share/fork, "Model, not results" label, link-preview meta tags |
| `/edit/:id` | Editor: Monaco with the resolved runtime's `types.d.ts`, file tabs, draft iframe, error/console pane |
| `/explore` | Data explorer (below) |
| `/gallery` | Published artifacts |

## Host responsibilities

- Copy query params into the iframe's `#fragment`; reflect `paramChange` back
  into the URL.
- Draw the params panel from `paramsSchema`. User code can't draw or fake host chrome.
- Show errors and console from the frame; replace a frame that stops answering pings.
- Editor saves go to `/api`; compile runs in the browser for instant preview, and
  the DO compiles again on save as the source of truth.

## /explore

The first real consumer of `data`, `map`, and `ui`. If it's awkward to build
with them, agents will struggle too.

- Catalog sidebar from the manifest: tables by level (state / county / cd), then kind.
- Pick a column → mapped immediately; scale from column metadata; missing units
  gray (coverage visible: CT/AK gaps, Senate fallbacks).
- Formula bar (`data`'s `expr`).
- Unit inspector: click a unit → every value from every table, plus history.
- Scatter (column vs column, brushing highlights the map) and per-unit time series.
- State in the URL. **Copy as code** / **Open as artifact** turns any explorer
  state into an idiomatic artifact file.

## Depends on

`protocol`, `compile`, `data`, `map`, `ui`.

## Work on it independently

`/explore` needs only the data CDN. Viewer/editor can run against a local
`runtime/dev.html` and a mocked `/api` before the Workers exist.
