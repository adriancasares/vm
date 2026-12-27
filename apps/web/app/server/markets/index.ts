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

