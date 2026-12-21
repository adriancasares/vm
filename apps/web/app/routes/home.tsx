import { useEffect, useRef, useState } from "react";
import { data, Link, redirect, type ShouldRevalidateFunctionArgs, useFetcher, useLocation, useRevalidator } from "react-router";
import { LibraryHeader } from "../LibraryHeader";
import { stateMapStarter, tableStarter } from "../lib/table-starter";
import { afterSignIn, editorPath, thumbnailPath, viewerPath } from "../lib/urls";
import { ArtifactCard } from "../publish/ArtifactCard";
import { descriptionLimit } from "../publish/options";
import { PublishDialog, type Publication } from "../publish/PublishDialog";
import { createArtifactFor } from "../server/api/artifacts";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { ApiError } from "../server/http";
import { checkCsrf, getCaller, libraryAccount } from "../server/session";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import counties from "../../../../examples/counties/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";

import type { Route } from "./+types/home";

const STARTER = `export default function Model() {
  return <h1>Hello from a model</h1>;
}
`;

// The same URL can return either a public list or private account data.
export const headers = () => ({ "Cache-Control": "private, no-store" });

function paging(value: string | null, size: number) {
  const n = Number(value);
  const page = n > 0 && Number.isInteger(n) && Number.isSafeInteger(n * size) ? n : 1;
  return { page, size, options: { limit: size + 1, offset: (page - 1) * size } };
}

export function meta() {
  return [{ title: "Artifacts · Models" }];
}

