import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { discoverNotebooks, executionOrder, parseNotebook, resolveFile, serializeNotebook } from "../src/index.ts";

const example = new URL("../../../examples/notebooks/county-clusters/clusters.notebook.md", import.meta.url);
const quote = (info: string, body = "") => ["```" + info, body, "```", ""].join("\n");

describe("notebook format", () => {
  it("reads all county files and round trips the document", () => {
    const doc = parseNotebook(readFileSync(example, "utf8"));
    expect(doc.inputs.votes20).toBe("models/president-2020-county@medsl-v20");
    expect(doc.blocks.map(b => b.language)).toEqual(["markdown", "sql", "markdown", "python", "tsx"]);
    const order = executionOrder(doc);
    expect(order.map(b => b.id)).toEqual(["features", "clusters", "map"]);
    for (const block of order) {
      if (block.source.type !== "file") throw Error("Expected file");
      expect(readFileSync(new URL(block.source.path, example), "utf8")).toBeTruthy();
    }
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  });

  it("keeps adjacent prose sections separate after moving a computation", () => {
    const doc = parseNotebook("Intro\n\n" + quote('sql id="x"', 'select 1') + "Notes");
    doc.blocks.push(...doc.blocks.splice(1,1));
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  });

  it("supports named bindings and forward references across mixed inline, file and published blocks", () => {
    const source = `+++
title = "Test"
[inputs.elections]
dataset = "models/results"
version = "latest"
[blocks.summary.inputs]
data = "clusters.assignments"
+++
# Header
` + quote('artifact id="summary" use="adrian/map@2"') +
      quote('python id="clusters" inputs=["features"] outputs=["profiles", "assignments"] src="./fit model.py"') +
      quote('sql id="features" inputs=["elections"] execution="auto"', 'SELECT * FROM elections\n');
    const doc = parseNotebook(source.replaceAll("\n", "\r\n"));
    expect(doc.inputs.elections).toBe("models/results@latest");
    expect(doc.blocks[1]).toMatchObject({ source: { type: "published", reference: "adrian/map@2" },
      inputs: { data: "clusters.assignments" } });
    const ordered = executionOrder(doc);
    expect(ordered.map(b => b.id)).toEqual(["features", "clusters", "summary"]);
    expect(ordered[0].source).toEqual({ type: "inline", code: "SELECT * FROM elections\n" });
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  });

  it("keeps nested and plain code examples as prose, even after editing", () => {
    const prose = "````md\n" + quote('sql id="example"') + "````\n" + quote("python", "print(1)");
    const doc = parseNotebook(prose + quote('tsx id="view"', "Hello"));
    expect(doc.blocks[0]).toEqual({ language: "markdown", content: prose.trim() });
    const view = executionOrder(doc)[0];
    view.source = { type: "inline", code: "a\n  ```\nb" };
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  });

  it.each([
    ["+++\n", "Unclosed TOML"],
    ["```sql id='x'\nSELECT 1", "Unclosed sql"],
    [quote('sql id="test" src="file"', "SELECT 1"), "choose one"],
    [quote('tsx id="map"') + quote('sql id="map"'), "Duplicate"],
    [quote('sql id="a" inputs=["b"]') + quote('sql id="b" inputs=["a"]'), "a → b → a"],
    [quote('sql id="a" inputs=["a"]'), "a → a"],
    [quote('sql id="a" inputs=["b"]'), "unknown input"],
    [quote('sql id="a" inputs=["b.foo"]') + quote('sql id="b" outputs=["bar"]'), "unknown input"],
    [quote('sql id="a" inputs=["b"]') + quote('sql id="b" outputs=["bar"]'), "unknown input"],
    [quote('sql id="__proto__"'), "Invalid notebook identifier"],
    ["+++\n[blocks.x]\nexecution='manual'\n+++\n" + quote('sql id="x" execution="auto"'), "duplicate property"],
  ])("reports invalid source %s", (source, error) => {
    expect(() => parseNotebook(source)).toThrow(error);
  });
});

describe("monorepo", () => {
  it("discovers nested notebooks and resolves shared files", () => {
    const files = ["n/x.notebook.md", "a.notebook.md", "README.md", "n/b.py", "n/y.notebook.md"];
    expect(discoverNotebooks(files)).toEqual(["a.notebook.md", "n/x.notebook.md", "n/y.notebook.md"]);
    expect(resolveFile(files[0], "./b.py")).toBe("n/b.py");
    expect(resolveFile(files[0], "../shared.py")).toBe("shared.py");
  });
  it.each(["../../secret", "/etc/hosts", "C:/foo", "\\root", "https://example.test"])("rejects %s", path => {
    expect(() => resolveFile("n/x.notebook.md", path)).toThrow();
  });
});
