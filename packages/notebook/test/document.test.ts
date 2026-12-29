import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { datasetRef, discoverNotebooks, ensureBlockIds, executionOrder, parseNotebook, rawName, resolveFile, serializeNotebook } from "../src/index.ts";

const example = new URL("../../../examples/notebooks/county-clusters/clusters.notebook.md", import.meta.url);
const quote = (info: string, body = "") => ["```" + info, body, "```", ""].join("\n");

describe("notebook format", () => {
  it("parses publication pins with an optional case-sensitive block or named output", () => {
    const id = "Abcdef123456";
    const base = "datasets/" + id + "@";
    for (const table of [undefined, "States", "by-year.state_totals"]) {
      const ref = base + "3" + (table ? "/" + table : "");
      expect(datasetRef(ref)).toEqual({ id, version: "3", table });
      const doc = parseNotebook(quote(`input id="rows" ref="${ref}"`));
      expect(parseNotebook(serializeNotebook(doc)).inputs.rows).toBe(ref);
    }
    for (const suffix of ["0", "03", "latest", "9007199254740992", "3/", "3/a/b", "3/../x",
      "3/a.", "3/.b", "3/a.b.c", "3/a&table=b", "3/constructor", "3/a.__proto__", "3/1bad"]) {
      expect(datasetRef(base + suffix)).toBeUndefined();
    }
    expect(datasetRef("datasets/abc@1/x")).toBeUndefined();
  });

  it("reads all county files and round trips the document", () => {
    const doc = parseNotebook(readFileSync(example, "utf8"));
    expect(doc.inputs.votes20).toBe("datasets/USPres2020Co@1");
    expect(doc.blocks.map(b => b.language)).toEqual(["markdown", "input", "input", "input", "sql", "markdown", "python", "tsx"]);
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
    expect(doc.blocks[1]).toEqual({ language: "input", id: "elections" });
    expect(doc.blocks[2]).toMatchObject({ source: { type: "published", reference: "adrian/map@2" },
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

describe("notebook inputs and identities", () => {
  it("upgrades header inputs once and retains existing block identities and bindings", () => {
    const entry = "legacy.notebook.md";
    const original = '+++\n[inputs]\nrows="files/abc123xyzABC@1"\nother="datasets/abCDEF123456@latest"\n+++\n' +
      '# Intro\n\n' + quote('sql id="pick" uid="pick1" inputs=["rows"]', 'select * from rows') +
      quote('input id="votes" ref="datasets/USPres2024Co@1"');
    const source = { entry, files: { [entry]: original } };
    const doc = parseNotebook(original);
    expect(doc.blocks.map(b => b.language === "markdown" ? b.content : b.id))
      .toEqual(["# Intro", "rows", "other", "pick", "votes"]);
    const saved = ensureBlockIds(source);
    expect(source.files[entry]).toBe(original);
    expect(saved.files[entry]).not.toContain("[inputs]");
    expect(saved.files[entry].match(/```input /g)).toHaveLength(3);
    const migrated = parseNotebook(saved.files[entry]);
    expect(migrated.inputs).toEqual(doc.inputs);
    expect(executionOrder(migrated)).toEqual(executionOrder(doc));
    expect(migrated.blocks[1]).toMatchObject({ uid: expect.any(String) });
    expect(ensureBlockIds(saved)).toBe(saved);
    expect(ensureBlockIds(source, saved)).toEqual(saved);
  });

  it("rejects a table without a corresponding block", () => {
    const doc = { inputs: { rows: "files/abc123xyzABC@1" }, blocks: [] };
    expect(() => serializeNotebook(doc)).toThrow('Missing input block "rows"');
  });

  it("round trips inline input references separately from provenance and execution", () => {
    const doc = parseNotebook('+++\n[inputs]\nold="models/data@1"\n+++\n' +
      quote('sql id="totals" inputs=["votes","old"]', "select * from votes") +
      quote('input id="votes" ref="datasets/abCDEF123456@2"') +
      quote('input id="census" domain="api.census.gov"') +
      quote('input id="new_input"'));
    expect(doc.inputs).toEqual({ old: "models/data@1", votes: "datasets/abCDEF123456@2" });
    expect(executionOrder(doc).map(b => b.id)).toEqual(["totals"]);
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
    doc.inputs.votes = "datasets/abCDEF123456@latest";
    expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  });

  it("preserves source formatting, nested examples and block identity across changes", () => {
    const entry = "demo.notebook.md";
    const original = ("\uFEFF+++\n# comment\n+++\n\nIntro\n\n````md\n" + quote('sql id="ex"') + "````\n\n" +
      quote('input id="rows" ref="files/abc123xyzABC@1"') +
      quote('sql id="pick" inputs=["rows"]', 'select * from rows')).replaceAll("\n", "\r\n");
    const source = { entry, files: { [entry]: original } };
    const saved = ensureBlockIds(source);
    const text = saved.files[entry];
    expect(text.replace(/uid="[^"]+" /g, "")).toEqual(original);
    expect(text.match(/uid="/g)).toHaveLength(2);
    expect(ensureBlockIds(saved)).toBe(saved);
    expect(ensureBlockIds(source, saved)).toEqual(saved);
    const doc = parseNotebook(text.replace('id="pick"', 'id="selection"'));
    doc.blocks.reverse();
    const edited = parseNotebook(serializeNotebook(doc));
    expect(executionOrder(edited)[0].uid).toEqual(executionOrder(parseNotebook(text))[0].uid);
    const broken = { entry, files: { [entry]: "+++" } };
    expect(ensureBlockIds(broken)).toBe(broken);
  });

  it.each([
    quote('input id="host" domain="example.com"') + quote('sql id="q" inputs=["host"]'),
    quote('input id="host" domain="example.com" ref="files/abc123xyzABC@1"'),
    quote('input id="host" domain="https://example.com"'),
    quote('input id="host" domain="example.com"', 'print(1)'),
    quote('input id="rows"') + quote('sql id="rows"'),
    quote('input id="rows" uid="123"') + quote('sql id="other" uid="123"'),
    '+++\n[inputs]\nrows="models/a@latest"\n+++\n' + quote('input id="rows"'),
  ])("rejects invalid input or identity %s", source => {
    expect(() => parseNotebook(source)).toThrow();
  });
});

it("round trips clear boundaries without making them computation dependencies", () => {
  const source = quote('sql id="a"', "select 1") + quote('clear id="cut" uid="one"');
  const doc = parseNotebook(source);
  expect(doc.blocks[1]).toEqual({ language: "clear", id: "cut", uid: "one" });
  expect(executionOrder(doc).map(b => b.id)).toEqual(["a"]);
  expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  expect(() => parseNotebook(source + quote('sql id="b" inputs=["cut"]'))).toThrow(/unknown input/);
  expect(() => parseNotebook(quote('clear id="c"', "select 1"))).toThrow(/cannot contain/);
});

it("round trips a local notebook and limits raw files to its Python cells", () => {
  const input = quote('input id="source" ref="raw/votes-2024.csv"');
  const python = quote('python id="counts" inputs=["source"]', "output(1)");
  const local = '+++\ntitle = "Clean"\nrun = "local"\n+++\n';
  const doc = parseNotebook(local + input + python);
  expect(doc.run).toBe("local");
  expect(rawName(doc.inputs.source)).toBe("votes-2024.csv");
  expect(parseNotebook(serializeNotebook(doc))).toEqual(doc);
  expect(parseNotebook(python.replace(' inputs=["source"]', "")).run).toBeUndefined();
  expect(() => parseNotebook(local.replace('"local"', '"docker"'))).toThrow('Expected run = "local"');
  expect(() => parseNotebook(input + python)).toThrow("raw inputs need run");
  expect(() => parseNotebook(local + input + quote('sql id="q" inputs=["source"]', "SELECT 1"))).toThrow("only Python");
  expect(() => parseNotebook(local + input.replace("votes", "../votes"))).toThrow("invalid raw input");
});
