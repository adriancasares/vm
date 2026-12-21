import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { docsSite } from "./content";
import { buildDocs, repoUrl, rewriteLinks, slugger } from "./site";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

describe("docs site builder", () => {
  const site = buildDocs({
    "../../docs/README.md": "# Docs\n\n## Data\n\n- [Coverage](coverage.md) — what exists\n- [Datasets](/datasets.md)\n",
    "../../docs/coverage.md": [
      "# Coverage", "",
      "See [notes](notes.md), [the guide](README.md#data) and [rules](../pipeline/README.md#release-contract).", "",
      "## By year", "", "| Year | Done |", "| --- | ---: |", "| 2024 | Yes |", "",
      "## By year", "", "```md", "[kept](notes.md)", "```", "",
      "Inline `[kept](notes.md)` too.",
    ].join("\n"),
    "../../docs/notes.md": "# Internal notes\n",
  });

  it("publishes only the index and pages it links to", () => {
    expect([...site.pages.keys()].sort()).toEqual(["", "coverage"]);
  });

  it("rewrites links in the Markdown twin, leaving code alone", () => {
    const md = site.pages.get("coverage")!.markdown;
    expect(md).toContain(`[notes](${repoUrl}/blob/main/docs/notes.md)`);
    expect(md).toContain("[the guide](/docs.md#data)");
    expect(md).toContain(`[rules](${repoUrl}/blob/main/pipeline/README.md#release-contract)`);
    expect(md).toContain("```md\n[kept](notes.md)\n```");
    expect(md).toContain("`[kept](notes.md)`");
    expect(site.problems).toEqual(["docs/coverage.md links to unpublished docs/notes.md"]);
  });

  it("renders HTML with page links, anchors and scrolling tables", () => {
    const page = site.pages.get("coverage")!;
    expect(page.title).toBe("Coverage");
    expect(page.html).toContain('href="/docs#data"');
    expect(page.headings.map(h => h.id)).toEqual(["coverage", "by-year", "by-year-1"]);
    expect(page.html).toContain('<h2 id="by-year-1"><a class="anchor" href="#by-year-1"');
    expect(page.html).toContain('<div class="table-scroll" tabindex="0"><table>');
  });

  it("builds navigation from the index and tracks backlinks", () => {
    expect(site.nav).toEqual([{ title: "Data", items: [
      { title: "Coverage", href: "/docs/coverage" },
      { title: "Datasets", href: "/datasets" },
    ] }]);
    expect(site.pages.get("")!.backlinks).toEqual([{ slug: "coverage", title: "Coverage" }]);
  });

  it("reports anchors that no heading defines", () => {
    const broken = buildDocs({ "docs/README.md": "# Docs\n\n- [A](a.md)\n", "docs/a.md": "# A\n\n[x](README.md#nope)\n" });
    expect(broken.problems).toEqual(["docs/a.md links to missing anchor /docs.md#nope"]);
  });

  it("slugs headings like GitHub", () => {
    const slug = slugger();
    expect(slug("2016–2026 is the first priority")).toBe("20162026-is-the-first-priority");
    expect(slug("What counts as `complete`?")).toBe("what-counts-as-complete");
    expect(rewriteLinks("[a](<b c.md>)", href => href.toUpperCase())).toBe("[a](<B C.MD>)");
    expect(rewriteLinks('[a](<b c.md>)', () => "b%20c")).toBe("[a](b%20c)");
  });
});

describe("repository docs", () => {
  const site = docsSite();

  it("have no broken doc links or anchors", () => {
    expect(site.problems).toEqual([]);
    expect(site.pages.has("data-availability")).toBe(true);
  });

  it("link only to repository files that exist", () => {
    const prefix = repoUrl + "/blob/main/";
    for (const page of site.pages.values()) {
      for (const [, href] of page.markdown.matchAll(/\]\(([^)\s#]+)/g)) {
        if (href.startsWith(prefix)) expect(existsSync(root + decodeURI(href.slice(prefix.length))), `${page.file}: ${href}`).toBe(true);
      }
    }
  });
});
