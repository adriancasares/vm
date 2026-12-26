// Trusted, checked-in templates only. Never execute user drafts in this process.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToString } from "preact-render-to-string";
import { filter } from "topojson-simplify";
import { Dataset } from "@models/data";
import { stateSnapshot } from "@models/map/snapshot";
import { Swingometer, swingRange } from "../app/standalone/Swingometer.tsx";

export async function render(outdir) {
  const source = { read: file => readFile(outdir + "/data/" + file) };
  const data = await Dataset.open(source);
  const base = await data.results("demo", "state");
  const { object, file } = data.manifest.shapes.national.state;
  const topology = JSON.parse(await source.read(file));
  // Preserve all state coordinates and discard arcs used only by counties.
  const states = filter({ ...topology, objects: { [object]: topology.objects[object] } });
  const bytes = JSON.stringify(states);
  const hash = createHash("sha256").update(bytes).digest("hex");
  // Cloudflare compresses application/json but sends .topojson uncompressed.
  const shape = { object, file: "/data/objects/" + hash + ".json" };
  await writeFile(outdir + shape.file, bytes);
  const snapshot = stateSnapshot(states, object);

  // This sample has only 61 possible scenarios. Keep Arrow and the projection
  // engine off the critical path without duplicating the vote calculation.
  const projections = {};
  for (let n = swingRange.min; n <= swingRange.max; n += swingRange.step) {
    projections[n] = base.swing(n).margins;
  }
  const inputs = { projections, shape };
  const html = renderToString(createElement(Swingometer, { snapshot, inputs }));
  const css = await readFile("app/standalone/viewer.css", "utf8");
  await writeFile(outdir + "/swingometer.html", `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>State swing · Models</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/fonts.css"><style>${css}</style>
<div id="root">${html}</div>
<script type="application/json" id="inputs">${JSON.stringify(inputs).replaceAll("<", "\\u003c")}</script>
<script type="module" src="/viewer/main.js"></script></html>`);
}
