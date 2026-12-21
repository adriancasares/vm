import { useEffect, useState, type ReactNode } from "react";
import { boot } from "@models/runtime";
import { firstPaint } from "./first-paint";
import { createShapeSource, MapRendererContext, ShapeSourceContext } from "@models/map";
import { Dataset, httpSource } from "@models/data";

const lite = new URLSearchParams(location.hash.slice(1)).has("lite");
let shown!: () => void;
const visible = new Promise<void>(resolve => { shown = resolve; });

function Maps({ children }: { children: ReactNode }) {
  const [enhance, setEnhance] = useState(false);
  useEffect(() => {
    if (!lite) void visible.then(() => setEnhance(true));
  }, []);
  return <MapRendererContext.Provider value={enhance ? "progressive" : "svg"}>
    {children}
  </MapRendererContext.Provider>;
}

const baseUrl = new URL("/data/", document.URL).href;
boot(async children => {
  const dataset = await Dataset.open(httpSource(baseUrl));
  const shapes = createShapeSource({ baseUrl, files: dataset.manifest.shapes, worker: false });
  return <Maps>
    <ShapeSourceContext.Provider value={shapes}>{children}</ShapeSourceContext.Provider>
  </Maps>;
}, document.getElementById("root")!.dataset.parentOrigin || undefined, firstPaint, shown);
