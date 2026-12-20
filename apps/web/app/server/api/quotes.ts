import { isLocalBaseURL, type AuthUser } from "../auth";
import { badRequest, forbidden, handle, readJson } from "../http";
import { fetchQuote, validMarketId, type Provider, type Quote } from "../markets";
import type { ServiceEnv, Services } from "../services";
import { requireUser } from "../session";

const providers: Provider[] = ["kalshi", "polymarket"];

// Hosted Polymarket access fails closed without a verified owner. The
// localhost development account is synthetic and has no verified email.
function canReadPolymarket(env: ServiceEnv, user: AuthUser) {
  const owner = env.POLYMARKET_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner) return isLocalBaseURL(env.BETTER_AUTH_URL);
  return user.emailVerified === true && user.email.toLowerCase() === owner;
}

export function canUseModelMarket(env: ServiceEnv, user: AuthUser) {
  return env.MODEL_MARKET_PROVIDER === "polymarket" && canReadPolymarket(env, user);
}

export function enabledMarkets(env: ServiceEnv, user: AuthUser) {
  const enabled = env.MARKET_DATA_PROVIDERS?.split(",").map(s => s.trim());
  return providers.filter(p => enabled?.includes(p) && (p !== "polymarket" || canReadPolymarket(env, user)));
}

export type QuoteResult = Quote & { checkedAt: number; unavailable: boolean };

export function marketQuotes(request: Request, services: Services, fetcher = fetch) {
  return quotes(request, services, enabledMarkets, fetcher);
}

// Permission to show quotes on a comparison page is independent of permission
// to send them to model code. Check the viewer's session on every refresh.
export function modelQuote(request: Request, services: Services, fetcher = fetch) {
  return quotes(request, services, (env, user) => canUseModelMarket(env, user) ? ["polymarket"] : [], fetcher);
}

function quotes(request: Request, services: Services, allowed: typeof enabledMarkets, fetcher: typeof fetch) {
  return handle(async () => {
    const { user } = await requireUser(request, services, { sessionOnly: true });
    const enabled = allowed(services.env, user);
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
