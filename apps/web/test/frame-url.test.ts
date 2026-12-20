import { expect, it } from "vitest";
import { sandboxFrameUrl } from "../app/server/sandbox";

const resolve = (frame: string, host = "https://models.example") =>
  sandboxFrameUrl({ env: { BETTER_AUTH_URL: host, USERCONTENT_ORIGIN: frame } });

it("resolves dedicated hosted and local shells without sharing the host cookie domain", () => {
  expect(resolve("https://frames.example")).toBe("https://frames.example/frame");
  expect(resolve("http://127.0.0.1:8788", "http://localhost:2700")).toBe("http://127.0.0.1:8788/frame");
  for (const origin of ["", "http://frames.example", "https://models.example:1234",
    "https://localhost", "https://user@frames.example", "https://frames.example/path"]) {
    expect(resolve(origin)).toBeNull();
  }
});
