import { boot } from "@models/runtime";
import { firstPaint } from "./first-paint";
import { createShapeSource, MapRendererContext, ShapeSourceContext } from "@models/map";
import { Dataset, httpSource } from "@models/data";

const renderer = new URLSearchParams(location.hash.slice(1)).has("lite") ? "svg" : "webgl";
const baseUrl = new URL("/data/", document.URL).href;
boot(async children => {
  const dataset = await Dataset.open(httpSource(baseUrl));
  const shapes = createShapeSource({ baseUrl, files: dataset.manifest.shapes, worker: false });
  return <MapRendererContext.Provider value={renderer}>
    <ShapeSourceContext.Provider value={shapes}>{children}</ShapeSourceContext.Provider>
  </MapRendererContext.Provider>;
}, document.getElementById("root")!.dataset.parentOrigin || undefined, firstPaint);
