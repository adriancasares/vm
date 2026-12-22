import { data } from "react-router";
import { authorization, consent } from "../server/api/oauth";
import { hasGoogle } from "../server/auth";
import { signInWithGoogle } from "../server/sign-in";
import { getServices } from "../server/context";
import { ApiError } from "../server/http";
import { getCaller } from "../server/session";
import type { Route } from "./+types/oauth.authorize";
import "./agents.css";

export const headers = () => ({
  "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY",
});

export async function loader({ request, context }: Route.LoaderArgs) {
  const s = getServices(context);
  let client;
  try { client = authorization(request, s.env).client.name; }
  catch (e) {
    if (e instanceof ApiError) throw data(e.message, { status: e.status });
    throw e;
  }
  const caller = await getCaller(request, s);
  return { client, google: hasGoogle(s.env), user: caller?.via === "cookie" ? caller.user : null };
}

export async function action({ request, context }: Route.ActionArgs) {
  const s = getServices(context);
  const form = await request.clone().formData();
  if (form.get("decision") === "signin" && hasGoogle(s.env)) {
    try {
      const { issuer } = authorization(request, s.env);
      if (request.headers.get("origin") !== issuer) throw data("Invalid sign-in origin.", { status: 403 });
      return signInWithGoogle(s, request, "/oauth/authorize" + new URL(request.url).search);
    } catch (error) {
      if (error instanceof ApiError) throw data(error.message, { status: error.status });
      throw error;
    }
  }
  const result = await consent(request, s);
  if (result.status === 303) return result;
  const { error } = await result.json() as { error: { message: string } };
  return data({ error: error.message }, { status: result.status });
}

export default function Authorize({ loaderData: { client, google, user }, actionData }: Route.ComponentProps) {
  return <main className="library">
    <title>{`Connect ${client} · Models`}</title>
    <section className="agents consent">
      <h1>Connect {client} to Models</h1>
      {actionData?.error && <p role="alert">{actionData.error}</p>}
      {!user && google && <form method="post">
        <p>Sign in to review what {client} can access before you connect.</p>
        <button name="decision" value="signin" className="primary">Sign in with Google</button>
      </form>}
      {!user && !google && <p>Sign-in is unavailable on this host. Contact the Models administrator.</p>}
      {user &&
        <form method="post">
          <input type="hidden" name="account" value={user.id} />
          <input type="hidden" name="scope" value="account" />
          <p>Allow {client} to work with all current and future models in <strong>{user.email}</strong>?</p>
          <ul>
            <li>List your models and read their saved source, including private drafts.</li>
            <li>Edit your saved drafts and create new private models.</li>
            <li>Make temporary copies of other people’s public models.</li>
          </ul>
          <p>{client} cannot publish or delete models, change visibility or access private datasets.
            Anything embedded in your model source will be visible to {client}.</p>
          <label className="consent-option"><input type="checkbox" name="notebooks" value="yes" /> <span>
            <strong>Also allow notebooks.</strong> {client} can read, create and edit all your notebooks, see their
            results and run their code on your computer while your worker is on.</span></label>
          <p className="muted">Access lasts up to 90 days. Revoke it at any time in Agent access.</p>
          <div className="row">
            <button name="decision" value="deny">Cancel</button>
            <button name="decision" value="allow" className="primary">Allow account access</button>
          </div>
        </form>}
    </section>
  </main>;
}
