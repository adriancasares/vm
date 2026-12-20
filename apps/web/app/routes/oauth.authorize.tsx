import { data } from "react-router";
import { GrantFormFields, GrantFields } from "../GrantFields";
import { authorization, consent } from "../server/api/oauth";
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
  try { authorization(request, s.env); }
  catch (e) {
    if (e instanceof ApiError) throw data(e.message, { status: e.status });
    throw e;
  }
  const caller = await getCaller(request, s);
  if (caller?.via !== "cookie") return null;
  return { user: caller.user, models: await s.store.modelChoices(caller.user.id) };
}

export const action = ({ request, context }: Route.ActionArgs) => consent(request, getServices(context));

export default function Authorize({ loaderData }: Route.ComponentProps) {
  return <main className="library">
    <title>Connect ChatGPT · Models</title>
    <section className="agents consent">
      <h1>Connect ChatGPT to Models</h1>
      {!loaderData ? <p><a href="/" target="_blank" rel="noreferrer">Sign in to Models</a> in a new tab, then
        {" "}<button onClick={() => location.reload()}>Continue</button></p> :
        <form method="post">
          <p>Choose what ChatGPT can access in <strong>{loaderData.user.email}</strong>.
            You can revoke access from the Agent access page.</p>
          <GrantFormFields>
            <input type="hidden" name="account" value={loaderData.user.id} />
            <GrantFields models={loaderData.models} />
            <div className="row">
              <button name="decision" value="deny" formNoValidate>Cancel</button>
              <button name="decision" value="allow" className="primary">Allow access</button>
            </div>
          </GrantFormFields>
        </form>}
    </section>
  </main>;
}