// Save the toggle immediately, but keep the current page's membership and order
// until the next navigation. Other actions still reload the gallery as usual.
export function shouldRevalidate({ actionResult, currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (typeof actionResult?.starred === "boolean" && currentUrl.href === nextUrl.href) return false;
  return defaultShouldRevalidate;
}

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const caller = await getCaller(request, s);
  const mine = paging(url.searchParams.get("mine"), 4);
  const all = paging(url.searchParams.get("page"), 20);
  const starredOnly = !!caller && url.searchParams.get("starred") === "1";
  const [owned, gallery] = await Promise.all([
    caller && s.store.listArtifactsByOwner(caller.user.id, mine.options),
    starredOnly
      ? s.store.listStarredArtifacts(caller.user.id, all.options)
      : s.store.listPublicArtifacts({ ...all.options, viewerId: caller?.user.id }),
  ]);

  return {
    starredOnly,
    account: libraryAccount(s.env, caller),
    editor: !!caller && !!sandboxFrameUrl(s),
    mine: owned && {
      page: mine.page,
      more: owned.length > mine.size,
      items: owned.slice(0, mine.size).map(
        ({ id, title, visibility, publishedHash, draftHash, updatedAt, presentation, starred }) => ({
          id, title, presentation, starred, date: updatedAt, author: null, settings: { visibility, draftHash, publishedHash },
        }),
      ),
    },
    all: {
      page: all.page,
      more: gallery.length > all.size,
      items: gallery.slice(0, all.size).map(({ id, title, revisionAt, presentation, author, ownerSettings, starred }) => ({
        id, title, presentation, author, starred, date: revisionAt, settings: ownerSettings,
      })),
    },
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
        body: { provider: "google", callbackURL: afterSignIn(form.get("review")) },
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
    case "star":
    case "unstar": {
      const starred = form.get("intent") === "star";
      const caller = await getCaller(request, s);
      if (!caller) return data({ starred: !starred, starError: "Sign in again to save stars." }, { status: 401 });
      const ok = await s.store.setStarred(caller.user.id, String(form.get("id")), starred);
      if (!ok) return data({ starred: !starred, starError: "This artifact is no longer available." }, { status: 404 });
      return { starred };
    }
    case "table": {
      const caller = await getCaller(request, s);
      if (!caller || !sandboxFrameUrl(s)) throw data("Sign in to the editor first", { status: 401 });
      const item = await s.store.datasets.get(String(form.get("id")), caller.user.id);
      if (!item) throw data("Dataset unavailable", { status: 404 });
      const shared = item.file.status === "public";
      const map = form.get("starter") === "state-map";
      const starter = map ? stateMapStarter : tableStarter;
      const artifact = await createArtifactFor(s, caller.user.id, {
        title: shared ? item.file.name : map ? "Personal state map" : "Personal table",
        files: { "model.tsx": starter(shared ? item.file.id : undefined) },
      });
      return redirect(editorPath(artifact.id));
    }
    case "create": {
      const caller = await getCaller(request, s);
      if (!caller) throw data("Sign in first", { status: 401 });
      const starter = form.get("starter");
      const source = starter === "swing" ? swing
        : starter === "counties" ? counties
        : starter === "atlas" ? atlas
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

function NewArtifact({ editor, onClose }: { editor: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const create = useFetcher<typeof action>();
  const busy = create.state !== "idle";
  useEffect(() => { dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} className="new-artifact" aria-labelledby="create-heading"
      onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }}>
      <h2 id="create-heading">New artifact</h2>
      <create.Form method="post" className="create">
        <label>
          Title
          <input name="title" placeholder="Untitled" maxLength={200} />
        </label>
        <label>
          Description
          <textarea name="description" rows={2} maxLength={descriptionLimit} placeholder="Optional" />
        </label>
        <label>
          Visibility
          <select name="visibility" defaultValue="private">
            <option value="private">Private — only you</option>
            <option value="unlisted">Unlisted — anyone with the link</option>
            <option value="public">Public — listed once published</option>
          </select>
        </label>
        {editor && (
          <label>
            Start from
            <select name="starter" defaultValue="hello">
              <option value="hello">Hello model</option>
              <option value="swing">State swing</option>
              <option value="counties">County swing</option>
              <option value="atlas">Boundary atlas</option>
              <option value="table">Personal table</option>
              <option value="state-map">State map from a table</option>
              <option value="blank">Blank file</option>
              <option value="custom">Paste code</option>
            </select>
          </label>
        )}
        <label className="custom-source">
          model.tsx
          <textarea name="source" rows={6} spellCheck={false} defaultValue={editor ? "" : STARTER} />
        </label>
        {create.data && "createError" in create.data && <p role="alert" className="error">{create.data.createError}</p>}
        <div className="row">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={busy} type="submit" name="intent" value="create">
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
      </create.Form>
    </dialog>
  );
}

function StarIcon() {
  return <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"
    strokeLinejoin="round" fill="none" aria-hidden="true">
    <path d="m12 2 3.1 6.5 7.1 1-5.1 5 1.2 7.1-6.3-3.4-6.3 3.4 1.2-7.1-5.1-5 7.1-1Z" />
  </svg>;
}

function StarButton({ id, title, saved }: { id: string; title: string; saved: boolean }) {
  // Share the saved state across copies, but animate only the button that was pressed.
  const location = useLocation();
  const star = useFetcher<typeof action>({ key: `star-${location.key}-${id}` });
  const [motion, setMotion] = useState<"add" | "remove">();
  const pending = star.state !== "idle";
  const confirmed = star.data && "starred" in star.data ? star.data.starred : saved;
  const selected = star.formData ? star.formData.get("intent") === "star" : confirmed;
  return <star.Form method="post" preventScrollReset>
    <input type="hidden" name="id" value={id} />
    <button type="submit" name="intent" value={selected ? "unstar" : "star"} className="card-star"
      aria-label={`Star ${title}`} aria-pressed={selected} disabled={pending}
      data-motion={motion} onClick={() => setMotion(selected ? "remove" : "add")}
      onAnimationEnd={event => { if (event.target !== event.currentTarget) setMotion(undefined); }}
      title={selected ? "Remove from starred" : "Add to starred"}>
      <StarIcon />
    </button>
    {!pending && star.data && "starError" in star.data &&
      <span className="star-error" role="alert">{star.data.starError}</span>}
  </star.Form>;
}

type Library = Route.ComponentProps["loaderData"];

function Gallery({ collection, library, onPublish }: {
  collection: "mine" | "all";
  library: Library;
  onPublish: (artifact: Publication) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [minHeight, setMinHeight] = useState<string>();
  const section = useRef<HTMLElement>(null);
  const { editor, mine, all, starredOnly } = library;
  const list = library[collection];
  if (!list) return null;
  const { items, page, more } = list;
  const personal = collection === "mine";
  const title = personal ? "Your artifacts" : starredOnly ? "Starred artifacts" : "All artifacts";
  const Heading = personal || !mine ? "h1" : "h2";

  function pageLink(next: number, filter?: boolean) {
    const params = new URLSearchParams();
    const ownerPage = personal ? next : mine?.page;
    const publicPage = personal ? all.page : next;
    if (ownerPage && ownerPage > 1) params.set("mine", String(ownerPage));
    if (filter ?? starredOnly) params.set("starred", "1");
    if (publicPage > 1) params.set("page", String(publicPage));
    // Only pagination should scroll back to the gallery heading.
    const anchor = !personal && filter === undefined ? "#all" : "";
    return "/" + (params.size ? "?" + params : "") + anchor;
  }

  function preservePosition() {
    // A short or empty list can otherwise force the browser to scroll up.
    const top = section.current!.getBoundingClientRect().top;
    setMinHeight(window.scrollY ? `calc(100dvh - ${top}px - 4rem)` : undefined);
  }

  return (
    <section className="gallery" id={collection} aria-label={title} ref={section} style={{ minHeight }}>
      <div className="section-heading">
        <Heading>{title}</Heading>
        {!personal && mine && <nav className="star-filter" aria-label="Filter artifacts" onClick={preservePosition}>
          <Link to={pageLink(1, false)} preventScrollReset aria-current={!starredOnly ? "page" : undefined}>All</Link>
          <Link to={pageLink(1, true)} preventScrollReset aria-current={starredOnly ? "page" : undefined}>
            <StarIcon />Starred
          </Link>
        </nav>}
        {personal && <button className="primary" aria-haspopup="dialog" onClick={() => setCreating(true)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 2v12M2 8h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          New artifact
        </button>}
      </div>
      {creating && <NewArtifact editor={editor} onClose={() => setCreating(false)} />}
      {items.length ? (
        <ul className="artifacts">
          {items.map(({ id, title, presentation, date, author, settings, starred }) => (
            <li key={id}>
              <ArtifactCard id={id} title={title} author={author} date={date} {...presentation}
                image={presentation?.thumbnail && thumbnailPath(id, presentation.thumbnail)}
                publication={settings}
                star={mine && <StarButton id={id} title={title} saved={starred} />}>
                {settings && editor && <Link aria-label={`Edit code for ${title}`} to={editorPath(id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m15 5 4 4M4 16l-1 5 5-1L21 7l-4-4Z" />
                  </svg>
                  Edit
                </Link>}
                {settings && (settings.draftHash || settings.publishedHash) &&
                  <button type="button" onClick={() => onPublish({ id, title, presentation, ...settings })}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      {settings.publishedHash
                        ? <path d="M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z" />
                        : <path d="M12 16V3m-6 6 6-6 6 6M4 15v5h16v-5" />}
                    </svg>
                    {settings.publishedHash ? "Settings" : "Publish"}
                  </button>}
              </ArtifactCard>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-list muted">{page > 1 ? "No more artifacts." : personal
          ? "Create your first artifact to see it here."
          : starredOnly ? "Select the star on any card to save it here." : "No public artifacts yet."}</p>
      )}
      {(page > 1 || more) && <nav className="pagination" aria-label={title + " pages"}>
        {page > 1 && <Link to={pageLink(page - 1)}>← Previous</Link>}
        <span>Page {page}</span>
        {more && <Link to={pageLink(page + 1)}>Next →</Link>}
      </nav>}
    </section>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { account, editor } = loaderData;
  const [panel, setPanel] = useState<Publication>();
  const { revalidate } = useRevalidator();
  return (
    <main className="library">
      <LibraryHeader {...account} />
      <Gallery collection="mine" library={loaderData} onPublish={setPanel} />
      <Gallery collection="all" library={loaderData} onPublish={setPanel} />
      {panel && account.user && <PublishDialog artifact={panel} author={account.user.name}
        editor={editor} onClose={updated => {
          setPanel(undefined);
          if (updated) void revalidate();
        }} />}
    </main>
  );
}
