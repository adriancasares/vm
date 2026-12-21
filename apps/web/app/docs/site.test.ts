import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { docsSite } from "./content";
import { buildDocs, repoUrl, rewriteLinks, slugger } from "./site";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

describe("docs site builder", () => {
  const site = buildDocs({
    "README.md": "# Docs\n\n## Data\n\n- [Coverage](coverage.md) — what exists\n- [Datasets](/datasets.md)\n",
    "coverage.md": [
      "# Coverage", "",
      "See [setup](guides/setup.md), [the guide](README.md#data), [gone](gone.md) and [rules](../pipeline/README.md#release-contract).", "",
      "## By year", "", "| Year | Done |", "| --- | ---: |", "| 2024 | Yes |", "",
      "## By year", "", "```md", "[kept](gone.md)", "```", "",
      "Inline `[kept](gone.md)` too.",
    ].join("\n"),
    "guides/README.md": "# Guides\n",
    "guides/setup.md": "# Setup\n\nBack to [coverage](../coverage.md).\n",
    "notes/zeta.md": "# Zeta\n",
  });

  it("publishes every file, with folder READMEs as folder pages", () => {
    expect([...site.pages.keys()].sort()).toEqual(["", "coverage", "guides", "guides/setup", "notes/zeta"]);
  });

  it("rewrites links in the Markdown twin, leaving code alone", () => {
    const md = site.pages.get("coverage")!.markdown;
    expect(md).toContain("[setup](/docs/guides/setup.md)");
    expect(md).toContain("[the guide](/docs.md#data)");
    expect(md).toContain(`[rules](${repoUrl}/blob/main/pipeline/README.md#release-contract)`);
    expect(md).toContain("```md\n[kept](gone.md)\n```");
    expect(md).toContain("`[kept](gone.md)`");
    expect(site.pages.get("guides/setup")!.markdown).toContain("[coverage](/docs/coverage.md)");
    expect(site.problems).toEqual(["docs/coverage.md links to missing docs/gone.md"]);
  });

  it("renders HTML with page links, anchors and scrolling tables", () => {
    const page = site.pages.get("coverage")!;
    expect(page.title).toBe("Coverage");
    expect(page.html).toContain('href="/docs#data"');
    expect(page.html).toContain('href="/docs/guides/setup"');
    expect(page.headings.map(h => h.id)).toEqual(["coverage", "by-year", "by-year-1"]);
    expect(page.html).toContain('<h2 id="by-year-1"><a class="anchor" href="#by-year-1"');
    expect(page.html).toContain('<div class="table-scroll" tabindex="0"><table>');
  });

  it("builds a file tree sorted by title and tracks backlinks", () => {
    expect(site.tree).toEqual([
      { title: "Coverage", href: "/docs/coverage", children: [] },
      { title: "Guides", href: "/docs/guides", children: [{ title: "Setup", href: "/docs/guides/setup", children: [] }] },
      { title: "Notes", href: undefined, children: [{ title: "Zeta", href: "/docs/notes/zeta", children: [] }] },
    ]);
    expect(site.pages.get("coverage")!.backlinks).toEqual([{ slug: "guides/setup", title: "Setup" }]);
    expect(site.pages.get("")!.backlinks).toEqual([{ slug: "coverage", title: "Coverage" }]);
  });

  it("reports anchors that no heading defines", () => {
    const broken = buildDocs({ "README.md": "# Docs\n", "a.md": "# A\n\n[x](README.md#nope)\n" });
    expect(broken.problems).toEqual(["docs/a.md links to missing anchor /docs.md#nope"]);
  });

  it("slugs headings like GitHub", () => {
    const slug = slugger();
    expect(slug("2016–2026 is the first priority")).toBe("20162026-is-the-first-priority");
    expect(slug("What counts as `complete`?")).toBe("what-counts-as-complete");
    expect(rewriteLinks("[a](<b c.md>)", href => href.toUpperCase())).toBe("[a](<B C.MD>)");
    expect(rewriteLinks("[a](<b c.md>)", () => "b%20c")).toBe("[a](b%20c)");
  });
});

describe("repository docs", () => {
  const site = docsSite();

  it("have no broken doc links or anchors", () => {
    expect(site.problems).toEqual([]);
    expect(site.pages.has("data-availability")).toBe(true);
    expect(site.tree.map(node => node.title)).toContain("US general election data availability");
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
