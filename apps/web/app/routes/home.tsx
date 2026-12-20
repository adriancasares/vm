import { data, Form, redirect } from "react-router";
import { localIdPattern } from "../lib/local-user";
import { editorPath, viewerPath } from "../lib/urls";
import { createArtifactFor } from "../server/api/artifacts";
import { createApiKeyFor } from "../server/api/keys";
import { hasGoogle, isDevSignInEnabled } from "../server/auth";
import { getServices, localFrameUrl } from "../server/context";
import { ApiError } from "../server/http";
import { checkCsrf, getCaller } from "../server/session";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";

import type { Route } from "./+types/home";

const STARTER = `export default function Model() {
  return <h1>Hello from a model</h1>;
}
`;

export function meta(_: Route.MetaArgs) {
  return [{ title: "models" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  if (!caller) {
    return { user: null, artifacts: [], google: hasGoogle(s.env), devSignIn: isDevSignInEnabled(s.env) };
  }
  const artifacts = await s.store.listArtifactsByOwner(caller.user.id);
  return {
    editor: !!localFrameUrl(s),
    user: { name: isDevSignInEnabled(s.env) ? caller.user.email.split("@")[0] : caller.user.name },
    artifacts: artifacts.map(({ id, title, visibility, publishedHash }) => ({
      id,
      title,
      visibility,
      published: publishedHash !== null,
    })),
    google: false,
    devSignIn: false,
  };
}

/** Better Auth Response → redirect carrying its Set-Cookie headers. */
function redirectWithCookies(to: string, res: Response) {
  const headers = new Headers();
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return redirect(to, { headers });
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
    case "google": {
      // Better Auth's social flow: it returns the provider URL and sets the
      // state cookie; we forward both so this works without client JS.
      const res = await s.auth.api.signInSocial({
        body: { provider: "google", callbackURL: "/" },
        headers: request.headers,
        asResponse: true,
      });
      const { url } = (await res.clone().json()) as { url?: string };
      if (!res.ok || !url) throw data("Google sign-in is unavailable", { status: 502 });
      return redirectWithCookies(url, res);
    }
    case "sign-out": {
      const res = await s.auth.api.signOut({ headers: request.headers, asResponse: true });
      return redirectWithCookies("/", res);
    }
    case "create-key": {
      const caller = await getCaller(request, s);
      if (!caller || caller.via !== "cookie") throw data("Sign in first", { status: 401 });
      const created = await createApiKeyFor(s, caller.user, "web");
      return { apiKey: created.key };
    }
    case "create": {
      const caller = await getCaller(request, s);
      if (!caller) throw data("Sign in first", { status: 401 });
      const starter = form.get("starter");
      const source = starter === "swing" ? swing
        : starter === "atlas" ? atlas
        : starter === "hello" ? STARTER
        : starter === "blank" ? ""
        : String(form.get("source") ?? "");
      try {
        const artifact = await createArtifactFor(s, caller.user.id, {
          title: String(form.get("title") ?? "").trim() || undefined,
          visibility: form.get("visibility") ?? undefined,
          files: source.trim() ? { "model.tsx": source } : undefined,
        });
        return redirect(localFrameUrl(s) ? editorPath(artifact.id) : viewerPath(artifact.id));
      } catch (err) {
        if (err instanceof ApiError) return data({ createError: err.message }, { status: err.status });
        throw err;
      }
    }
    default:
      throw data("Unknown action", { status: 400 });
  }
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { user, artifacts, google, devSignIn } = loaderData;

  if (!user) {
    return (
      <main>
        <h1>models</h1>
        <p className="muted">Sign in to create and share models.</p>
        <div className="row">
          {google && (
            <Form method="post" reloadDocument>
              <button type="submit" name="intent" value="google">
                Sign in with Google
              </button>
            </Form>
          )}
          {devSignIn && (
            <form className="create" method="post" action="/api/dev/sign-in">
              <label>
                Local user ID
                <input name="userId" defaultValue="dev" required maxLength={32} pattern={localIdPattern}
                  autoCapitalize="none" spellCheck={false} aria-describedby="local-help"
                  title="Use letters, numbers, underscores or hyphens." />
              </label>
              <span className="muted" id="local-help">
                Pick any ID to create or reopen a test account on this machine.
                Anyone with local access can use it.
              </span>
              <div><button type="submit">Sign in locally</button></div>
            </form>
          )}
          {!google && !devSignIn && <p>Sign-in isn't configured.</p>}
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>models</h1>
        <Form method="post" reloadDocument className="row">
          <span className="muted">{user.name}</span>
          <button type="submit" name="intent" value="sign-out">
            Sign out
          </button>
        </Form>
      </div>

      <h2>New artifact</h2>
      <Form method="post" className="create">
        <label>
          Title
          <input name="title" placeholder="Untitled" maxLength={200} />
        </label>
        <label>
          Visibility
          <select name="visibility" defaultValue="private">
            <option value="private">Private — only you</option>
            <option value="unlisted">Unlisted — anyone with the link</option>
            <option value="public">Public</option>
          </select>
        </label>
        {loaderData.editor && (
          <label>
            Start from
            <select name="starter" defaultValue="hello">
              <option value="hello">Hello model</option>
              <option value="swing">State swing</option>
              <option value="atlas">Boundary atlas</option>
              <option value="blank">Blank file</option>
              <option value="custom">Paste code</option>
            </select>
          </label>
        )}
        <label className="custom-source">
          <code>model.tsx</code>
          <textarea name="source" rows={6} spellCheck={false} defaultValue={loaderData.editor ? "" : STARTER} />
        </label>
        {actionData && "createError" in actionData && <p className="error">{actionData.createError}</p>}
        <div>
          <button type="submit" name="intent" value="create">
            Create
          </button>
        </div>
      </Form>

      <h2>Your artifacts</h2>
      {artifacts.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <ul className="artifacts">
          {artifacts.map((a) => (
            <li key={a.id}>
              <a href={viewerPath(a.id)}>{a.title}</a>
              <span className="row">
                {loaderData.editor && <a href={editorPath(a.id)}>Edit code</a>}
                {!a.published && <span className="badge">draft</span>}
                <span className="badge">{a.visibility}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h2>API key</h2>
      <p className="muted">
        For agents: send <code>Authorization: Bearer &lt;key&gt;</code> to <code>/api/v1</code>.
      </p>
      {actionData && "apiKey" in actionData ? (
        <p className="secret">
          Copy this now — it won't be shown again:
          <br />
          <code>{actionData.apiKey}</code>
        </p>
      ) : (
        <Form method="post">
          <button type="submit" name="intent" value="create-key">
            Create API key
          </button>
        </Form>
      )}
    </main>
  );
}
