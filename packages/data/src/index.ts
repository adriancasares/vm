export type { Column, DataSource, GeographyRef, Level, Manifest, ShapeFile, TableInfo } from "./manifest.ts";
export { readManifest } from "./manifest.ts";
export { httpSource, memorySource } from "./source.ts";
export { Dataset } from "./dataset.ts";
export { AlignedTable, Geography } from "./table.ts";
export { project, ResultSet, type ElectionRef, type Scenario, type Swing } from "./results.ts";
export { openArrowTable, readArrowTable, type ArrowCell, type ArrowTable } from "./arrow.ts";
