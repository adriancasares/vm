import { useMemo, useState } from "react";
import { statePostal, useGeometry } from "@models/map";
import { Select, typography, useParam } from "@models/ui";

export default function Model() {
  const { geometry, error } = useGeometry("county");
  const codes = useParam("codes", true, { label: "Show FIPS codes" });
  const search = useParam("search", true, { label: "Searchable" });
  const virtual = useParam("virtual", true, { label: "Virtualize list" });
  const order = useParam("order", "Name", { label: "Sort by", options: ["Name", "FIPS"] });
  const disabled = useParam("disabled", false, { label: "Disabled" });
  const size = useParam("size", 14, { label: "Text size", min: 12, max: 20 });
  // Keep the full list local. The host parameter panel accepts at most 500 options.
  const [value, setValue] = useState("04013");
  const counties = useMemo(() => {
    if (!geometry) return;
    const labels = Object.fromEntries(geometry.ids.map((id, i) =>
      [id, `${geometry.names[i]}, ${statePostal(geometry.states[i])}`]));
    const options = [...geometry.ids];
    if (order.value === "FIPS") options.sort();
    else options.sort((a, b) => labels[a].localeCompare(labels[b]));
    return { labels, options };
  }, [geometry, order.value]);

  if (error) return <p role="alert">{error.message}</p>;
  if (!counties) return <p>Loading counties…</p>;
  const { labels, options } = counties;
  return <Select searchable={search.value} virtualize={virtual.value}
    disabled={disabled.value} style={{ padding: 16, fontSize: size.value }}
    param={{ value, setValue, schema: {
      kind: "enum", name: "county", label: "Search counties", default: "04013", options,
    } }}
    format={id => labels[id]}
    renderOption={(id, label) => <>
      {codes.value && <span style={{ ...typography.code, fontSize: 12, background: "#e5f2eb",
        color: "#245946", padding: "3px 6px", borderRadius: 4 }}>{id}</span>}
      <span>{label}</span>
    </>} />;
}
