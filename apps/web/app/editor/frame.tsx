import { boot } from "@models/runtime";
import { createShapeSource, ShapeSourceContext } from "@models/map";
import { Dataset, httpSource } from "@models/data";

const baseUrl = new URL("/data/", document.URL).href;
boot(async children => {
  const dataset = await Dataset.open(httpSource(baseUrl));
  const shapes = createShapeSource({ baseUrl, files: dataset.manifest.shapes, worker: false });
  return <ShapeSourceContext.Provider value={shapes}>{children}</ShapeSourceContext.Provider>;
}, document.getElementById("root")!.dataset.parentOrigin || undefined);
