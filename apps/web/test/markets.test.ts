import { expect, it, vi } from "vitest";
import { eventOutcomes, fetchQuote, validMarketId, type Provider } from "../app/server/markets";

const ticker = "KXEXAMPLE-30JAN01-T4.5";
const token = "12345678901234567890123456789012345678901234567890123456789012345678901234567";
const market = {
  ticker, market_type: "binary", status: "active",
  yes_bid_dollars: "0.5425", yes_bid_size_fp: "40.00",
  yes_ask_dollars: "0.5500", yes_ask_size_fp: "8.00",
  no_bid_dollars: "0.4500", last_price_dollars: "0.5400",
};
const book = {
  asset_id: token, market: "0x" + "1".repeat(64),
  bids: [{ price: "0.44", size: "52" }, { price: "0.49", size: "33.5" }],
  asks: [{ price: "0.53", size: "72" }, { price: "0.60", size: "1" }],
  last_trade_price: "0.51",
};
const fake = (body: unknown) => vi.fn<typeof fetch>(async () => Response.json(body));

it("requests only the Kalshi market and reads dollar prices for YES", async () => {
  const transport = fake({ market });
  expect(await fetchQuote("kalshi", ticker, transport)).toEqual({ provider: "kalshi", id: ticker, bid: 0.5425, ask: 0.55 });
  expect(transport).toHaveBeenCalledExactlyOnceWith("https://external-api.kalshi.com/trade-api/v2/markets/" + ticker,
    { method: "GET", redirect: "manual", credentials: "omit", cache: "no-store" });
});

it("preserves an exact Polymarket token ID and takes the best price on each side", async () => {
  const transport = fake(book);
  expect(await fetchQuote("polymarket", token, transport)).toEqual({ provider: "polymarket", id: token, bid: 0.49, ask: 0.53 });
  expect(transport).toHaveBeenCalledExactlyOnceWith("https://clob.polymarket.com/book?token_id=" + token,
    { method: "GET", redirect: "manual", credentials: "omit", cache: "no-store" });
});

it("distinguishes zero prices from absent sides and never substitutes a last trade", async () => {
  const kalshi = fake({ market: { ...market, yes_bid_dollars: "0.0000", yes_ask_size_fp: "0.00" } });
  expect(await fetchQuote("kalshi", ticker, kalshi)).toMatchObject({ bid: 0, ask: null });
  const empty = fake({ ...book, bids: [], asks: [{ price: "0.61", size: "0" }] });
  expect(await fetchQuote("polymarket", token, empty)).toMatchObject({ bid: null, ask: null });
});

it("rejects unknown providers, URL fragments, paths and noncanonical token IDs before fetch", async () => {
  const transport = fake({});
  for (const id of ["", "..", "../X", "ABC?x", "A#B", "A/B", "A%2FB", "A".repeat(129)]) {
    await expect(fetchQuote("kalshi", id, transport)).rejects.toThrow();
  }
  for (const id of ["0", "01", "0x10", "-1", "1&url=2", "3.5", String(2n ** 256n)]) {
    await expect(fetchQuote("polymarket", id, transport)).rejects.toThrow();
  }
  await expect(fetchQuote("unknown" as Provider, "23", transport)).rejects.toThrow();
  expect(validMarketId("polymarket", String(2n ** 256n - 1n))).toBe(true);
  expect(transport).not.toHaveBeenCalled();
});

it("rejects wrong contracts, inactive markets, invalid prices, missing fields and crossed books", async () => {
  for (const overrides of [
    { ticker: "OTHER" }, { market_type: "scalar" }, { status: "closed" }, { yes_bid_dollars: "0.41USD" },
    { yes_bid_dollars: "-1" }, { yes_ask_dollars: "1.01" }, { yes_ask_dollars: null },
    { yes_bid_size_fp: undefined }, { yes_ask_dollars: "0.42" },
  ]) {
    await expect(fetchQuote("kalshi", ticker, fake({ market: { ...market, ...overrides } }))).rejects.toThrow();
  }
  for (const overrides of [
    { asset_id: "123" }, { asks: null }, { bids: [null] }, { asks: [{ price: "NaN", size: "5" }] },
    { asks: [{ price: "0.2", size: "5" }] },
  ]) {
    await expect(fetchQuote("polymarket", token, fake({ ...book, ...overrides }))).rejects.toThrow();
  }
});

it("rejects HTTP failures and non-JSON responses", async () => {
  await expect(fetchQuote("kalshi", ticker, async () => new Response("detail", { status: 429 }))).rejects.toThrow("Market request failed");
  await expect(fetchQuote("polymarket", token, async () => new Response("<html>"))).rejects.toThrow();
});

it("resolves active outcome names to exact IDs through a fixed event endpoint", async () => {
  const market = { slug: "contract", question: "Example?", active: true, outcomes: '["Yes","No"]', clobTokenIds: JSON.stringify([token, "22"]) };
  const transport = fake({ slug: "example", markets: [
    { ...market, slug: "other", clobTokenIds: '["34","35"]' },
    market, { ...market, closed: true }, { ...market, clobTokenIds: '["33"]' },
  ] });
  for (const bad of ["https://evil.example/event/example", "https://polymarket.com/event/a%2Fb", "https://polymarket.com/profile/u"]) {
    await expect(eventOutcomes(bad, transport)).rejects.toThrow();
  }
  expect(transport).not.toHaveBeenCalled();
  expect(await eventOutcomes("https://polymarket.com/event/example/contract?tracking=1", transport)).toEqual([
    { label: "Example? · Yes", tokenId: token }, { label: "Example? · No", tokenId: "22" },
  ]);
  expect(await eventOutcomes("https://polymarket.com/event/example/", transport)).toHaveLength(4);
  expect(await eventOutcomes("https://polymarket.com/event/example/missing", transport)).toEqual([]);
  expect(transport).toHaveBeenCalledWith("https://gamma-api.polymarket.com/events/slug/example",
    expect.objectContaining({ credentials: "omit", redirect: "manual" }));
});

it("rejects provider redirects in Worker-compatible manual mode", async () => {
  const transport = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.redirect !== "manual") throw Error("Expected a manual redirect");
    return Response.redirect("https://example.com/elsewhere", 302);
  });
  await expect(eventOutcomes("https://polymarket.com/event/example", transport)).rejects.toThrow("Event unavailable");
  await expect(fetchQuote("polymarket", token, transport)).rejects.toThrow("Market request failed");
  expect(transport).toHaveBeenCalledTimes(2);
});
