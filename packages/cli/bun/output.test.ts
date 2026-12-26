import { expect, test } from "bun:test";
import type { CliReview } from "@models/protocol";
import type { Listing } from "./daemon.ts";
import { duration, errorText, eventText, listingLines, outputLines, plain, reviewLines, size } from "./output.ts";

const pretty = { pretty: true, color: true, width: 80 };
const evil = "Study\x1b]0;owned\x07\x1b[2J\nnext";
const listing: Listing = { host: "https://votermodels.com", notebooks: [{ title: evil, file: "a.notebook.md", url: "https://votermodels.com/notebook/local/a#pair=x",
  edit: true, run: true, publish: false, blocks: [{ id: "votes", kind: "sql", status: "local table", label: "Inline", inputs: ["raw"], url: "https://votermodels.com/notebook/local/a/votes#pair=x" }] }] };
const review = { id: "1", title: evil, kind: "notebook", mode: "presentation", visibility: "private", source: { entry: "a.notebook.md", files: { "a.notebook.md": "12345" } },
  tables: [{ name: "votes", bytes: 2048, sha256: "" }], excluded: ["local/raw.json"], warnings: ["Includes all rows"], totalBytes: 2048 } satisfies CliReview;

test("both looks carry the same facts and notebook text can't control the terminal", () => {
  for (const look of [plain, pretty]) {
    const dev = listingLines(listing, look).join("\n"), share = reviewLines(review, listing.host, look).join("\n");
    for (const text of [listing.notebooks[0].url, "a.notebook.md", "votes", "← raw", "edit and run"]) expect(dev).toContain(text);
    for (const text of ["votes.arrow", "local/raw.json", "Includes all rows", "private", "presentation"]) expect(share).toContain(text);
    for (const text of [dev, share, errorText(evil, look)]) {
      expect(text).toContain("Study");
      expect(text).not.toContain("\x1b]0;");
      expect(text).not.toContain("\x1b[2J");
    }
  }
  expect(listingLines(listing, plain).join("\n")).not.toContain("\x1b");
  expect(eventText({ event: "run", status: "failed", error: "votes: no" }, plain)).toBe("Run failed. votes: no");
  expect(outputLines({ votes: { status: "stale", rows: 3143 } }, plain)).toEqual(["votes  stale · 3143 rows"]);
  expect(outputLines({ votes: { status: "stale", rows: 3143 } }, { ...pretty, color: false })).toEqual(["  ○ votes  stale · 3,143 rows"]);
});

test("numbers read naturally", () => {
  expect([40, 1234, 59_949, 59_960, 125_000].map(duration)).toEqual(["0.0s", "1.2s", "59.9s", "1m 0s", "2m 5s"]);
  expect([12, 2048, 9128515].map(size)).toEqual(["12 B", "2.0 KiB", "8.7 MiB"]);
});
