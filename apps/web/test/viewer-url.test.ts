import { wantsMarkdown } from "../app/server/markdown-viewer";
import { expect, it } from "vitest";
import { notebookItem, notebookItemPath, viewerId, viewerPath } from "../app/lib/urls";

const id = "a8Kx3mPq9zRt";

it("keeps the case-sensitive ID independent of the title and renderer", () => {
  const artifact = { id, title: " 2028: State / County — Swing?! " };
  expect(viewerPath(artifact, true)).toBe(`/m/2028-state-county-swing-${id}?lite`);
  expect(viewerPath(id, true)).toBe(`/m/${id}?lite`);
  expect(viewerId(id)).toBe(id);
  expect(viewerId(id + ".md")).toBe(id);
  expect(viewerId("old-title-" + id + ".md")).toBe(id);
  expect(viewerId("old-title-" + id + ".tar.gz")).toBe(id);
  expect(viewerId("old-title-" + id + ".git")).toBe(id);
  expect(viewerId(`an-earlier-title-${id}`)).toBe(id);
});

it("normalizes Unicode and falls back to the bare ID for symbol-only titles", () => {
  const path = viewerPath({ id, title: "Sa\u0303o Paulo & 東京" });
  expect(path).toBe(`/m/${encodeURIComponent("são-paulo-東京")}-${id}`);
  expect(viewerPath({ id, title: "🗺️ #1" })).toBe(`/m/1-${id}`);
  expect(viewerPath({ id, title: "🗺️" })).toBe(`/m/${id}`);
});

it("opts into Markdown only when the client explicitly prefers it", () => {
  for (const value of [null, "*/*", "text/*", "text/markdown;q=0", "text/markdown;q=.2, text/html",
    "text/markdown;q=bad", "text/html, text/markdown", "text/*;q=1, text/markdown;q=0.8"]) {
    expect(wantsMarkdown(value), value ?? "no header").toBe(false);
  }
  for (const value of ["text/markdown", "Text/Markdown; charset=UTF-8, */*",
    "text/html; q=0.1, text/markdown; q=0.8", "text/html;q=0, text/markdown, */*"]) {
    expect(wantsMarkdown(value), value).toBe(true);
  }
});

it("resolves exact block names before the last hyphen and reserves the notebook title", () => {
  const release = { id, title: "US map" };
  const map = { kind: "artifact", name: "us-map" } as const;
  const table = { kind: "dataset", name: "US_counts.by-state" } as const;
  const items = [map, table];
  expect(notebookItemPath(release, table)).toBe(`/m/US_counts.by-state-${id}`);
  expect(notebookItem(release, items, "US_counts.by-state-" + id, null)).toEqual(table);
  expect(notebookItemPath(release, map)).toBe(`/m/us-map-${id}?view=artifact`);
  expect(notebookItem(release, items, "us-map-" + id, "artifact")).toEqual(map);
  for (const prefix of ["us-map-", "us_counts.by-state-", "old-title-", ""]) {
    expect(notebookItem(release, items, prefix + id, null)).toBeUndefined();
  }
  expect(notebookItem(release, items, "US_counts.by-state-" + id, "notebook")).toBeUndefined();
});
