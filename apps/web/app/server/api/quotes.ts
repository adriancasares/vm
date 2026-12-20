import { badRequest, forbidden, handle, readJson } from "../http";
import { fetchQuote, validMarketId, type Provider, type Quote } from "../markets";
import type { ServiceEnv, Services } from "../services";
import { requireUser } from "../session";

const providers: Provider[] = ["kalshi", "polymarket"];

export function enabledMarkets(env: ServiceEnv) {
  const enabled = env.MARKET_DATA_PROVIDERS?.split(",").map(s => s.trim());
  return providers.filter(p => enabled?.includes(p));
}

export type QuoteResult = Quote & { checkedAt: number; unavailable: boolean };

export function marketQuotes(request: Request, services: Services, fetcher = fetch) {
  return quotes(request, services, enabledMarkets(services.env), fetcher);
}

// Permission to show quotes on a comparison page is independent of permission
// to send them to model code. Check the viewer's session on every refresh.
export function modelQuote(request: Request, services: Services, fetcher = fetch) {
  return quotes(request, services, services.env.MODEL_MARKET_PROVIDER === "polymarket" ? ["polymarket"] : [], fetcher);
}

function quotes(request: Request, services: Services, enabled: Provider[], fetcher: typeof fetch) {
  return handle(async () => {
    await requireUser(request, services, { sessionOnly: true });
    const body = await readJson(request);
    const requests: { provider: Provider; id: string }[] = [];
    for (const [name, id] of Object.entries(body)) {
      const provider = providers.find(p => p === name);
      if (!provider) throw badRequest("Unknown market provider.");
      if (!enabled.includes(provider)) throw forbidden("This market provider is disabled.");
      if (typeof id !== "string" || !validMarketId(provider, id)) {
        throw badRequest(provider === "kalshi" ? "Enter a Kalshi market ticker." : "Enter a numeric Polymarket outcome token ID.");
      }
      requests.push({ provider, id });
    }
    if (!requests.length) throw badRequest("Choose at least one market.");
    const results = await Promise.all(requests.map(async ({ provider, id }): Promise<QuoteResult> => {
      try {
        const quote = await fetchQuote(provider, id, (url, init) =>
          fetcher(url, { ...init, signal: AbortSignal.timeout(8000) }));
        return { ...quote, checkedAt: Date.now(), unavailable: false };
      } catch {
        return { provider, id, checkedAt: Date.now(), unavailable: true, bid: null, ask: null };
      }
    }));
    return Response.json(results, { headers: { "Cache-Control": "private, no-store" } });
  });
}
