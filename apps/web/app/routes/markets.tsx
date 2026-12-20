import { LibraryHeader } from "../LibraryHeader";
import { useEffect, useState } from "react";
import { data, redirect, useFetcher } from "react-router";
import { canUseModelMarket, enabledMarkets, type QuoteResult } from "../server/api/quotes";
import { getServices } from "../server/context";
import { eventOutcomes, validMarketId, type Provider, type Quote } from "../server/markets";
import { stateMapStarter } from "../lib/table-starter";
import { editorPath } from "../lib/urls";
import { createArtifactFor } from "../server/api/artifacts";
import { sandboxFrameUrl } from "../server/sandbox";
import { checkCsrf, getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/markets";
import "./markets.css";

export const headers = () => ({ "Cache-Control": "private, no-store" });
export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  if (caller?.via !== "cookie") throw redirect("/");
  const id = url.searchParams.get("dataset");
  const file = id ? (await s.store.datasets.get(id))?.file : undefined;
  if (id && !file) throw data("Public dataset unavailable", { status: 404 });
  return {
    account: libraryAccount(s.env, caller), enabled: enabledMarkets(s.env, caller.user),
    editor: !!sandboxFrameUrl(s), live: canUseModelMarket(s.env, caller.user),
    dataset: file && { id: file.id, name: file.name },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  if (caller?.via !== "cookie" || !sandboxFrameUrl(s)) throw redirect("/");
  try { checkCsrf(request, s.env); } catch { throw data("Invalid origin", { status: 403 }); }
  const form = await request.formData();
  if (form.get("intent") === "lookup") {
    if (!canUseModelMarket(s.env, caller.user)) throw data("Market lookup disabled", { status: 403 });
    const link = String(form.get("link") ?? "").trim();
    try {
      const choices = await eventOutcomes(link, fetch);
      return { link, choices, error: choices.length ? "" : "No active outcomes found for this event." };
    } catch {
      return { error: "Couldn’t load outcomes. Check the Polymarket event link or use a token ID." };
    }
  }
  const tokenId = String(form.get("tokenId") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  if (!validMarketId("polymarket", tokenId)) return { error: "Enter a valid decimal outcome token ID." };
  if (!/^[A-Za-z][\w-]{0,39}$/.test(name)) return { error: "Start the input name with a letter. Use up to 40 letters, numbers, underscores or hyphens." };
  const id = String(form.get("dataset") ?? "");
  if (id && !await s.store.datasets.get(id)) return { error: "This dataset is no longer public." };
  const artifact = await createArtifactFor(s, caller.user.id, {
    title: "Polymarket · " + name, visibility: "private",
    files: { "model.tsx": stateMapStarter(id || undefined, { name, tokenId }) },
  });
  return redirect(editorPath(artifact.id));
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

export default function Markets({ loaderData: { enabled, account, editor, live, dataset } }: Route.ComponentProps) {
  const create = useFetcher<typeof action>();
  const lookup = useFetcher<typeof action>();
  // A paste into the server-rendered input can be lost before React attaches
  // the handler that keeps the link, outcome and token in sync.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [link, setLink] = useState("");
  const [token, setToken] = useState("");
  const choices = lookup.data && "link" in lookup.data && lookup.data.link === link.trim()
    ? lookup.data.choices : [];
  const [selection, setSelection] = useState<Selection>();
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState("");
  return <main className="library markets">
    <title>Markets · Models</title>
    <LibraryHeader {...account} />
    <h1>Market prices</h1>
    {editor && <section className="market-starter">
      <h2>Use Polymarket in a model</h2>
      <p>Choose one outcome. The starter uses its midpoint as a weight you can adjust.
        {dataset ? <> Blend two columns from <strong>{dataset.name}</strong>.</>
          : " Optionally attach a state table with two scenario columns in the editor."}</p>
      <p className="market-access">{live ? "Your account can use live prices. Other readers can adjust the weight manually."
        : "Live prices are unavailable for your account. You can still build with a manual weight."}</p>
      {live && <lookup.Form method="post" className="create">
        <label>Polymarket event link<input name="link" type="url" required disabled={!ready} value={link}
          placeholder="https://polymarket.com/event/…" onChange={e => { setLink(e.target.value); setToken(""); }} /></label>
        <div className="row">
          <button name="intent" value="lookup" disabled={!ready || lookup.state !== "idle"}>Find outcomes</button>
          {lookup.data?.error && <span role="alert">{lookup.data.error}</span>}
        </div>
        {!!choices.length && <label className="outcome-list">Market outcome
          <select value={token} onChange={e => setToken(e.target.value)}>
            <option value="">Choose an outcome</option>
            {choices.map(choice => <option key={choice.tokenId} value={choice.tokenId}>{choice.label}</option>)}
          </select>
        </label>}
      </lookup.Form>}
      <create.Form method="post" className="create">
        {dataset && <input type="hidden" name="dataset" value={dataset.id} />}
        <label>Outcome token ID<input name="tokenId" inputMode="numeric" disabled={!ready} required maxLength={78}
          value={token} onChange={e => setToken(e.target.value)} placeholder="Paste the outcome’s token ID" autoComplete="off" /></label>
        <label>Input name<input name="name" defaultValue="weight" maxLength={40} required /></label>
        <div className="row">
          <button className="primary" disabled={!ready || create.state !== "idle"}>Create private model</button>
          {create.data?.error && <span role="alert">{create.data.error}</span>}
        </div>
      </create.Form>
    </section>}
    <h2>Compare prices</h2>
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
        ? "Enter a market above to see current quotes." : "Live comparisons are disabled on this host."}</p>
      <Prices quotes={example} />
    </>}
    <p className="muted">The midpoint is halfway between the highest bid and lowest ask. The spread is the difference.
      Prices are in cents per $1 contract.</p>
  </main>;
}
