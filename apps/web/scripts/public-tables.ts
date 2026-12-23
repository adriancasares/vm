import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// Ship the same immutable Arrow bytes in local development, tests and the
// host Worker without requiring a database seed or a live sandbox origin.
export function publicTables(): Plugin {
  const id = "virtual:public-tables";
  return {
    name: "public-notebook-tables",
    resolveId(source) { if (source === id) return "\0" + id; },
    load(path) {
      if (path !== "\0" + id) return;
      const script = new URL("../../../pipeline/publish/catalog.ts", import.meta.url);
      const data = execFileSync(process.execPath, ["--experimental-strip-types", fileURLToPath(script)],
        { encoding: "utf8", maxBuffer: 4 * 1024 ** 2 });
      return "export default " + data;
    },
  };
}
