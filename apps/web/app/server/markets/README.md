# Read-only market quotes

`fetchQuote(provider, id, fetcher)` reads one snapshot using an injected HTTP
transport. The host is responsible for authorization, timeouts and rate limits.
This module has no account, trading, storage, streaming or publishing behavior.
Run `pnpm --filter web test test/markets.test.ts` for synthetic offline examples.

- [Kalshi Get Market](https://docs.kalshi.com/api-reference/market/get-market)
  takes a market ticker. The adapter accepts 1–128 uppercase ASCII letters,
  digits, dots, underscores or hyphens, starting with a letter or digit.
  It reads the YES dollar quotes for an
  [active](https://docs.kalshi.com/getting_started/market_lifecycle) binary market.
- [Polymarket Get order book](https://docs.polymarket.com/api-reference/market-data/get-order-book)
  takes a **specific outcome token ID**. Use a positive unsigned 256-bit integer
  in canonical decimal string form. Keep it as text throughout. The adapter
  returns the highest bid and lowest ask with positive size for that token.

Prices are numbers from 0 to 1. A side with no resting size is `null`.
Malformed responses, mismatched identifiers, inactive Kalshi markets and
crossed books fail the read. Neither side defaults to the last trade.

## Before enabling a feed

Public endpoint accessibility alone does not grant redistribution rights.
The [Kalshi Developer Agreement, §3](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf)
limits standard use to the member's own trading and requires prior written
permission to share data. [Polymarket's terms](https://polymarket.com/tos)
restrict data access and distribution for market data distributors and
certain financial entities. Verify coverage of the intended use and obtain
any necessary permissions before connecting a live transport.

The authenticated host checks two independent settings. The comparison
page uses `MARKET_DATA_PROVIDERS`. Model reads at `POST /api/v1/markets/input`
require `MODEL_MARKET_PROVIDER=polymarket` and a browser session on every
request. On hosted deployments both routes and event lookup restrict
Polymarket to one verified email set by the `POLYMARKET_OWNER_EMAIL`
secret. Without it, Polymarket is unavailable except in local development.
Publishing a model grants no access to a feed.

When model reads are enabled, authors can also paste a Polymarket event
link. The host extracts the slug for [Get event by slug](https://docs.polymarket.com/api-reference/events/get-event-by-slug)
and pairs active market outcomes with their corresponding token IDs.
An event link lists all active markets. A link ending in a specific
market slug shows only that contract’s outcomes.
The saved binding contains the chosen token ID and local input name.
