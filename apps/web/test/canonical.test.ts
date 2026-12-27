import { describe, expect, it } from "vitest";
import { canonicalRedirect } from "../workers/canonical";

const canonical = "https://votermodels.com";
const go = (url: string, init?: RequestInit, to = canonical) =>
  canonicalRedirect(new Request(url, init), to)?.headers.get("Location");

describe("canonical host", () => {
  it("keeps the path and query of old and www links", () => {
    expect(go("https://old.workers.dev/m/abc?x=1&y=2")).toBe(canonical + "/m/abc?x=1&y=2");
    expect(go("https://www.votermodels.com/")).toBe(canonical + "/");
    expect(go("https://www.votermodels.com//evil.example")).toBe(canonical + "//evil.example");
  });

  it("leaves the canonical host, writes and API paths alone", () => {
    expect(go(canonical + "/m/abc")).toBeUndefined();
    expect(go("https://old.workers.dev/m/abc", { method: "POST" })).toBeUndefined();
    expect(go("https://old.workers.dev/api/health")).toBeUndefined();
    expect(go("https://old.workers.dev/apiary")).toBe(canonical + "/apiary");
  });

  it("does nothing in local development", () => {
    expect(go("http://127.0.0.1:2700/", undefined, "http://localhost:2700")).toBeUndefined();
  });
});
