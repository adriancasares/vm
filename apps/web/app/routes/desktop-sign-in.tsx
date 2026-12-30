import { getServices } from "../server/context";
import { desktopRequest, desktopSignIn } from "../server/desktop-sign-in";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/desktop-sign-in";

export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "same-origin",
});

export async function loader({ request, context, url }: Route.LoaderArgs) {
  desktopRequest(url);
  const s = getServices(context);
  const caller = await getCaller(request, s);
  return { account: libraryAccount(s.env, caller), user: caller?.user.id, email: caller?.user.email };
}

export const action = ({ request, context }: Route.ActionArgs) => desktopSignIn(request, getServices(context));

export default function DesktopSignIn({ loaderData }: Route.ComponentProps) {
  const { account, user, email } = loaderData;
  return <main style={{ maxWidth: "26rem", marginTop: "12vh" }}>
    <title>Sign in to Models Desktop</title>
    <meta name="robots" content="noindex" />
    <img src="/favicon.svg" width="40" height="40" alt="" />
    <h1>Sign in to Models Desktop</h1>
    <form method="post">
      {account.user ? <>
        <p>Continue as <strong>{email}</strong> on this computer?</p>
        <p className="muted">Only continue if you started this request in Models Desktop.</p>
        <input type="hidden" name="user" value={user} />
        <button className="primary" name="intent" value="approve">Continue to Models Desktop</button>
      </> : account.google ? <button className="primary" name="intent" value="google">Sign in with Google</button>
        : account.devSignIn ? <button name="intent" value="dev">Sign in locally</button>
        : <p>Sign-in is unavailable.</p>}
    </form>
  </main>;
}
