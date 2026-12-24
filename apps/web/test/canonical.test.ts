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

  it("leaves the canonical host, writes and protocol paths alone", () => {
    expect(go(canonical + "/m/abc")).toBeUndefined();
    expect(go("https://old.workers.dev/m/abc", { method: "POST" })).toBeUndefined();
    for (const path of ["/api/health", "/mcp", "/oauth/token", "/.well-known/oauth-protected-resource/mcp"]) {
      expect(go("https://old.workers.dev" + path)).toBeUndefined();
    }
    expect(go("https://old.workers.dev/apiary")).toBe(canonical + "/apiary");
  });

  it("does nothing in local development", () => {
    expect(go("http://127.0.0.1:2700/", undefined, "http://localhost:2700")).toBeUndefined();
  });
});
