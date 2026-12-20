// Run with node --experimental-strip-types scripts/state-icons.mjs from apps/web.
import { readFile, writeFile } from "node:fs/promises";
import { filter, presimplify, simplify } from "topojson-simplify";
import { stateSnapshot } from "@models/map/snapshot";
import { STATES } from "@models/map/ids";

const topo = JSON.parse(await readFile("../components/public/geo/shapes/national.topojson", "utf8"));
const states = filter({ ...topo, objects: { states: topo.objects.states } });
const { paths } = stateSnapshot(simplify(presimplify(states), 30_000_000));
const icons = STATES.map(([id, postal]) => {
  const { d, viewBox } = paths.find(path => path.id === id);
  if (!d) throw Error("Missing state " + postal);
  return '  "' + postal + '": ' + JSON.stringify({ d, viewBox });
});
await writeFile("app/publish/states.json", "{\n" + icons.join(",\n") + "\n}\n");
