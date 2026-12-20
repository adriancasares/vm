import { tableStarter } from "../lib/table-starter";
import { typography } from "@models/ui";
import { useState } from "react";
import { data, Form, Link, redirect, useRevalidator } from "react-router";
import { localIdPattern } from "../lib/local-user";
import { editorPath, thumbnailPath, viewerPath } from "../lib/urls";
import { ArtifactCard } from "../publish/ArtifactCard";
import { PublishDialog, type Publication } from "../publish/PublishDialog";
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

// The same URL can return either a public list or private account data.
export const headers = () => ({ "Cache-Control": "private, no-store" });

const pageSize = 20;

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.mine ? "Your artifacts · Models" : "Public artifacts · Models" }];
}

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const requested = Number(url.searchParams.get("page"));
  const page = Number.isSafeInteger(requested * pageSize) && Number.isInteger(requested) && requested > 0 ? requested : 1;
  const opts = { limit: pageSize + 1, offset: (page - 1) * pageSize };
  const mine = caller !== null && url.searchParams.get("view") !== "public";
  const items = mine
    ? (await s.store.listArtifactsByOwner(caller.user.id, opts)).map(
        ({ id, title, visibility, publishedHash, draftHash, updatedAt, presentation }) => ({
          id, title, presentation, date: updatedAt, author: null, settings: { visibility, draftHash, publishedHash },
        }),
      )
    : (await s.store.listPublicArtifacts(opts)).map(({ id, title, revisionAt, presentation, author }) => ({
        id, title, presentation, author, date: revisionAt, settings: null,
      }));

  return {
    user: caller ? { name: isDevSignInEnabled(s.env) ? caller.user.email.split("@")[0] : caller.user.name } : null,
    mine,
    editor: mine && !!localFrameUrl(s),
    artifacts: items.slice(0, pageSize),
    page,
    hasMore: items.length > pageSize,
    google: !caller && hasGoogle(s.env),
    devSignIn: !caller && isDevSignInEnabled(s.env),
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
    case "table": {
      const caller = await getCaller(request, s);
      if (!caller || !localFrameUrl(s)) throw data("Sign in to the local editor first", { status: 401 });
      const item = await s.store.datasets.get(String(form.get("id")), caller.user.id);
      if (!item) throw data("Dataset unavailable", { status: 404 });
      const shared = item.file.status === "public";
      const artifact = await createArtifactFor(s, caller.user.id, {
        title: shared ? item.file.name : "Personal table",
        files: { "model.tsx": tableStarter(shared ? item.file.id : undefined) },
      });
      return redirect(editorPath(artifact.id));
    }
    case "create": {
      const caller = await getCaller(request, s);
      if (!caller) throw data("Sign in first", { status: 401 });
      const starter = form.get("starter");
      const source = starter === "swing" ? swing
        : starter === "atlas" ? atlas
        : starter === "table" ? tableStarter()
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

function WorkspaceTools({ actionData, loaderData }: Pick<Route.ComponentProps, "actionData" | "loaderData">) {
  return (
    <aside id="new-artifact" className="workspace-tools">
      <h2 style={typography.heading}>New artifact</h2>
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
            <option value="public">Public — listed once published</option>
          </select>
        </label>
        {loaderData.editor && (
          <label>
            Start from
            <select name="starter" defaultValue="hello">
              <option value="hello">Hello model</option>
              <option value="swing">State swing</option>
              <option value="atlas">Boundary atlas</option>
              <option value="table">Personal table</option>
              <option value="blank">Blank file</option>
              <option value="custom">Paste code</option>
            </select>
          </label>
        )}
        <label className="custom-source">
          model.tsx
          <textarea name="source" rows={6} spellCheck={false} defaultValue={loaderData.editor ? "" : STARTER} />
        </label>
        {actionData && "createError" in actionData && <p className="error">{actionData.createError}</p>}
        <div>
          <button className="primary" type="submit" name="intent" value="create">
            Create
          </button>
        </div>
      </Form>

      <details open={Boolean(actionData && "apiKey" in actionData)}>
        <summary>API key</summary>
        <p className="muted">
          Agents can send <code>Authorization: Bearer &lt;key&gt;</code> to <code>/api/v1</code>.
        </p>
        {actionData && "apiKey" in actionData ? (
          <p className="secret">
            Copy this key now. It appears only once.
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
      </details>
    </aside>
  );
}

function Masthead({ user, devSignIn, google, mine }: Route.ComponentProps["loaderData"]) {
  return (
    <header className="masthead">
      <Link className="wordmark" to="/">
        <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="currentColor" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z" />
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z" />
        </svg>
        Models
      </Link>
      {user && (
        <>
          <nav aria-label="Collections">
            <Link to="/" aria-current={mine ? "page" : undefined}>Your artifacts</Link>
            <Link to="/?view=public" aria-current={!mine ? "page" : undefined}>Public artifacts</Link>
            <Link to="/datasets">Datasets</Link>
            <Link to="/markets">Markets</Link>
            {mine && <a className="create-link" href="#new-artifact">New artifact</a>}
          </nav>
          <Form method="post" reloadDocument className="row">
            <span className="muted">{user.name}</span>
            <button type="submit" name="intent" value="sign-out">Sign out</button>
          </Form>
        </>
      )}
      {!user && <Link to="/datasets">Public datasets</Link>}
      {google && (
        <Form method="post" reloadDocument>
          <button className="primary" type="submit" name="intent" value="google">Sign in with Google</button>
        </Form>
      )}
      {devSignIn && (
        <form className="local-login" method="post" action="/api/dev/sign-in">
          <label>
            Local user ID
            <input name="userId" defaultValue="dev" required maxLength={32} pattern={localIdPattern}
              autoCapitalize="none" spellCheck={false} aria-describedby="local-help"
              title="Use letters, numbers, underscores or hyphens." />
          </label>
          <button className="primary" type="submit">Sign in locally</button>
          <small id="local-help" className="muted">Anyone on this machine can use this test account.</small>
        </form>
      )}
      {!user && !google && !devSignIn && <span className="muted">Sign-in isn’t configured.</span>}
    </header>
  );
}

// Decorative contours, independent of the map runtime and geographic data.
function Contours() {
  return (
    <svg className="contours" viewBox="0 0 500 240" fill="none" aria-hidden="true">
      <defs>
        <pattern id="grid" width="56" height="56" patternUnits="userSpaceOnUse">
          <path d="M0 0H56M0 0V56" stroke="currentColor" strokeOpacity=".25" />
        </pattern>
      </defs>
      <path fill="url(#grid)" d="M0 0H500V240H0z" />
      {Array.from({ length: 33 }, (_, i) => (
        <path key={i} transform={`translate(${i * 8 - 110} ${i * 8 - 140})`}
          d="M-40 320C180 322 81 139 249 156S367 68 435 13Q504 -43 678 -29"
          stroke="currentColor" strokeWidth={i % 5 ? 0.8 : 1.6} opacity={i % 5 ? 0.48 : 0.9} />
      ))}
      <path d="M184 240V169L352 84H500" stroke="#edb97e" strokeDasharray="4 5" />
      {[[184, 169], [352, 84]].map(([cx, cy]) => (
        <g key={cx} stroke="#f4ca94">
          <circle cx={cx} cy={cy} r="10" />
          <circle cx={cx} cy={cy} r="4" fill="#f4ca94" />
        </g>
      ))}
    </svg>
  );
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const { artifacts, mine, page, hasMore } = loaderData;
  const [panel, setPanel] = useState<Publication>();
  const { revalidate } = useRevalidator();
  const pageLink = (n: number) => `/?${mine ? "" : "view=public&"}page=${n}`;

  return (
    <main className="library">
      <Masthead {...loaderData} />
      {panel && loaderData.user && <PublishDialog artifact={panel} author={loaderData.user.name}
        editor={loaderData.editor} onClose={updated => {
          setPanel(undefined);
          if (updated) void revalidate();
        }} />}
      <div className="cover">
        <Contours />
        <h1 style={typography.display}>{mine ? "Your artifacts" : "Public artifacts"}</h1>
        <p style={typography.body}>{mine
          ? "Manage your drafts and published models."
          : "Explore interactive election models shared by the community."}</p>
      </div>
      <div className={mine ? "library-workspace" : undefined}>
        <section aria-label="Artifacts">
          {artifacts.length ? (
            <ul className="artifacts">
              {artifacts.map(({ id, title, presentation, date, author, settings }) => (
                <li key={id}>
                  <ArtifactCard id={id} title={title} author={author} date={date} {...presentation}
                    image={presentation?.thumbnail && thumbnailPath(id, presentation.thumbnail)}>
                    {settings && <div className="card-tools">
                      <div className="row">
                        {(!settings.publishedHash || settings.draftHash !== settings.publishedHash) &&
                          <span className="badge">{settings.publishedHash ? "New draft" : "Draft"}</span>}
                        <span className="badge">{settings.visibility}</span>
                      </div>
                      {loaderData.editor && <Link aria-label={`Edit code for ${title}`} to={editorPath(id)}>Edit code</Link>}
                      {(settings.draftHash || settings.publishedHash) &&
                        <button type="button" onClick={() => setPanel({ id, title, presentation, ...settings })}>
                          {settings.publishedHash ? "Settings" : "Publish"}
                        </button>}
                    </div>}
                  </ArtifactCard>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-list">
              <h2 style={typography.heading}>{page > 1 ? "No more artifacts" : mine ? "No artifacts yet" : "No public artifacts yet"}</h2>
              {page === 1 && <p className="muted">{mine
                ? "Create an artifact to start your collection."
                : "Published models appear here when their authors make them public."}</p>}
            </div>
          )}
          {(page > 1 || hasMore) && <nav className="pagination" aria-label="Artifact pages">
            {page > 1 && <Link to={pageLink(page - 1)}>← Previous</Link>}
            <span>Page {page}</span>
            {hasMore && <Link to={pageLink(page + 1)}>Next →</Link>}
          </nav>}
        </section>
        {mine && <WorkspaceTools actionData={actionData} loaderData={loaderData} />}
      </div>
    </main>
  );
}
