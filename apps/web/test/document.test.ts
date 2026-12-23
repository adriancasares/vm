import { describe, expect, it } from "vitest";
import { parseNotebook } from "@models/notebook";
import { computation } from "../app/notebook/plan";
import { changeFile, editBlocks, newBlock, readDocument } from "../app/notebook/document-edit";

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

describe("notebook inputs", () => {
  it("shows legacy inputs as editable blocks without changing the computation", () => {
    const legacy = '+++\n[inputs]\nvotes = "models/president-2016-county@medsl-v20"\n+++\n' +
      '```sql id="query" inputs=["votes"] src="../shared.sql"\n```';
    const files = changeFile(changeFile(source, entry, legacy), "shared.sql", "SELECT * FROM votes");
    const doc = readDocument(files).doc!;
    expect(doc.blocks[0]).toEqual({ language: "input", id: "votes" });
    const edited = editBlocks(files, doc, doc.blocks);
    expect(edited.files[entry]).toContain('```input id="votes" ref="models/president-2016-county@medsl-v20"');
    expect(edited.files[entry]).not.toContain("[inputs]");
    expect(readDocument(edited).doc).toEqual(doc);
    expect(computation(edited)).toEqual(computation(files));
    expect(edited.files["shared.sql"]).toBe(files.files["shared.sql"]);
    expect(() => editBlocks(files, { ...doc, inputs: {} }, doc.blocks.slice(1))).toThrow('unknown input "votes"');
  });
});
