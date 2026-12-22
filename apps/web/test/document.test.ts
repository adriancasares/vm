import { describe, expect, it } from "vitest";
import { parseNotebook } from "@models/notebook";
import { attachInput, datasetReference, changeFile, editBlocks, newBlock, readDocument } from "../app/notebook/document-edit";

const entry = "a/title.notebook.md";
const source = { entry, files: { [entry]: '# Test\n\n```sql id="query" src="../shared.sql"\n```' } };

describe("document editing", () => {
  it("keeps an invalid draft available for repair in Files", () => {
    expect(readDocument(source).error).toContain("shared.sql");
    expect(readDocument(changeFile(source, entry, "+++")).error).toContain("Unclosed");
    const fixed = changeFile(source, "shared.sql", "SELECT 1");
    expect(readDocument(fixed).doc?.blocks).toHaveLength(2);
    expect(Object.keys(source.files)).toEqual([entry]);
  });

  it("independently updates order, identifiers and SQL source", () => {
    const doc = parseNotebook(source.files[entry]);
    const next = newBlock(doc, "sql");
    const edit = editBlocks(source, doc, [next, ...doc.blocks]);
    const result = readDocument(changeFile(edit, "shared.sql", "SELECT 2")).doc;
    expect(result?.blocks[0]).toMatchObject({ id: "query2", language: "sql" });
    expect(result?.blocks[2]).toEqual(doc.blocks[1]);
  });

  it("prevents a text edit from swallowing an executable block", () => {
    const doc = parseNotebook(source.files[entry]);
    expect(() => editBlocks(source, doc, [{ language: "markdown", content: "````" }, doc.blocks[1]]))
      .toThrow(/Markdown fences/);
  });
});

describe("notebook datasets", () => {
  it("adds pins, latest references and public uploads without modifying code", () => {
    const files = changeFile(source, "shared.sql", "SELECT 1");
    const doc = parseNotebook(files.files[entry]);
    doc.inputs = attachInput(doc, "votes24", datasetReference("2024", "medsl-v20"));
    doc.inputs = attachInput(doc, "votes16", datasetReference("2016", "latest"));
    doc.inputs = attachInput(doc, "housing", datasetReference("abc123xyzABC", ""));
    const result = editBlocks(files, doc, doc.blocks);
    expect(readDocument(result).doc).toEqual({ ...doc, inputs: {
      votes24: "models/president-2024-county@medsl-v20", votes16: "models/president-2016-county@latest",
      housing: "files/abc123xyzABC@1",
    } });
    expect(datasetReference("files/abc123xyzABC@1", "")).toBe(doc.inputs.housing);
    expect(result.files["shared.sql"]).toBe(files.files["shared.sql"]);
  });

  it("rejects shadowed names and unrecognized file IDs", () => {
    const doc = parseNotebook(source.files[entry]);
    for (const alias of ["query", "x y", "__proto__"]) {
      expect(() => attachInput(doc, alias, "models/data@latest")).toThrow();
    }
    expect(() => datasetReference("abc123", "")).toThrow();
  });
});
