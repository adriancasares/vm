// Only public dataset IDs may be embedded in a saved artifact.
function tableSetup(publicId?: string) {
  const method = publicId ? "publicTable" : "selectedTable";
  return `import { ${method} } from "@models/data";

const table = await ${method}(${publicId ? JSON.stringify(publicId) : ""});`;
}

export function tableStarter(publicId?: string) {
  return `${tableSetup(publicId)}

export default function Model() {
  if (!table) return <p>Sign in and choose a dataset under My input to run this model.</p>;
  const { columns, rows, total } = table;
  return (
    <main style={{ padding: "5%" }}>
      <h1>{total} rows · {columns.length} columns</h1>
      <table cellPadding={8} style={{ textAlign: "left" }}>
        <thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{rows.slice(0, 20).map((row, i) =>
          <tr key={i}>{columns.map(c => <td key={c}>{String(row[c] ?? "—")}</td>)}</tr>
        )}</tbody>
      </table>
    </main>
  );
}
`;
}

function marketModel(name: string) {
  return `export default function Model() {
  const quote = useMarket("${name}");
  const [manual, setManual] = useState<number>();
  const weight = manual ?? quote?.midpoint ?? 0.5;
  const pct = (n: number) => +(n * 100).toFixed(2) + "%";
  const note = {
    disabled: "Live input unavailable for this account",
    "sign-in": "Sign in to use live prices",
    unavailable: "Price unavailable",
    incomplete: "No two-sided quote",
    stale: "Price out of date",
    live: "Midpoint " + pct(quote?.midpoint ?? 0),
  };
  return <>
    <section style={{ padding: "4% 5% 0", color: "#174e43" }}>
      <strong>Polymarket · {quote ? note[quote.status] : "Checking price…"}</strong>
      {quote?.checkedAt != null && <span> · Checked {new Date(quote.checkedAt).toLocaleTimeString()}</span>}
      <h1 style={{ marginTop: 12 }}>Outcome weight · {pct(weight)}</h1>
      <label>{manual != null ? "Manual" : quote?.midpoint != null ? "Following market" : "Fallback"} weight
        <input aria-label="Outcome weight" type="range" min="0" max="100" step="0.1"
          style={{ width: "100%", accentColor: "#117564" }}
          value={weight * 100} onChange={e => setManual(e.target.valueAsNumber / 100)} />
      </label>
      <button disabled={manual == null} onClick={() => setManual(undefined)}>Follow market</button>
    </section>
    {columns.length >= 3 ? <StateMap weight={weight} /> :
      <p style={{ padding: "0 5%" }}>To map both scenarios, choose a dataset under My input with a state ID and two numeric columns.</p>}
  </>;
}`;
}

