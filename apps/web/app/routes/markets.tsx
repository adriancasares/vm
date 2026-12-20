import { useEffect, useState } from "react";
import { Link, redirect } from "react-router";
import { enabledMarkets, type QuoteResult } from "../server/api/quotes";
import { getServices } from "../server/context";
import type { Provider, Quote } from "../server/markets";
import { getCaller } from "../server/session";
import type { Route } from "./+types/markets";
import "./markets.css";

export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request, context }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  if (caller?.via !== "cookie") throw redirect("/");
  return { enabled: enabledMarkets(s.env) };
}

const providers = { kalshi: "Kalshi", polymarket: "Polymarket" };
const example: Quote[] = [
  { provider: "kalshi", id: "Illustrative YES contract", bid: 0.53, ask: 0.55 },
  { provider: "polymarket", id: "Illustrative YES token", bid: 0.49, ask: 0.53 },
];

function cents(n: number | null) {
  return n === null ? "—" : Number((n * 100).toFixed(2)) + "¢";
}

function Prices({ quotes }: { quotes: Array<Quote | QuoteResult> }) {
  return <div className="quote-grid">{quotes.map(q => {
    const midpoint = q.bid !== null && q.ask !== null ? (q.bid + q.ask) / 2 : null;
    const levels: [string, number | null][] = [
      ["Bid", q.bid], ["Ask", q.ask], ["Spread", q.ask === null || q.bid === null ? null : q.ask - q.bid],
    ];
    const unavailable = "unavailable" in q && q.unavailable;
    return <article key={q.provider} aria-label={providers[q.provider]}>
      <h2>{providers[q.provider]}</h2>
      <p className="market-id">{q.id}</p>
      {unavailable ? <p role="alert">Quote unavailable. Check the market ID or try again.</p> : <>
        <div className="market-mid">{cents(midpoint)} <span>midpoint</span></div>
        <div className="price-scale" aria-hidden="true">
          {midpoint !== null && <div style={{ width: (100 * midpoint) + "%" }} />}
        </div>
        <dl>{levels.map(([label, price]) => <div key={label}><dt>{label}</dt><dd>{cents(price)}</dd></div>)}</dl>
        {midpoint === null && <p>A two-sided quote is unavailable.</p>}
      </>}
      {"checkedAt" in q && <small>Checked {new Date(q.checkedAt).toLocaleTimeString()}</small>}
    </article>;
  })}</div>;
}

type Selection = Partial<Record<Provider, string>>;
function Watch({ selection, auto }: { selection: Selection; auto: boolean }) {
  const [results, setResults] = useState<QuoteResult[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setResults(undefined);
    setError("");
    const controller = new AbortController();
    let timer: number | undefined;
    let pending = false;
    async function load() {
      if (controller.signal.aborted || pending || (auto && document.hidden)) return;
      pending = true;
      setBusy(true);
      try {
        const response = await fetch("/api/v1/markets", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(selection), signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json() as { error: { message: string } };
          if (!controller.signal.aborted) setError(body.error.message);
          return;
        }
        const next = await response.json() as QuoteResult[];
        if (!controller.signal.aborted) { setError(""); setResults(next); }
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t update prices. Check your connection and retry.");
      } finally {
        pending = false;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    if (auto) timer = window.setInterval(load, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [selection, auto]);
  if (error) return <p role="alert">{error}</p>;
  return <section aria-busy={busy}>{results ? <Prices quotes={results} /> : <p role="status">Checking prices…</p>}</section>;
}

export default function Markets({ loaderData: { enabled } }: Route.ComponentProps) {
  const [selection, setSelection] = useState<Selection>();
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState("");
  return <main className="library markets">
    <title>Markets · Models</title>
    <header className="masthead">
      <Link className="wordmark" to="/">Models</Link>
      <nav aria-label="Collections">
        <Link to="/">Your artifacts</Link><Link to="/datasets">Datasets</Link>
        <Link to="/markets" aria-current="page">Markets</Link>
      </nav>
    </header>
    <h1>Market prices</h1>
    <p className="muted">Compare the same outcome across exchanges. Check the question, deadline and settlement rules on both.</p>
    {enabled.length > 0 && <form className="create" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const next: Selection = {};
      for (const p of enabled) {
        const id = String(form.get(p) ?? "").trim();
        if (id) next[p] = p === "kalshi" ? id.toUpperCase() : id;
      }
      if (!Object.keys(next).length) { setError("Enter at least one market ID."); return; }
      setError("");
      setSelection(next);
    }}>
      {enabled.includes("kalshi") && <label>Kalshi YES market ticker<input name="kalshi" maxLength={128} autoComplete="off" /></label>}
      {enabled.includes("polymarket") && <label>Polymarket outcome token ID<input name="polymarket" inputMode="numeric" maxLength={78} autoComplete="off" /></label>}
      <div className="row">
        <button className="primary" type="submit">{selection ? "Refresh quotes" : "Check prices"}</button>
        <label><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Update every minute</label>
        {selection && <button type="reset" onClick={() => { setAuto(false); setSelection(undefined); setError(""); }}>Clear</button>}
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
    {selection ? <Watch selection={selection} auto={auto} /> : <>
      <p className="example-note"><strong>Simulated prices</strong> · {enabled.length
        ? "Enter a market above to see current quotes." : "Live feeds are disabled on this host."}</p>
      <Prices quotes={example} />
    </>}
    <p className="muted">The midpoint is halfway between the highest bid and lowest ask. The spread is the difference.
      Prices are in cents per $1 contract.</p>
  </main>;
}
