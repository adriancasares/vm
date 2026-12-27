import { expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { sourceArchive } from "../app/notebook/archive";

const entry = "analysis/forecast.notebook.md";

it("archives a monorepo notebook and rejects paths that could escape or collide", async () => {
  const files = { [entry]: "# Forecast", "shared/baseline.py": "print('Δ')" };
  const zip = await sourceArchive({ entry, files });
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.fromEntries(Object.entries(entries).map(([path, bytes]) => [path, strFromU8(bytes)]))).toEqual(files);
  for (const bad of ["../script", ".git/config", "shared/.env", "SHARED/baseline.py"]) {
    await expect(sourceArchive({ entry, files: { ...files, [bad]: "" } })).rejects.toThrow(/path/);
  }
});
