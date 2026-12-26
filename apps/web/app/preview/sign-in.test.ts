import { expect, test } from "vitest";
import { afterSignIn } from "../lib/urls";

test("sign-in can return to a local preview without accepting arbitrary redirects", () => {
  const project = "/preview/texas-2024-0123456789ab";
  const local = "/notebook/local/texas-2024-0123456789ab/county_votes.top?review=full";
  expect(afterSignIn(null, local)).toBe(local);
  expect(afterSignIn(null, "/notebook/local/../library")).toBe("/");
  const block = project + "/county_votes";
  expect(afterSignIn(null, project)).toBe(project);
  expect(afterSignIn(null, block)).toBe(block);
  const publish = block + ".top?review=presentation&visibility=private";
  expect(afterSignIn(null, publish)).toBe(publish);
  expect(afterSignIn(null, publish + "&redirect=//other.test")).toBe("/");
  const review = "r".repeat(24);
  expect(afterSignIn(review, block)).toBe("/review/" + review);
  for (const invalid of ["//other.test", "/api/auth", project + "/..", block + "#token", project + "/%2f", block + "?q=x"]) {
    expect(afterSignIn(null, invalid)).toBe("/");
  }
});

test("viewer sign-in returns to the selected release page", () => {
  for (const path of ["/m/USStates2024", "/m/county-A1b2C3d4E5f6?view=notebook", "/m/results.by_state-A1b2C3d4E5f6?view=dataset"]) {
    expect(afterSignIn(null, null, path)).toBe(path);
  }
  for (const path of ["//elsewhere.test", "/m/../library", "/m/USStates2024?redirect=/", "/m/USStates2024#token"]) {
    expect(afterSignIn(null, null, path)).toBe("/");
  }
});
