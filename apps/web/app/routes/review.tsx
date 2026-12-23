import { useEffect, useMemo, useState } from "react";
import { data, Form, Link, redirect, useNavigation, useRevalidator } from "react-router";
import Preview from "../editor/LocalPreview";
import { localIdPattern } from "../lib/local-user";
import { previewFrameUrl, viewerPath } from "../lib/urls";
import { reviewDecision, reviewTarget } from "../server/api/review";
import { getServices } from "../server/context";
import { toErrorResponse, type ErrorBody } from "../server/http";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller, libraryAccount } from "../server/session";
import { editSessions } from "../server/store/edits";
import type { Route } from "./+types/review";
import "./review.css";

export const headers = () => ({ "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin", "X-Robots-Tag": "noindex" });

export async function loader({ request, params, context, url }: Route.LoaderArgs) {
  const s = getServices(context);
  const review = await reviewTarget(s, params.id);
  if (!review) return null;
  const { original, hash, base, expires } = review;
  const source = await editSessions(s.db).source(params.id, hash);
  if (source === undefined) return null;
  const caller = await getCaller(request, s);
  const frame = sandboxFrameUrl(s);
  const { compile } = await import("@models/compile");
  const result = await compile({ [original.entry]: source }, { entry: original.entry });
  // An unaffiliated author can change this preview. Never attach a viewer's
  // selected file or request a credentialed live quote for a temporary edit.
  if (result.ok) delete result.draft.market;
  const owner = original.ownerId === caller?.user.id;
  return {
    version: review.table?.version,
    id: params.id, title: original.title, parent: original.id, owner, hash, source, result,
    conflict: owner && (original.draftHash !== base || original.publishedHash !== base),
    account: libraryAccount(s.env, caller), expires, remaining: expires - Date.now(),
    frame: frame && previewFrameUrl(frame, url.searchParams.has("lite")),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  if (request.method !== "POST") throw data("Use POST", { status: 405 });
  try {
    return redirect(await reviewDecision(request, getServices(context), params.id), 303);
  } catch (error) {
    const response = toErrorResponse(error);
    const body = await response.json() as ErrorBody;
    return data({ error: body.error.message }, { status: response.status });
  }
}

export default function Review({ loaderData, actionData }: Route.ComponentProps) {
  const runInput = useMemo(() => loaderData?.version
    ? { publication: loaderData.parent, version: loaderData.version } : undefined, [loaderData]);
  const [code, showCode] = useState(false);
  const [remaining, setRemaining] = useState(loaderData?.remaining ?? 0);
  const { revalidate } = useRevalidator();
  const busy = useNavigation().state !== "idle";
  useEffect(() => {
    if (!loaderData) return;
    const { id, hash, remaining } = loaderData;
    const end = Date.now() + remaining;
    setRemaining(remaining);
    let pending = false;
    const abort = new AbortController();
    const timer = setInterval(async () => {
      const left = end - Date.now();
      setRemaining(left);
      if (left <= 0) { clearInterval(timer); return; }
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch("/review/" + id + "/status", { signal: abort.signal });
        if (response.ok) {
          const state = await response.json() as { hash: string | null; version?: number };
          if (state.hash !== hash || state.version !== loaderData.version) await revalidate();
        }
      } catch { /* Retry a missed update on the next tick. */ }
      finally { pending = false; }
    }, 4000);
    return () => { clearInterval(timer); abort.abort(); };
  }, [loaderData, revalidate]);

  if (!loaderData || remaining <= 0) return <main>
    <title>Temporary edit unavailable · Models</title>
    <h1>This temporary edit is no longer available</h1>
    <p>Temporary edits last one hour. You can start another edit from the published model.</p>
    <Link to="/">Browse models</Link>
  </main>;
  const { title, parent, account, owner, hash, result, frame, conflict, id, version } = loaderData;
  const minutes = Math.ceil(remaining / 60000);
  const back = <input type="hidden" name="review" value={id} />;
  return <div className="viewer">
    <title>{title + " · Temporary edit · Models"}</title>
    <header className="chrome">
      <div className="row">
        <Link to="/">Models</Link><h1>{title}</h1>
        <a href={viewerPath(parent)} target="_blank" rel="noopener">View original ↗</a>
        <button aria-pressed={code} onClick={() => showCode(!code)}>{code ? "Show preview" : "View source"}</button>
      </div>
      <span className="label-model">Model, not results</span>
    </header>
    <section className="review-bar" aria-label="Temporary edit">
      <div>
        <strong>Temporary edit</strong>
        <time className={minutes <= 10 ? "urgent" : ""} dateTime={new Date(loaderData.expires).toISOString()}>
          Expires in {minutes} min
        </time>
        <small>{owner ? <>Apply to your draft or save a private copy. <Link to="/agents">Connect via MCP for direct edits</Link></>
          : account.user ? "Save a private copy to keep these changes." : "Sign in to save this edit before it expires."}</small>
      </div>
      {account.user ? <Form method="post" className="row">
        <input type="hidden" name="hash" value={hash} />
        {version && <input type="hidden" name="version" value={version} />}
        {owner && <>
          <button name="intent" value="discard" disabled={busy}
            onClick={event => { if (!confirm("Discard this temporary edit for everyone?")) event.preventDefault(); }}>Discard</button>
          <button name="intent" value="copy" disabled={busy}>Save as new</button>
          <button className="primary" name="intent" value="apply" disabled={busy || conflict}>Apply changes</button>
        </>}
        {!owner && <button className="primary" name="intent" value="copy" disabled={busy}>Save to my account</button>}
      </Form> : account.google ? <Form action="/?index" method="post" reloadDocument>
        {back}<button className="primary" name="intent" value="google">Sign in to save</button>
      </Form> : account.devSignIn ? <form className="row" action="/api/dev/sign-in" method="post">
        {back}<input aria-label="Local user ID" name="userId" defaultValue="dev" required pattern={localIdPattern} maxLength={32} />
        <button className="primary">Sign in to save</button>
      </form> : <small>Sign-in isn’t configured.</small>}
      {(actionData?.error || conflict) && <p role="alert">{actionData?.error ||
        "The original has changed. Save as new to keep both versions."}</p>}
    </section>
    {code ? <pre className="review-code">{loaderData.source}</pre> : frame
      ? <Preview key={hash + version} result={result} src={frame} signedIn={false}
          runInput={runInput} />
      : <p className="empty">Preview unavailable</p>}
  </div>;
}
