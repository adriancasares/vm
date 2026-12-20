import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchMarket } from "../app/editor/market";

const book = (bid: number | null, ask: number | null) => Response.json([{
  id: "42", provider: "polymarket", bid, ask, unavailable: false, checkedAt: 1234,
}]);
const send = vi.fn();
const transport = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("fetch", transport);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("refreshes once per visible minute, clears stale prices and recovers after an outage", async () => {
  transport.mockResolvedValueOnce(book(0, 0.5)).mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(book(null, 0.6)).mockResolvedValueOnce(book(0.6, 0.8));
  const stop = watchMarket("42", send);
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenLastCalledWith({ status: "live", checkedAt: 1234, bid: 0, ask: 0.5, midpoint: 0.25 });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ status: "stale", midpoint: null }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ status: "incomplete", ask: 0.6, midpoint: null }));
  Object.assign(document, { hidden: true });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(transport).toHaveBeenCalledTimes(3);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ status: "stale", ask: null }));
  Object.assign(document, { hidden: false });
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ status: "live", midpoint: 0.7 }));
  stop();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(transport).toHaveBeenCalledTimes(4);
});

it.each([[401, "sign-in"], [403, "disabled"]] as const)("drops prices and stops polling on %i", async (status, reason) => {
  transport.mockResolvedValueOnce(book(0, 0.2)).mockResolvedValueOnce(new Response(null, { status }));
  const stop = watchMarket("42", send);
  await vi.advanceTimersByTimeAsync(240_000);
  expect(transport).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith({ status: reason, checkedAt: null, bid: null, ask: null, midpoint: null });
  stop();
});

it("ignores a late check from a replaced preview", async () => {
  transport.mockResolvedValueOnce(book(0.2, 0.4));
  watchMarket("42", send)();
  await vi.advanceTimersByTimeAsync(90_000);
  expect(send).not.toHaveBeenCalled();
});
