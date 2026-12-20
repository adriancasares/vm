export type Provider = "kalshi" | "polymarket";

export interface Quote {
  provider: Provider;
  id: string;
  bid: number | null;
  ask: number | null;
}

export function validMarketId(provider: Provider, id: string): boolean {
  if (typeof id !== "string") return false;
  if (provider === "kalshi") return /^[A-Z0-9][A-Z0-9._-]{0,127}$/.test(id);
  return provider === "polymarket" && /^[1-9][0-9]{0,77}$/.test(id) && BigInt(id) < 2n ** 256n;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid market response");
  return value as Record<string, unknown>;
}

function decimal(value: unknown) {
  if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw Error("Invalid quote decimal");
  }
  return Number(value);
}

function priceAtSize(price: unknown, size: unknown): number | null {
  const quantity = decimal(size);
  if (!quantity) return null;
  const amount = decimal(price);
  if (amount > 1) throw Error("Price outside unit interval");
  return amount;
}

// A book can be empty on just one side. Avoid assuming an order for price levels.
function best(levels: unknown, choose: (a: number, b: number) => number) {
  if (!Array.isArray(levels)) throw Error("Missing book levels");
  let result: number | null = null;
  for (const level of levels) {
    const { price, size } = record(level);
    const amount = priceAtSize(price, size);
    if (amount !== null) result = result === null ? amount : choose(result, amount);
  }
  return result;
}

// Workers supports manual redirects. Reject 3xx responses without ever
// following a provider's Location header to a different destination.
const readOptions = { method: "GET", redirect: "manual", credentials: "omit", cache: "no-store" } as const;

/** One read, using a caller-supplied transport. The caller must authorize provider use first. */
export async function fetchQuote(provider: Provider, id: string, fetcher: typeof fetch): Promise<Quote> {
  if (!validMarketId(provider, id)) throw Error("Invalid market identifier");
  const url = provider === "kalshi"
    ? "https://external-api.kalshi.com/trade-api/v2/markets/" + id
    : "https://clob.polymarket.com/book?token_id=" + id;
  const response = await fetcher(url, readOptions);
  if (!response.ok || response.redirected) throw Error("Market request failed");
  const body = record(await response.json());
  let bid: number | null;
  let ask: number | null;
  if (provider === "kalshi") {
    const market = record(body.market);
    if (market.ticker !== id || market.market_type !== "binary" || market.status !== "active") {
      throw Error("Expected the requested active binary market");
    }
    bid = priceAtSize(market.yes_bid_dollars, market.yes_bid_size_fp);
    ask = priceAtSize(market.yes_ask_dollars, market.yes_ask_size_fp);
  } else {
    if (body.asset_id !== id) throw Error("Expected the requested outcome token");
    bid = best(body.bids, Math.max);
    ask = best(body.asks, Math.min);
  }
  if (bid !== null && ask !== null && bid > ask) throw Error("Crossed order book");
  return { provider, id, bid, ask };
}

/** Resolve an event or one contract within it. Never forward pasted URLs, credentials or tracking params. */
export async function eventOutcomes(link: string, fetcher: typeof fetch) {
  const url = new URL(link);
  const path = /^\/event\/([a-z0-9][a-z0-9-]{0,255})(?:\/([a-z0-9][a-z0-9-]{0,255}))?\/?$/.exec(url.pathname);
  const slug = path?.[1];
  const contract = path?.[2];
  if (!slug || url.origin !== "https://polymarket.com" || url.username || url.password) {
    throw Error("Invalid event link");
  }
  const response = await fetcher("https://gamma-api.polymarket.com/events/slug/" + slug, {
    ...readOptions, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || response.redirected) throw Error("Event unavailable");
  const event = record(await response.json());
  if (event.slug !== slug || !Array.isArray(event.markets) || event.closed) throw Error("Invalid event");
  const choices: { label: string; tokenId: string }[] = [];
  for (const item of event.markets) {
    const market = record(item);
    if (contract && market.slug !== contract) continue;
    if (!market.active || market.closed || market.enableOrderBook === false ||
        typeof market.question !== "string" || !market.clobTokenIds || !market.outcomes) continue;
    const labels: unknown = typeof market.outcomes === "string" ? JSON.parse(market.outcomes) : market.outcomes;
    const ids: unknown = typeof market.clobTokenIds === "string" ? JSON.parse(market.clobTokenIds) : market.clobTokenIds;
    if (!Array.isArray(labels) || !Array.isArray(ids) || labels.length !== ids.length) continue;
    for (const [i, tokenId] of ids.entries()) {
      if (typeof labels[i] === "string" && validMarketId("polymarket", tokenId)) {
        choices.push({ label: market.question + " · " + labels[i], tokenId });
      }
    }
  }
  return choices;
}
