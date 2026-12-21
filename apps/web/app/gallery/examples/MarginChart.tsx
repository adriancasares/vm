import { MarginChart, useParam } from "@models/ui";

// Simulated R minus D margins in percentage points.
const margins = {
  "AZ-01": 3.5, "CA-13": -2, "CO-08": 1, "IA-01": -4.5,
  "ME-02": 0, "MI-07": 2, "NC-01": -3, "NE-02": 4,
  "NY-17": -1, "PA-07": 2.5, "VA-07": -1.5, "WI-03": 0.5,
};

export default function Model() {
  const swing = useParam("swing", 0, { label: "Swing toward R (pp)", min: -5, max: 5, step: 0.5 });
  const closest = useParam("closest", false, { label: "Closest first" });
  const count = Object.keys(margins).length;
  const topN = useParam("topN", count, { label: "Top N", min: 1, max: count });
  const fit = useParam("fitScale", false, { label: "Adjust to scale" });
  const rows = Object.entries(margins).map(([id, margin]) => ({ id, label: id, margin: margin + swing.value }));
  if (closest.value) rows.sort((a, b) => Math.abs(a.margin) - Math.abs(b.margin));

  return <MarginChart key={String(closest.value) + topN.value} label="District" rows={rows}
    visibleRows={4} topN={topN.value} fitScale={fit.value} minExtent={5}
    style={{ background: "white", fontSize: 13 }}
    format={n => n === 0 ? "Tie" : (n < 0 ? "D+" : "R+") + Math.abs(n).toFixed(1)} />;
}
