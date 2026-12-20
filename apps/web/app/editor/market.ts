import type { MarketSnapshot } from "@models/protocol";
import type { QuoteResult } from "../server/api/quotes";

const interval = 60_000;
const empty = (status: MarketSnapshot["status"], checkedAt: number | null = null): MarketSnapshot =>
  ({ status, checkedAt, bid: null, ask: null, midpoint: null });

/** One subscription for the mounted frame. Never reuse a price after a failed check. */
export function watchMarket(tokenId: string, send: (snapshot: MarketSnapshot) => void) {
  const controller = new AbortController();
  let checking = false;
  let next = 0;
  let lastCheck: number | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let expiry: ReturnType<typeof setTimeout>;

  function expire() {
    if (lastCheck !== null) send(empty("stale", lastCheck));
  }

  async function check() {
    if (checking || document.hidden || controller.signal.aborted) return;
    clearTimeout(timer);
    const delay = next - Date.now();
    if (delay > 0) {
      timer = setTimeout(check, delay);
      return;
    }
    checking = true;
    next = Date.now() + interval;
    try {
      const res = await fetch("/api/v1/markets/input", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ polymarket: tokenId }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (controller.signal.aborted) return;
      if (res.status === 401 || res.status === 403) {
        send(empty(res.status === 401 ? "sign-in" : "disabled"));
        stop();
        return;
      }
      if (!res.ok) throw Error();
      const [quote] = await res.json() as QuoteResult[];
      if (controller.signal.aborted) return;
      if (quote.id !== tokenId || quote.provider !== "polymarket" || quote.unavailable) throw Error();
      const { bid, ask, checkedAt } = quote;
      const midpoint = bid === null || ask === null ? null : (bid + ask) / 2;
      lastCheck = checkedAt;
      clearTimeout(expiry);
      expiry = setTimeout(expire, interval + 15_000);
      send({ bid, ask, midpoint, checkedAt, status: midpoint === null ? "incomplete" : "live" });
    } catch {
      if (controller.signal.aborted) return;
      clearTimeout(expiry);
      if (lastCheck === null) send(empty("unavailable"));
      else expire();
    } finally {
      checking = false;
      if (!controller.signal.aborted && !document.hidden) timer = setTimeout(check, Math.max(0, next - Date.now()));
    }
  }

  function stop() {
    controller.abort();
    clearTimeout(timer);
    clearTimeout(expiry);
    document.removeEventListener("visibilitychange", check);
  }

  document.addEventListener("visibilitychange", check);
  void check();
  return stop;
}