export function stateMapStarter(publicId?: string, market?: { name: string; tokenId: string }) {
  const header = market ? `// @market ${market.name} polymarket ${market.tokenId}
import { useMarket } from "@models/ui";
` : "";
  return `${header}import { useMemo, useState } from "react";
import { Map, Fill, Borders, STATES, stateFips, stateName } from "@models/map";
import type { MapEvent } from "@models/map";
import { Legend, Tooltip, useParam } from "@models/ui";
${tableSetup(publicId)}

// Change these defaults to choose the opening view.
const columns = table?.columns ?? [];
const initialId = columns.find(c => /^(state|fips|postal|statefp|state_id)$/i.test(c)) ?? columns[0];
const measures = columns.filter(c => c !== initialId);
const initialValue = measures.find(c => /^value$/i.test(c))
  ?? measures.find(c => table?.rows.some(row => numeric(row[c]) != null))
  ?? measures[0];
const colors = ["#117564", "#f5c469", "#e2e6e8"];

function numeric(cell: unknown) {
  if (typeof cell !== "number" && typeof cell !== "string") return;
  if (String(cell).trim() && Number.isFinite(Number(cell))) return Number(cell);
}

function join(idColumn: string, valueColumn: string${market ? ", other: string, weight: number" : ""}) {
  const values: Record<string, number> = {};
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const unmatched: string[] = [];

  for (const row of table?.rows ?? []) {
    const key = String(row[idColumn] ?? "").trim();
    const id = stateFips(key.padStart(2, "0"));
    if (!id) {
      unmatched.push(key || "(blank)");
      continue;
    }
    // Skip every copy of a repeated state so row order never breaks ties.
    if (seen.has(id)) {
      duplicates.add(stateName(id) ?? id);
      delete values[id];
      continue;
    }
    seen.add(id);
    const value = numeric(row[valueColumn]);
    ${market ? `const alternative = numeric(row[other]);
    if (value != null && alternative != null) {
      values[id] = +(weight * value + (1 - weight) * alternative).toFixed(4);
    }` : "if (value != null) values[id] = value;"}
  }
  const missing = STATES.filter(([id]) => values[id] == null).map(([, code]) => code);
  return { values, missing, unmatched, duplicates };
}

${market ? marketModel(market.name) : `export default function Model() {
  if (!table) return <p>Sign in and choose a dataset under My input to map your data.</p>;
  if (columns.length < 2) return <p>Choose a table with a state ID and a numeric value.</p>;
  return <StateMap />;
}`}

function StateMap(${market ? "{ weight }: { weight: number }" : ""}) {
  const [id, setId] = useState(initialId);
  const [value, setValue] = useState(initialValue);${market ? `
  const [other, setOther] = useState(measures.find(c => c !== initialValue));` : ""}
  const [hover, setHover] = useState<MapEvent>();
  const top = useParam("top", 50, { label: "Highlight top (%)", min: 1, max: 100, step: 1 });
  const { values, missing, unmatched, duplicates } = useMemo(() => join(id, value${market ? ", other, weight" : ""}), [id, value${market ? ", other, weight" : ""}]);

  const ranked = Object.values(values).sort((a, b) => b - a);
  const cutoff = ranked[Math.ceil(ranked.length * top.value / 100) - 1];
  const options = columns.map(c => <option key={c} value={c}>{c}</option>);
  return (
    <main style={{ padding: "4% 5%", overflowWrap: "anywhere" }}>
      <h1>${market ? "Weighted projection" : "{value}"} by state</h1>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <label>State ID <select value={id} onChange={e => setId(e.target.value)}>{options}</select></label>
        <label>${market ? "Outcome" : "Value"} <select value={value} onChange={e => setValue(e.target.value)}>{options}</select></label>${market ? `
        <label>Otherwise <select value={other} onChange={e => setOther(e.target.value)}>{options}</select></label>` : ""}
      </div>
      <p>Use one row per state with a postal code or FIPS code.</p>
      {id === value${market ? " || other === id || other === value" : ""} ? <p>Choose distinct columns for the state and each value.</p> : <>
        {ranked.length ? <>
          <div style={{ position: "relative" }}>
            <Map geography="state" onHover={setHover} style={{ height: "clamp(170px, 50vh, 54vw)" }}>
              <Fill values={values} missing={colors[2]} color={(_, key) =>
                values[key] == null ? null : values[key] >= cutoff ? colors[0] : colors[1]} />
              <Borders />
            </Map>
            {hover && <Tooltip x={hover.x} y={hover.y}>
              {stateName(hover.unit.id)} · {values[hover.unit.id] ?? "No value"}
            </Tooltip>}
          </div>
          <Legend scale={{ domain: ["≥ " + cutoff, "< " + cutoff, "No value"], colors }} />
        </> : <p>No states matched a numeric value. Check the columns.</p>}
        <details style={{ marginTop: 14 }}>
          <summary>{ranked.length} mapped · {missing.length} missing · {unmatched.length} unmatched</summary>
          {!!missing.length && <p>Missing or invalid values — {missing.join(", ")}</p>}
          {!!duplicates.size && <p>Duplicates skipped — {[...duplicates].sort().join(", ")}</p>}
          {!!unmatched.length && <p>Unmatched IDs — {unmatched.slice(0, 10).join(", ")}{unmatched.length > 10 && "…"}</p>}
        </details>
      </>}
    </main>
  );
}
`;
}
