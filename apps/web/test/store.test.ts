import { editSessions } from "../app/server/store/edits";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrateToLatest } from "../app/server/store/migrations";
import type { Database } from "../app/server/store/schema";
import { createStore, DraftConflict, hashFiles, NotFoundError, type Store } from "../app/server/store/store";
import { dialects } from "./dialects";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.each(Object.keys(dialects) as (keyof typeof dialects)[])("Store on %s", (name) => {
  let db: Kysely<Database>;
  let store: Store;

  beforeAll(async () => {
    db = dialects[name]();
    await migrateToLatest(db);
    store = createStore(db);
  });
  afterAll(() => db.destroy());

  const base = { title: "Swing map", runtime: "v0", entry: "main.ts" };

  it("migrations are idempotent", async () => {
    const again = await migrateToLatest(db);
    expect(again.results).toEqual([]);
  });

  it("isolates temporary revisions and rejects stale or expired editing sessions", async () => {
    const edits = editSessions(db);
    const { id, editToken } = await edits.open("public", null, { hash: "base", source: "initial" });
    expect(await edits.byToken(id)).toBeUndefined();
    expect(await edits.byToken(editToken)).toMatchObject({ id, fork_hash: "base" });
    expect(await edits.consume(id)).toBe(true);
    const saved = await edits.save(id, "base", "model.tsx", "next");
    await expect(edits.save(id, "base", "model.tsx", "stale")).rejects.toThrow(DraftConflict);
    expect((await edits.preview(id))?.fork_hash).toBe(saved);
    expect(await edits.source(id, saved)).toBe("next");
    expect(await edits.close(id, "base")).toBe(false);
    await db.updateTable("edit_session").set({ expires: 0 }).where("id", "=", id).execute();
    expect(await edits.byToken(editToken)).toBeUndefined();
    expect(await edits.preview(id)).toBeUndefined();
    expect(await edits.consume(id)).toBe(false);
    const direct = await edits.open("private", null);
    expect(await edits.preview(direct.id)).toBeUndefined();
    expect(await edits.history(id)).toEqual([]);
    expect(await store.getArtifact(id)).toBeNull();
  });

  it("bounds hourly fork creation per address and globally", async () => {
    const edits = editSessions(db);
    for (let i = 0; i < 10; i++) expect(await edits.reserveFork("192.0.2.1")).toBe(true);
    expect(await edits.reserveFork("192.0.2.1")).toBe(false);
    await db.updateTable("edit_budget").set({ uses: 100 }).execute();
    expect(await edits.reserveFork(null)).toBe(false);
  });

  it("creates and gets an artifact", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "u1" });
    expect(a.id).toMatch(/^[0-9A-Za-z]{12}$/);
    expect(a).toMatchObject({
      ownerId: "u1",
      title: "Swing map",
      visibility: "private",
      runtime: "v0",
      entry: "main.ts",
      files: [],
      draftHash: null,
      publishedHash: null,
      forkedFrom: null,
    });
    expect(await store.getArtifact(a.id)).toEqual(a);
    expect(await store.getArtifact("nope")).toBeNull();
  });

  it("reserves one model and advances only the draft that was read", async () => {
    const input = { ...base, ownerId: "agent-owner", reservedId: "one-slot" };
    const { id } = await store.createArtifact(input);
    await expect(store.createArtifact(input)).rejects.toThrow(DraftConflict);
    const save = (source: string, base: string | null) =>
      store.saveRevision(id, input.ownerId, { "main.ts": source }, null, base);
    const first = await save("first", null);
    await expect(save("stale", null)).rejects.toThrow(DraftConflict);
    const results = await Promise.allSettled([save("left", first.hash), save("right", first.hash)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const winner = results.find(r => r.status === "fulfilled")!;
    expect((await store.getArtifact(id))?.draftHash).toBe(winner.value.hash);
    await expect(save("stale", first.hash)).rejects.toThrow(DraftConflict);
  });

  it("returns timestamps as numbers", async () => {
    const before = Date.now();
    const a = await store.createArtifact({ ...base, ownerId: "u-ts" });
    const got = (await store.getArtifact(a.id))!;
    expect(typeof got.createdAt).toBe("number");
    expect(typeof got.updatedAt).toBe("number");
    expect(got.createdAt).toBeGreaterThanOrEqual(before);
    const rev = await store.saveRevision(a.id, "u-ts", { "main.ts": "x" });
    expect(typeof rev.createdAt).toBe("number");
    expect(typeof (await store.listRevisions(a.id))[0]!.createdAt).toBe("number");
  });

  it("lists by owner, most recently updated first", async () => {
    const first = await store.createArtifact({ ...base, ownerId: "u2", title: "first" });
    await sleep(3);
    const second = await store.createArtifact({ ...base, ownerId: "u2", title: "second" });
    await store.createArtifact({ ...base, ownerId: "someone-else" });
    expect((await store.listArtifactsByOwner("u2")).map((a) => a.id)).toEqual([second.id, first.id]);

    await sleep(3);
    await store.saveRevision(first.id, "u2", { "main.ts": "bump" });
    const list = await store.listArtifactsByOwner("u2");
    expect(list.map((a) => a.id)).toEqual([first.id, second.id]);
    expect(list[0]!.files).toEqual(["main.ts"]);
    expect(await store.listArtifactsByOwner("u2", { limit: 1 })).toHaveLength(1);
  });

  it("lists only public, published revisions without revealing later draft activity", async () => {
    async function make(title: string, visibility: "private" | "unlisted" | "public", publish = true) {
      const a = await store.createArtifact({ ...base, title, visibility, ownerId: title });
      const r = await store.saveRevision(a.id, title, { "main.ts": "v1" });
      if (publish) await store.publish(a.id, r.hash);
      return { id: a.id, title, author: null, revisionAt: r.createdAt, starred: false };
    }
    await make("private", "private");
    await make("link", "unlisted");
    await make("draft", "public", false);
    const first = await make("first", "public");
    await sleep(3);
    const second = await make("second", "public");
    const draft = await store.saveRevision(first.id, "first", { "hidden.ts": "draft" });

    expect(await store.listPublicArtifacts()).toEqual([second, first]);
    expect(await store.listPublicArtifacts({ viewerId: "reader" })).toEqual([second, first]);
    const own = await store.listPublicArtifacts({ viewerId: "first" });
    expect(own[0]).toEqual(second);
    expect(own[1]?.ownerSettings).toEqual({
      visibility: "public", draftHash: draft.hash, publishedHash: (await store.getArtifact(first.id))!.publishedHash,
    });
    expect(await store.listPublicArtifacts({ limit: 1, offset: 1 })).toEqual([first]);
    expect(await store.listArtifactsByOwner("draft")).toHaveLength(1);
    expect(await store.listArtifactsByOwner("draft", { offset: 1 })).toEqual([]);
  });

  it("keeps stars personal, paginates newest first and rechecks visibility", async () => {
    const draft = await store.createArtifact({ ...base, ownerId: "stars" });
    const shared = await store.createArtifact({ ...base, ownerId: "author", visibility: "public" });
    expect(await store.setStarred("stars", shared.id, true)).toBe(false);
    expect(await store.setStarred("reader", draft.id, true)).toBe(false);
    expect(await store.setStarred("stars", draft.id, true)).toBe(true);
    await sleep(3);
    const revision = await store.saveRevision(shared.id, "author", { "main.ts": "one" });
    await store.publish(shared.id, revision.hash);
    expect(await store.setStarred("stars", shared.id, true)).toBe(true);
    await store.setStarred("stars", draft.id, true);
    expect((await store.listPublicArtifacts({ viewerId: "stars" })).find(a => a.id === shared.id)?.starred).toBe(true);
    expect((await store.listPublicArtifacts({ viewerId: "reader" })).every(a => !a.starred)).toBe(true);
    expect(await store.listStarredArtifacts("reader")).toEqual([]);
    const saved = await store.listStarredArtifacts("stars");
    expect(saved.map(item => item.id)).toEqual([shared.id, draft.id]);
    expect(saved[0].ownerSettings).toBeUndefined();
    expect(saved[1].ownerSettings?.visibility).toBe("private");
    expect(await store.listStarredArtifacts("stars", { limit: 1, offset: 1 })).toEqual([saved[1]]);
    expect(await store.getArtifact(draft.id)).toEqual(draft);

    for (const visibility of ["unlisted", "private"] as const) {
      await store.publish(shared.id, revision.hash, { visibility });
      expect(await store.listStarredArtifacts("stars", { limit: 1 })).toEqual([saved[1]]);
      expect(await store.setStarred("reader", shared.id, true)).toBe(false);
    }
    await store.setStarred("stars", draft.id, false);
    await store.setStarred("stars", draft.id, false);
    expect(await store.listStarredArtifacts("stars")).toEqual([]);
  });

  it("puts stars first before paging, keeping each group's date order", async () => {
    const owner = "star-sort";
    async function release() {
      await sleep(3);
      const item = await store.createArtifact({ ...base, ownerId: owner, visibility: "public" });
      const revision = await store.saveRevision(item.id, owner, { "main.ts": "v1" });
      await store.publish(item.id, revision.hash);
      return item.id;
    }
    const oldest = await release();
    const middle = await release();
    const latest = await release();
    await store.setStarred(owner, middle, true);
    await store.setStarred(owner, oldest, true);
    const ids = (cards: { id: string }[]) => cards.map(item => item.id);
    expect(ids(await store.listArtifactsByOwner(owner))).toEqual([middle, oldest, latest]);
    expect(ids(await store.listPublicArtifacts({ viewerId: owner, limit: 2 }))).toEqual([middle, oldest]);
    expect(ids(await store.listPublicArtifacts({ viewerId: owner, limit: 1, offset: 2 }))).toEqual([latest]);
    expect(ids(await store.listPublicArtifacts({ limit: 3 }))).toEqual([latest, middle, oldest]);
    expect(ids(await store.listPublicArtifacts({ viewerId: "other", limit: 1 }))).toEqual([latest]);
    await store.setStarred(owner, middle, false);
    expect(ids(await store.listArtifactsByOwner(owner, { limit: 1 }))).toEqual([oldest]);
    expect(ids(await store.listPublicArtifacts({ viewerId: owner, limit: 2 }))).toEqual([oldest, latest]);
  });

  it("hashes deterministically, independent of key order", async () => {
    const h1 = await hashFiles({ "a.ts": "1", "b.ts": "2" });
    const h2 = await hashFiles({ "b.ts": "2", "a.ts": "1" });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashFiles({ "a.ts": "1", "b.ts": "3" })).not.toBe(h1);
    // No separator ambiguity between path and source.
    expect(await hashFiles({ ab: "c" })).not.toBe(await hashFiles({ a: "bc" }));
  });

  it("saves revisions idempotently and round-trips files", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "u3" });
    const files = { "main.ts": "export default 1;\n", "lib/util.ts": "// ünïcode ✓\n'quotes' \"too\"" };
    const r1 = await store.saveRevision(a.id, "u3", files, "first");
    expect(r1).toMatchObject({
      artifactId: a.id,
      authorId: "u3",
      message: "first",
      hash: await hashFiles(files),
      files: ["lib/util.ts", "main.ts"],
    });
    expect(await store.getRevision(a.id, r1.hash)).toEqual(r1);
    expect(await store.getRevisionFiles(a.id, r1.hash)).toEqual(files);
    expect((await store.getArtifact(a.id))!.draftHash).toBe(r1.hash);

    // Same content (different key order, author, message) → same revision, untouched.
    const again = await store.saveRevision(a.id, "other", { "lib/util.ts": files["lib/util.ts"], "main.ts": files["main.ts"] }, "dup");
    expect(again).toEqual(r1);
    expect(await store.listRevisions(a.id)).toHaveLength(1);

    await sleep(3);
    const r2 = await store.saveRevision(a.id, "u3", { "main.ts": "export default 2;\n" });
    expect(r2.hash).not.toBe(r1.hash);
    expect(r2.message).toBeNull();
    expect((await store.getArtifact(a.id))!.draftHash).toBe(r2.hash);
    expect((await store.listRevisions(a.id)).map((r) => r.hash)).toEqual([r2.hash, r1.hash]);

    // Re-saving old content moves the draft pointer back.
    await store.saveRevision(a.id, "u3", files);
    expect((await store.getArtifact(a.id))!.draftHash).toBe(r1.hash);
  });

  it("handles many files and empty file sets", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "u4" });
    const many = Object.fromEntries(Array.from({ length: 57 }, (_, i) => [`f${i}.ts`, `// ${i}`]));
    const r = await store.saveRevision(a.id, "u4", many);
    expect(await store.getRevisionFiles(a.id, r.hash)).toEqual(many);
    const empty = await store.saveRevision(a.id, "u4", {});
    expect(empty.files).toEqual([]);
    expect(await store.getRevisionFiles(a.id, empty.hash)).toEqual({});
  });

  it("rejects saving to a missing artifact", async () => {
    await expect(store.saveRevision("missing", "u", { a: "b" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("publishes an existing revision", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "u5", visibility: "public" });
    const r = await store.saveRevision(a.id, "u5", { "main.ts": "pub" });
    const published = await store.publish(a.id, r.hash);
    expect(published.publishedHash).toBe(r.hash);
    expect(published.visibility).toBe("public");
    expect((await store.getArtifact(a.id))!.publishedHash).toBe(r.hash);
  });

  it("reads a previously dressed avatar as a state, expression and hat", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "legacy" });
    const icon = { state: "WA", color: "sky", hat: "Cap", face: "Stars", shoes: "Sneakers", mouth: "Smile" };
    await db.updateTable("artifact").set({ presentation: JSON.stringify({ icon }) }).where("id", "=", a.id).execute();
    expect((await store.getArtifact(a.id))?.presentation?.icon).toEqual({
      state: "WA", color: "sky", hat: "Cap", face: "Laugh",
    });
  });

  it("refuses to publish a missing revision", async () => {
    const a = await store.createArtifact({ ...base, ownerId: "u6" });
    await expect(store.publish(a.id, "0".repeat(64))).rejects.toBeInstanceOf(NotFoundError);
    await expect(store.publish("missing", "0".repeat(64))).rejects.toBeInstanceOf(NotFoundError);
    expect((await store.getArtifact(a.id))!.publishedHash).toBeNull();
  });
});
