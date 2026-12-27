import { data, redirect } from "react-router";
import { LibraryHeader } from "../LibraryHeader";
import { library } from "../server/library";
import { Browse } from "../library/Browse";
import { afterSignIn } from "../lib/urls";
import { getServices } from "../server/context";
import { redirectWithCookies, signInWithGoogle } from "../server/sign-in";
import { ApiError } from "../server/http";
import { checkCsrf, getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/home";

// The same URL can return either a public list or private account data.
export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const owner = caller ? caller.user.id : undefined;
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
      return signInWithGoogle(s, request, afterSignIn(form.get("preview"), form.get("viewer")));
    case "sign-out": {
      const res = await s.auth.api.signOut({ headers: request.headers, asResponse: true });
      return redirectWithCookies("/", res);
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
    <LibraryHeader {...account} />
    <Browse key={String(personal)} items={items} personal={personal} signedIn={!!account.user} />
  </main>;
}
