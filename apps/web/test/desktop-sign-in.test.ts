import { createHash, randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { getUser } from "../app/server/auth";
import { desktopRequest, desktopSignIn } from "../app/server/desktop-sign-in";
import { migrateToLatest } from "../app/server/store/migrations";
import { dialects } from "./dialects";
import { login, origin, testServices } from "./publish";

const verifier = randomBytes(32).toString("base64url");
const state = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const url = origin + "/desktop/sign-in?state=" + state + "&code_challenge=" + challenge + "&port=";

it("accepts only unprivileged loopback ports and well-formed parameters", () => {
  for (const port of ["", "080", "65536", "4000@evil.test", "5000/path"]) {
    expect(() => desktopRequest(new URL(url + port))).toThrow();
  }
  expect(() => desktopRequest(new URL(url.replace(state, "short") + "5000"))).toThrow();
});

it.each(["sqlite", "postgres"] as const)("binds desktop sign-in to one account and app on %s", async dialect => {
  const db = dialects[dialect]();
  try {
    await migrateToLatest(db);
    const { s } = testServices(db);
    const { cookie, id } = await login(s, "desktop");
    const confirm = (user = id, site = origin) => desktopSignIn(new Request(url + "51890", {
      method: "POST", headers: { cookie, origin: site }, body: new URLSearchParams({ intent: "approve", user }),
    }), s);
    await expect(confirm(id, "null")).rejects.toMatchObject({ status: 403 });
    await expect(confirm("another-user")).rejects.toMatchObject({ status: 403 });
    const approve = async () => {
      const res = await confirm();
      expect(res.status).toBe(303);
      const callback = new URL(res.headers.get("location")!);
      expect(callback.origin + callback.pathname).toBe("http://127.0.0.1:51890/desktop/callback");
      expect(callback.searchParams.get("state")).toBe(state);
      return callback.searchParams.get("code")!;
    };
    const exchange = (token: string, code_verifier = verifier) =>
      s.auth.handler(new Request(origin + "/api/auth/electron/token", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, state, code_verifier }),
      }));
    expect((await exchange(await approve(), "incorrect")).ok).toBe(false);
    const code = await approve();
    const complete = await exchange(code);
    expect(complete.status).toBe(200);
    const desktop = complete.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    expect(desktop).toContain("session_token=");
    expect(desktop).not.toEqual(cookie);
    expect(await getUser(new Request(origin, { headers: { cookie: desktop } }), s)).toMatchObject({ id });
    expect((await exchange(code)).ok).toBe(false);
  } finally {
    await db.destroy();
  }
});

it("starts Google sign-in from the browser and keeps the provider callback on the host", async () => {
  const db = dialects.sqlite();
  try {
    await migrateToLatest(db);
    const { s } = testServices(db);
    // Only generate the redirect. No request goes to Google.
    s.env.GOOGLE_CLIENT_ID = "test-client";
    s.env.GOOGLE_CLIENT_SECRET = "test-secret";
    const response = await desktopSignIn(new Request(url + "51890", {
      method: "POST", headers: { origin }, body: new URLSearchParams({ intent: "google" }),
    }), s);
    expect(response.status).toBe(302);
    const provider = new URL(response.headers.get("location")!);
    expect(provider.origin).toBe("https://accounts.google.com");
    expect(provider.searchParams.get("redirect_uri")).toBe(origin + "/api/auth/callback/google");
    expect(response.headers.getSetCookie().length).toBeGreaterThan(0);
  } finally {
    await db.destroy();
  }
});
