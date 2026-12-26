import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const folder = new URL("../.wrangler/previews/", import.meta.url);
const manifest = fileURLToPath(new URL("manifest.json", folder));

// Prototype only. Serve images made by capture-previews.mjs to the local host.
// They can show private content, so a production build always gets an empty list.
export function previewCaptures(): Plugin {
  const id = "virtual:preview-captures";
  let serving = false;
  return {
    name: "preview-captures",
    configResolved(config) { serving = config.command === "serve" && config.mode !== "test"; },
    resolveId(source) { if (source === id) return "\0" + id; },
    load(path) {
      if (path !== "\0" + id) return;
      if (!serving) return "export default {}";
      return "export default " + (existsSync(manifest) ? readFileSync(manifest, "utf8") : "{}");
    },
    configureServer(server) {
      server.middlewares.use("/__previews", (req, res) => {
        // The watcher skips .wrangler, so the script asks for a reload when it finishes.
        if (req.method === "POST" && req.url === "/reload") {
          for (const { moduleGraph } of Object.values(server.environments)) {
            const module = moduleGraph.getModuleById("\0" + id);
            if (module) moduleGraph.invalidateModule(module);
          }
          server.ws.send({ type: "full-reload" });
          return res.end();
        }
        const name = /^\/([a-zA-Z0-9]{12}(?:-small|-\d+)?\.png)(\?|$)/.exec(req.url ?? "")?.[1];
        const file = name && new URL(name, folder);
        if (!file || !existsSync(file)) { res.statusCode = 404; return res.end(); }
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-cache");
        res.end(readFileSync(file));
      });
    },
  };
}
