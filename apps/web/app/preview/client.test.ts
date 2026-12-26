import { afterEach, expect, test, vi } from "vitest";
import type { CliReview } from "@models/protocol";
import { bytes, inventory } from "./inventory";
import { binding, copies } from "./receipts";
import { findPreviews, publish, review } from "./client";

const path = "/preview/votes-0123456789ab";
const local = "http://127.0.0.1:47834";
const value: CliReview = {
  title: "Votes", id: "digest", kind: "notebook", mode: "full", visibility: "private",
  source: { entry: "test.notebook.md", files: { "test.notebook.md": "# Vote" } },
  samples: { votes: { rows: [{ n: 42 }], total: 1 } },
  tables: [{ name: "votes", bytes: 5, sha256: "hash" }], totalBytes: 11, excluded: ["private_source"], warnings: ["local only"],
};
const receipt = { notebookId: "Notebook1234", revision: "1", id: "Release12345", version: 2, url: "/m/votes-release" };

function setup(changed = false) {
  const storage = new Map([["models:preview:" + path, "grant"]]);
  vi.stubGlobal("location", { hash: "" });
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage),
    setItem(key: string, text: string) { storage.set(key, text); Object.defineProperty(this, key, { enumerable: true, value: text }); } });
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    expect(init.redirect).toBe("error");
    if (url.startsWith(local)) {
      expect(init.credentials).toBe("omit");
      if (url.startsWith(local + "/pair?")) return Response.json({ nonce: "a".repeat(36) });
      expect(new Headers(init.headers).get("Authorization")).toMatch(/^Bearer [0-9a-f]{64}$/);
      if (url === local + "/plan") return Response.json(changed ? { ...value, id: "different" } : value);
      if (url === local + "/remember") {
        expect(JSON.parse(String(init.body))).toEqual({ path, id: receipt.id });
        return new Response(null, { status: 204 });
      }
      expect(url).toBe(local + "/part");
      expect(JSON.parse(String(init.body))).toMatchObject({ id: value.id, name: "votes", offset: 2, length: 3 });
      return new Response("123");
    }
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
    if (url === "/api/v1/cli/plan") {
      const { mode, visibility, title, kind, source, tables } = value;
      expect(JSON.parse(String(init.body))).toEqual({ account: "owner", review: { mode, visibility, title, kind, source, tables } });
      return Response.json({ plan: "plan", parts: [{ name: "votes", offset: 2, length: 3 }] });
    }
    if (url === "/api/v1/cli/part?plan=plan&name=votes&offset=2") {
      expect(init.method).toBe("PUT");
      expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe("123");
      return new Response(null, { status: 204 });
    }
    expect(url).toBe("/api/v1/cli/finalize");
    return Response.json(receipt);
  });
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); });

test("review stays local and a confirmed upload reads only the requested range", async () => {
  const calls = setup();
  const approved = await review(path, { mode: "full", visibility: "private" });
  expect(calls.every(url => url.startsWith(local))).toBe(true);
  expect(await publish("owner", path, approved, undefined, () => {})).toEqual({ receipt, saved: true });
  expect(copies("owner", { project: path })).toMatchObject([{ mode: "full", releaseId: receipt.id }]);
  expect(copies("other", { project: path })).toEqual([]);
});

test("a changed local plan stops finalization", async () => {
  const calls = setup(true);
  await expect(publish("owner", path, value, undefined, () => {})).rejects.toThrow("Files changed");
  expect(calls).not.toContain("/api/v1/cli/finalize");
  expect(calls).not.toContain("/api/v1/cli/plan");
});

test("finding previews accepts only preview routes and explains a missing CLI", async () => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe(local + "/projects");
    expect(init.credentials).toBe("omit");
    return Response.json([path, "https://example.org", "//example.org" + path, path + "/block", 1]);
  });
  expect(await findPreviews()).toEqual([path]);
  vi.stubGlobal("fetch", async () => { throw TypeError("Failed to fetch"); });
  await expect(findPreviews()).rejects.toThrow("Start or restart votermodels dev");
});

test("copy links stay scoped to the publishing account and project and ignore invalid destinations", () => {
  const notebookId = "Notebook1234", releaseId = "Release12345";
  const saved = JSON.stringify({ notebookId, id: releaseId, url: "https://example.invalid" });
  const values: Record<string, string> = {
    [binding("owner", path + "/votes.total", "presentation")]: saved,
    [binding("owner", path + "/../secret", "presentation")]: saved,
    [binding("owner", path, "full")]: "invalid receipt",
    [binding("other", path, "full")]: JSON.stringify({ notebookId: "Different123", id: "Different456" }),
    [binding("owner", path, "reproducible")]: JSON.stringify({ notebookId: "../bad", id: releaseId }),
  };
  vi.stubGlobal("localStorage", { ...values, getItem: (key: string) => values[key] });
  const expected = [{ project: path, target: "votes.total", mode: "presentation", notebookId, releaseId }];
  expect(copies("owner", { project: path })).toEqual(expected);
  expect(copies("owner", { releaseId })).toEqual(expected);
  expect(copies("other", { releaseId })).toEqual([]);
  expect(copies("owner", { project: path + "1" })).toEqual([]);
});

test("file sizes round KB to whole numbers and keep one decimal for MB", () => {
  expect([1, 999, 1000, 1499, 1500, 1_520_000, 2_000_000].map(bytes)).toEqual(["1 byte", "999 bytes", "1 KB", "1 KB", "2 KB", "1.5 MB", "2 MB"]);
});

test("review compares source and tables separately and counts UTF-8 bytes", async () => {
  const first = await inventory(value);
  expect(first.total).toBe(11);
  expect(first.entries.map(e => e.change)).toEqual(["New", "New"]);
  const updated = await inventory({
    ...value, source: { ...value.source, files: { ...value.source.files, "new.sql": "é" } },
    tables: [{ ...value.tables[0], sha256: "different" }],
  }, {
    mode: "full", files: { "test.notebook.md": first.entries[0].sha256, "old.sql": "old" },
    tables: { votes: "hash", removed: "old" },
  });
  expect(updated.total).toBe(13);
  expect(updated.entries.map(e => e.change)).toEqual(["Unchanged", "New", "Changed"]);
  expect(updated.removed).toEqual(["old.sql", "removed"]);
});
