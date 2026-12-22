export const daily = `SELECT date, SUM(rides) AS trips
FROM bike_share
GROUP BY date
ORDER BY date`;

export const comparison = `SELECT day_type, ROUND(AVG(trips)) AS avg_trips
FROM (
  SELECT day_type, date, SUM(rides) AS trips
  FROM bike_share GROUP BY day_type, date
)
GROUP BY day_type`;

export const example = {
  type: "doc",
  content: [
    { type: "paragraph", content: [
      { type: "text", text: "How does ridership change throughout the week? Let’s explore " },
      { type: "text", marks: [{ type: "bold" }], text: "daily bike trips" },
      { type: "text", text: " in June." },
    ] },
    { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: daily }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Weekdays vs. weekends" }] },
    { type: "paragraph", content: [{ type: "text", text: "The dips line up with weekends. How big is the gap on an average day?" }] },
    { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: comparison }] },
    { type: "paragraph" },
  ],
};

// Fictional daily totals, split into two rider groups.
const totals = [2150, 3620, 4380, 4120, 4780, 3850, 2810, 2040, 3590, 4220,
  4990, 4470, 4080, 2660, 2360, 3840, 4580, 4250, 5190, 4460,
  3130, 2530, 4070, 5310, 4850, 5520, 4470, 3070, 2560, 4630];

export const columns = ["date", "day_type", "rider", "rides"];
export const rows = totals.flatMap((total, i) => {
  const date = "2025-06-" + String(i + 1).padStart(2, "0");
  const weekend = i % 7 === 0 || i % 7 === 6;
  const day = weekend ? "Weekend" : "Weekday";
  const members = Math.round(total * (weekend ? 0.56 : 0.8));
  return [[date, day, "Member", members], [date, day, "Casual", total - members]];
});
