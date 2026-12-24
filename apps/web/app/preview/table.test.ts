import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ReadTable } from "./ReadTable";

test("read-only samples disclose the full count and keep fields as text", () => {
  const html = renderToStaticMarkup(createElement(ReadTable, {
    primary: false, name: "votes",
    sample: { total: 2310, rows: [{ title: "<img src=x>", votes: 0, rank: null }] },
  }));
  expect(html).toContain("Sample of 2,310 rows");
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).toContain(">0</td>");
  expect(html).toContain(">—</td>");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("Search rows");
});

test("a dataset offers search and displays one page of its available rows", () => {
  const html = renderToStaticMarkup(createElement(ReadTable, {
    primary: true, name: "votes",
    sample: { total: 32, rows: Array.from({ length: 32 }, (_, id) => ({ id })) },
  }));
  expect(html).toContain("Search rows");
  expect(html).toContain("1–25 of 32 rows");
  expect(html).toContain("Next");
  expect(html).not.toContain(">25</td>");
});
