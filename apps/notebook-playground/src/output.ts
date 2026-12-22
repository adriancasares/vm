import { ChartLine, Table2 } from "lucide";
import { button, element } from "./ui";

type Value = string | number | null;
export type Result = { columns: string[]; values: Value[][]; asChart?: boolean };

export function table(columns: string[], rows: Value[][]) {
  const wrap = element("div", "table");
  const grid = element("table");
  const head = grid.createTHead().insertRow();
  for (const name of columns) head.append(element("th", "", name));
  const body = grid.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const v of row) tr.insertCell().textContent = v === null ? "NULL" : String(v);
  }
  wrap.append(grid);
  return wrap;
}

const label = (v: Value) => String(v).replace(/^2025-06-0?(\d+)$/, "Jun $1");
let series = 0;

function chart({ values, columns }: Result) {
  const plot = element("div", "plot");
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", columns[1] + " by " + columns[0]);
  const numbers = values.map(row => Number(row[1]));
  const max = Math.max(...numbers);
  const unit = 10 ** Math.floor(Math.log10(max / 3));
  const step = Math.ceil(max / (3 * unit)) * unit;
  const x = (i: number) => i * 100 / (numbers.length - 1);
  const y = (n: number) => 100 - n / step * 100 / 3;
  const path = numbers.map((v, i) => x(i) + "," + y(v)).join(" ");
  const id = "area" + series++;
  // Only computed coordinates enter the SVG. Query text and labels are text nodes.
  plot.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x2="0" y2="1">
      <stop stop-color="#23b287" stop-opacity=".28"/>
      <stop offset="1" stop-color="#23b287" stop-opacity=".025"/>
    </linearGradient></defs>
    <polygon fill="url(#${id})" points="0,100 ${path} 100,100"/>
    <polyline fill="none" stroke="#098763" stroke-width="2.5" stroke-linejoin="round"
      vector-effect="non-scaling-stroke" points="${path}"/>
  </svg>`;
  for (let i = 0; i <= 3; i++) {
    const line = element("span", "tick", (step * i).toLocaleString("en-US"));
    line.style.bottom = i * 100 / 3 + "%";
    plot.append(line);
  }
  const spacing = Math.max(1, Math.ceil(numbers.length / 6));
  for (let i = 0; i < numbers.length; i += spacing) {
    const tick = element("span", "date", label(values[i][0]));
    tick.style.left = x(i) + "%";
    plot.append(tick);
  }
  const point = element("div", "point");
  point.hidden = true;
  plot.append(point);
  plot.onpointermove = e => {
    const bounds = plot.getBoundingClientRect();
    const i = Math.max(0, Math.min(numbers.length - 1,
      Math.round((e.clientX - bounds.left) / bounds.width * (numbers.length - 1))));
    point.hidden = false;
    point.style.left = x(i) + "%";
    point.style.top = y(numbers[i]) + "%";
    point.classList.toggle("right", x(i) > 65);
    point.dataset.tip = label(values[i][0]) + " · " + numbers[i].toLocaleString("en-US");
  };
  plot.onpointerleave = () => { point.hidden = true; };
  return plot;
}

export function renderOutput(target: HTMLElement, result: Result) {
  const { columns, values } = result;
  const bar = element("div", "result-bar");
  const body = element("div");
  target.replaceChildren(bar, body);
  const numeric = values.map(row => row[1]);
  const canPlot = columns.length === 2 && values.length > 2 &&
    numeric.every(v => typeof v === "number" && v >= 0 && v < 1e16) && Math.max(...numeric.map(Number)) > 1e-10;
  const graph = button(ChartLine, "Chart", () => show(true), "Chart");
  const grid = button(Table2, "Table", () => show(false), "Table");
  const count = element("span", "", values.length + (values.length === 1 ? " row" : " rows"));
  if (canPlot) bar.append(graph);
  bar.append(grid, count);
  function show(asChart: boolean) {
    result.asChart = asChart;
    graph.setAttribute("aria-pressed", String(asChart));
    grid.setAttribute("aria-pressed", String(!asChart));
    body.replaceChildren(asChart ? chart(result) : table(columns, values));
  }
  show(result.asChart ?? canPlot);
}
