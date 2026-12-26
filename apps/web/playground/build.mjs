import { buildStandalone } from "./standalone.mjs";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import * as React from "react";
import { existsSync } from "node:fs";

// Keep the local host allowlist and generated files out of deployable assets.
const localFrame = process.argv.includes("--local-frame");
const usercontent = process.argv.includes("--usercontent");
if (localFrame && usercontent) throw Error("Choose one sandbox target.");
const host = usercontent ? process.env.MODELS_HOST_ORIGIN : localFrame
  ? process.env.LIBRARY_PROTOTYPE === "1" ? "http://localhost:2730" : "http://localhost:2700"
  : "";
// Used verbatim in an HTML attribute and CSP. Require a single canonical
// origin, without credentials, wildcards, paths or policy delimiters.
if (usercontent && (!host || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(host) ||
    !URL.canParse(host) || new URL(host).origin !== host)) {
  throw Error("Set MODELS_HOST_ORIGIN to an HTTPS origin such as https://models.example");
}
// Opt-in for browsers that block local frames on another host or port. Vite
// forwards these two paths, and the policy must exclude the rest of the host.
const sameOrigin = localFrame && process.env.SAME_ORIGIN_PREVIEW === "1";
const assets = sameOrigin ? `${host}/__preview/` : "'self'";
// WebKit never matches 'self' for requests from a sandboxed document. Name each
// origin that serves these static files. The usercontent Worker adds its own.
const origins = usercontent ? [] : localFrame ? ["http://127.0.0.1:" + (process.env.FRAME_PORT ?? 8788)] : [
  "http://localhost:2710", "https://models.adrianfcasares.workers.dev", "https://models-playground.adrianfcasares.workers.dev",
];
const data = sameOrigin ? `${assets} ${host}/data/` : [assets, ...origins].join(" ");
const outdir = usercontent ? "../../workers/usercontent/dist" : localFrame ? "playground/local/dist" : "playground/dist";
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp("../../pipeline/dist/demo", outdir + "/data", { recursive: true });

// Only the loopback development frame can include provisional returns.
// Read the generated pipeline output, never an account's uploaded files.
const elections = "../../pipeline/dist/elections/general-elections-2016-2026.csv";
if (localFrame && existsSync(elections)) {
  await cp(elections, outdir + "/data/elections.csv");
}

// Only copy the public boundary files and their comparison keys.
const districts = "../../pipeline/dist/election-districts";
if (host && existsSync(districts + "/plans.json")) {
  const plans = JSON.parse(await readFile(districts + "/plans.json", "utf8"));
  await mkdir(outdir + "/data/districts");
  for (const year of Object.keys(plans)) {
    if (!/^\d{4}$/.test(year)) throw Error("Invalid district year");
    await cp(districts + "/" + year + ".topojson", outdir + "/data/districts/" + year + ".topojson");
  }
  await cp(districts + "/plans.json", outdir + "/data/districts/plans.json");
}

// Build the SDK and frame together so every ESM entry shares one React instance.
// Supply explicit named exports for the two CommonJS React entry points.
// Paths are relative because the frame can be served under a prefix.
const imports = {
  react: "./react.js", "react/jsx-runtime": "./jsx.js",
  "@models/map": "./map.js", "@models/ui": "./ui.js", "@models/data": "./data.js",
};
const common = {
  outdir, bundle: true, format: "esm", minify: true, jsx: "automatic",
  target: "es2022", define: { "process.env.NODE_ENV": '"production"' },
};
await build({
  ...common, splitting: true,
  loader: { ".woff": "file", ".woff2": "file" },
  assetNames: "fonts/[name]-[hash]",
  entryPoints: {
    fonts: "@models/ui/fonts.css",
    frame: "app/editor/frame.tsx", map: "app/editor/frame-map.tsx", ui: "@models/ui", data: host ? "app/editor/file-data.ts" : "@models/data",
    react: "shim:react", jsx: "shim:jsx",
  },
  plugins: [{
    name: "react-esm",
    setup(b) {
      b.onResolve({ filter: /^shim:/ }, ({ path }) => ({ path, namespace: "shim" }));
      b.onLoad({ filter: /.*/, namespace: "shim" }, ({ path }) => ({
        resolveDir: process.cwd(),
        contents: path === "shim:jsx"
          ? 'export { Fragment, jsx, jsxs } from "react/jsx-runtime"'
          : 'export { default, ' + Object.keys(React).filter(k => k !== "default" && k !== "module.exports").join(",") + ' } from "react"',
      }));
    },
  }],
});
if (!host) {
  await cp("public/favicon.svg", outdir + "/favicon.svg");
  await build({ ...common, entryPoints: { editor: "app/editor/main.tsx" }, plugins: [{
    name: "example-source",
    setup(b) {
      b.onLoad({ filter: /examples\/.*\.tsx$/ }, async args => ({
        contents: await readFile(args.path.split("?")[0], "utf8"), loader: "text",
      }));
    },
  }] });
  await buildStandalone(common);
  await writeFile(outdir + "/index.html", `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Models · Playground</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/editor.css">
<div id="root"></div><script type="module" src="/editor.js"></script></html>`);
}
const map = JSON.stringify({ imports });
const hash = createHash("sha256").update(map).digest("base64");
await writeFile(outdir + "/frame.html", `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Model preview</title><link crossorigin="anonymous" rel="stylesheet" href="./fonts.css"><style>
:root{--models-font-display:var(--models-font-title)}
body{margin:0;font:14px/1.45 var(--models-font-body);color:#222528}
h1,h2,h3,h4,h5,h6{font-family:var(--models-font-display);font-weight:700;letter-spacing:-.02em}
h1{font-size:clamp(26px,5vw,40px);line-height:1.1;margin:0 0 12px}
button,input,select,output{font-family:var(--models-font-sans)}
button{font-size:inherit;cursor:pointer}
code,pre{font-family:var(--models-font-mono)}
</style><script type="importmap">${map}</script>
<div id="root" data-parent-origin="${host}"></div><script type="module" src="./frame.js"></script></html>`);
// On the dedicated Worker, enforce the frame policy on every asset path.
const framePolicy = `sandbox allow-scripts; default-src 'none'; script-src ${assets} blob: 'sha256-${hash}'; worker-src 'none'; style-src ${assets} 'unsafe-inline'; font-src ${assets}; connect-src ${data}${host ? ' ' + host + '/api/v1/inputs/' : ''}; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors ${host || "'self'"}`;
const pagePolicies = usercontent || sameOrigin ? `
  Content-Security-Policy: ${framePolicy}` : `
/
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
/swingometer*
  Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src ${data}; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'
/frame
  Content-Security-Policy: ${framePolicy}`;
await writeFile(outdir + "/_headers", `/*
  Access-Control-Allow-Origin: *
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex${pagePolicies}
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/data/objects/*
  Cache-Control: public, max-age=31536000, immutable
`);
