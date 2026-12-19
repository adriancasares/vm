import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function buildStandalone(common) {
  // Only standalone artifacts use compat. Keep the editor frame on React.
  const options = {
    ...common,
    alias: {
      "react-dom/client": "preact/compat/client", "react-dom": "preact/compat",
      "react/jsx-runtime": "preact/jsx-runtime", react: "preact/compat",
    },
  };
  const temp = await mkdtemp(join(tmpdir(), "models-render-"));
  try {
    await build({
      ...options, platform: "node", outdir: temp, outExtension: { ".js": ".mjs" },
      entryPoints: ["playground/render.mjs"], external: ["./DeckStates.tsx"],
    });
    const { render } = await import(pathToFileURL(join(temp, "render.mjs")));
    await render(common.outdir);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  await build({
    ...options, splitting: true, outdir: common.outdir + "/viewer",
    entryPoints: { main: "app/standalone/viewer.tsx" },
  });
}
