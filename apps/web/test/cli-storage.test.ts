import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MiB, notebookLimit } from "../app/lib/datasets";
import { planParts, putPart, validateTables, verifyTable, type TableFile } from "../app/server/api/cli-storage";
import type { BlobBucket } from "../app/server/services";

class Bucket implements BlobBucket {
  objects = new Map<string, ArrayBuffer>();
  async get(key: string) {
    const data = this.objects.get(key);
    return data ? { arrayBuffer: async () => data } : null;
  }
  async head(key: string) { return this.objects.has(key) ? { key } : null; }
  async delete(key: string) { this.objects.delete(key); }
  async put(key: string, value: string | ArrayBuffer) {
    if (typeof value === "string") throw Error("Expected bytes");
    this.objects.set(key, value);
  }
}

// Like the execution API tests, use opaque bytes with IPC file framing.
function framed(size = 64) {
  const bytes = Buffer.alloc(size);
  bytes.write("ARROW1");
  bytes.write("ARROW1", size - 6);
  return bytes;
}

const descriptor = (bytes: Uint8Array): TableFile => ({
  name: "election.by_county", bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"),
});
const request = (body: Uint8Array<ArrayBuffer>) => new Request("https://host/part", { method: "PUT", body });

describe("CLI release tables", () => {
  it("resumes out of order, promotes exactly once and reuses verified bytes across names", async () => {
    const bucket = new Bucket();
    const bytes = framed(4 * MiB + 13);
    const file = descriptor(bytes);
    const alias = { ...file, name: "result" };
    const plan = await planParts(bucket, "one", [file, alias]);
    expect(plan).toEqual([
      { name: file.name, offset: 0, length: 4 * MiB },
      { name: file.name, offset: 4 * MiB, length: 13 },
    ]);
    await putPart(bucket, "one", file, plan[1].offset, request(bytes.subarray(plan[1].offset)));
    await expect(verifyTable(bucket, "one", file)).rejects.toThrow(/Missing/);
    expect(await planParts(bucket, "one", [file])).toEqual([plan[0]]);
    await putPart(bucket, "one", file, 0, request(bytes.subarray(0, plan[0].length)));
    expect(await planParts(bucket, "one", [file])).toEqual([]);
    const key = await verifyTable(bucket, "one", file);
    expect(key).toContain(file.sha256);
    expect([...bucket.objects.keys()]).toEqual([key]);
    expect(await planParts(bucket, "one", [alias])).toEqual([]);
    await putPart(bucket, "one", alias, 0, request(Buffer.alloc(plan[0].length, 42)));
    expect(await verifyTable(bucket, "one", alias)).toBe(key);
    expect([...bucket.objects.keys()]).toEqual([key]);
    expect(Buffer.from(bucket.objects.get(key)!).equals(bytes)).toBe(true);
  });

  it("isolates both staging and verified content by owner", async () => {
    const bucket = new Bucket();
    const bytes = framed();
    const file = descriptor(bytes);
    await putPart(bucket, "one", file, 0, request(bytes));
    expect(await planParts(bucket, "two", [file])).toHaveLength(1);
    await expect(verifyTable(bucket, "two", file)).rejects.toThrow(/Missing/);
    const first = await verifyTable(bucket, "one", file);
    expect(await planParts(bucket, "two", [file])).toHaveLength(1);
    await expect(verifyTable(bucket, "two", file)).rejects.toThrow(/Missing/);
    await putPart(bucket, "two", file, 0, request(bytes));
    const second = await verifyTable(bucket, "two", file);
    expect(second).not.toBe(first);
    expect(bucket.objects.size).toBe(2);
  });

  it("clears all parts after a digest mismatch so a new plan can recover", async () => {
    const bucket = new Bucket();
    const bytes = framed(4 * MiB + 100);
    const file = descriptor(bytes);
    const plan = await planParts(bucket, "owner", [file]);
    bytes[8] = 42;
    for (const { offset, length } of plan) {
      await putPart(bucket, "owner", file, offset, request(bytes.subarray(offset, offset + length)));
    }
    await expect(verifyTable(bucket, "owner", file)).rejects.toThrow(/SHA-256/);
    expect(bucket.objects.size).toBe(0);
    expect(await planParts(bucket, "owner", [file])).toEqual(plan);
  });

  it("checks Arrow framing even when the digest matches", async () => {
    const bucket = new Bucket();
    const badFooter = framed();
    badFooter.writeUInt32LE(999, badFooter.length - 10);
    for (const bytes of [badFooter, Buffer.alloc(64)]) {
      const file = descriptor(bytes);
      await putPart(bucket, "owner", file, 0, request(bytes));
      await expect(verifyTable(bucket, "owner", file)).rejects.toThrow(/Arrow IPC/);
      expect(bucket.objects.size).toBe(0);
    }
  });

  it("rejects invalid offsets and checks actual body length without Content-Length", async () => {
    const bucket = new Bucket();
    const bytes = framed();
    const file = descriptor(bytes);
    for (const offset of [-1, 1, bytes.length, 4 * MiB]) {
      await expect(putPart(bucket, "owner", file, offset, request(bytes))).rejects.toThrow(/offset/);
    }
    for (const size of [0, bytes.length - 1, bytes.length + 1]) {
      await expect(putPart(bucket, "owner", file, 0, request(Buffer.alloc(size)))).rejects.toThrow(/length/);
    }
    expect(bucket.objects.size).toBe(0);
  });

  it("validates the complete manifest before planning, including the aggregate limit", async () => {
    const bucket = new Bucket();
    const file = descriptor(framed());
    expect(await planParts(bucket, "owner", [])).toEqual([]);
    validateTables([{ ...file, bytes: notebookLimit }]);
    for (const change of [{ name: "../raw" }, { name: "__proto__" }, { sha256: "0" }, { bytes: 0 },
      { bytes: 20.5 }, { bytes: notebookLimit + 1 }]) {
      const invalid = { ...file, ...change };
      await expect(planParts(bucket, "owner", [invalid])).rejects.toMatchObject({ name: "ApiError" });
      await expect(putPart(bucket, "owner", invalid, 0, request(framed()))).rejects.toMatchObject({ name: "ApiError" });
      await expect(verifyTable(bucket, "owner", invalid)).rejects.toMatchObject({ name: "ApiError" });
    }
    expect(() => validateTables([file, file])).toThrow(/distinct/);
    expect(() => validateTables([file, { ...file, name: "alias", bytes: file.bytes + 1 }])).toThrow(/SHA-256/);
    const big = { ...file, bytes: 13 * MiB };
    expect(() => validateTables([big, { ...big, name: "alias" }])).toThrow(/25 MiB/);
  });
});
