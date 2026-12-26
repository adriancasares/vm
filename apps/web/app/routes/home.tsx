import { data, redirect } from "react-router";
import { Create } from "../library/Toolbar";
import { LibraryHeader } from "../LibraryHeader";
import { library } from "../server/library";
import { Browse } from "../library/Browse";
import { notebooks } from "../server/store/notebooks";
import { stateMapStarter, tableStarter } from "../lib/table-starter";
import { afterSignIn, editorPath, notebookPath, viewerPath } from "../lib/urls";
import { createArtifactFor } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { redirectWithCookies, signInWithGoogle } from "../server/sign-in";
import { sandboxFrameUrl } from "../server/sandbox";
import { ApiError } from "../server/http";
import { checkCsrf, getCaller, libraryAccount } from "../server/session";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import elections from "../../../../examples/elections/model.tsx?raw";
import counties from "../../../../examples/counties/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";
import districts from "../../../../examples/districts/model.tsx?raw";

import type { Route } from "./+types/home";

const STARTER = `export default function Model() {
  return <h1>Hello from a model</h1>;
}
`;

// The same URL can return either a public list or private account data.
export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const owner = caller?.via === "cookie" ? caller.user.id : undefined;
  if (url.searchParams.has("starred")) throw redirect("/library?tab=starred");
  return {
    account: libraryAccount(s.env, caller),
    items: await library(s, owner),
    personal: url.pathname.startsWith("/library"),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const s = getServices(context);
  try {
    checkCsrf(request, s.env);
  } catch (err) {
    if (err instanceof ApiError) throw data(err.message, { status: err.status });
    throw err;
  }
  const form = await request.formData();
  switch (form.get("intent")) {
    case "google":
      return signInWithGoogle(s, request, afterSignIn(form.get("review"), form.get("preview"), form.get("viewer")));
    case "sign-out": {
      const res = await s.auth.api.signOut({ headers: request.headers, asResponse: true });
      return redirectWithCookies("/", res);
    }
    case "notebook": {
      const caller = await getCaller(request, s);
      if (!caller || caller.via !== "cookie") throw data("Sign in first", { status: 401 });
      const entry = "index.notebook.md";
      const source = await notebooks(s.db, caller.user.id).save({
        title: "Untitled notebook", entry, files: { [entry]: "\n" },
      });
      return redirect(notebookPath(source.id));
    }
    case "create": {
      const caller = await getCaller(request, s);
      if (!caller) throw data("Sign in first", { status: 401 });
      const starter = form.get("starter");
      const source = starter === "swing" ? swing
        : starter === "counties" ? counties
        : starter === "elections" ? elections
        : starter === "atlas" ? atlas
        : starter === "districts" ? districts
        : starter === "table" ? tableStarter()
        : starter === "state-map" ? stateMapStarter()
        : starter === "hello" ? STARTER
        : starter === "blank" ? ""
        : String(form.get("source") ?? "");
      try {
        const artifact = await createArtifactFor(s, caller.user.id, {
          title: String(form.get("title") ?? "").trim() || undefined,
          description: form.get("description"),
          visibility: form.get("visibility") ?? undefined,
          files: source.trim() ? { "model.tsx": source } : undefined,
        });
        return redirect(sandboxFrameUrl(s) ? editorPath(artifact.id) : viewerPath(artifact));
      } catch (err) {
        if (err instanceof ApiError) return data({ createError: err.message }, { status: err.status });
        throw err;
      }
    }
    default:
      throw data("Unknown action", { status: 400 });
  }
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { account, personal, items } = loaderData;
  return <main className="library">
    <title>{personal ? "My Library · Models" : "Explore · Models"}</title>
    {!personal && <link rel="alternate" type="text/markdown" href="/.md" />}
    <LibraryHeader {...account}><Create signedIn={!!account.user} /></LibraryHeader>
    <Browse key={String(personal)} items={items} personal={personal} signedIn={!!account.user} />
  </main>;
}
