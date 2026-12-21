import { expect, it } from "vitest";
import { viewerId, viewerPath } from "../app/lib/urls";

const id = "a8Kx3mPq9zRt";

it("keeps the case-sensitive ID independent of the title and renderer", () => {
  const artifact = { id, title: " 2028: State / County — Swing?! " };
  expect(viewerPath(artifact, true)).toBe(`/m/2028-state-county-swing-${id}?lite`);
  expect(viewerPath(id, true)).toBe(`/m/${id}?lite`);
  expect(viewerId(id)).toBe(id);
  expect(viewerId(`an-earlier-title-${id}`)).toBe(id);
});

it("normalizes Unicode and falls back to the bare ID for symbol-only titles", () => {
  const path = viewerPath({ id, title: "Sa\u0303o Paulo & 東京" });
  expect(path).toBe(`/m/${encodeURIComponent("são-paulo-東京")}-${id}`);
  expect(viewerPath({ id, title: "🗺️ #1" })).toBe(`/m/1-${id}`);
  expect(viewerPath({ id, title: "🗺️" })).toBe(`/m/${id}`);
});
