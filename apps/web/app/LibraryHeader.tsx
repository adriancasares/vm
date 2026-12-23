import { Form, Link, NavLink, useLocation } from "react-router";
import { localIdPattern } from "./lib/local-user";
import type { libraryAccount } from "./server/session";

function Account({ name }: { name: string }) {
  return <>
    <button className="account-toggle" popoverTarget="account">
      <span>{name}</span>
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    </button>
    <div id="account" popover="auto" className="account-panel">
      <Link to="/markets">Markets</Link>
      <Link to="/agents">Agent access</Link>
      <Form method="post" action="/?index" reloadDocument>
        <button name="intent" value="sign-out">Sign out</button>
      </Form>
    </div>
  </>;
}

export function LibraryHeader({ user, devSignIn, google }: ReturnType<typeof libraryAccount>) {
  // Docs pages share /docs with the component gallery, which has its own tab.
  const { pathname } = useLocation();
  const inDocs = /^\/docs(\/|$)/.test(pathname) && !pathname.startsWith("/docs/component-gallery");
  return (
    <header className="masthead">
      <Link prefetch="intent" className="wordmark" to="/">
        <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="currentColor" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z" />
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z" />
        </svg>
        Models
      </Link>
      <nav aria-label="Main">
        <NavLink prefetch="intent" to="/" end>Artifacts</NavLink>
        <NavLink prefetch="intent" to="/notebooks">Notebooks</NavLink>
        <NavLink prefetch="intent" to="/datasets">Datasets</NavLink>
        {user && <NavLink prefetch="intent" to="/files">Files</NavLink>}
        <NavLink prefetch="intent" to="/docs/component-gallery">Components</NavLink>
        <Link prefetch="intent" to="/docs" className={inDocs ? "active" : undefined} aria-current={inDocs ? "page" : undefined}>Docs</Link>
      </nav>
      {user && <Account name={user.name} />}
      {google && (
        <Form method="post" action="/?index" reloadDocument>
          <button className="primary" name="intent" value="google">Sign in with Google</button>
        </Form>
      )}
      {devSignIn && <>
        <button popoverTarget="local-login">Sign in</button>
        <form id="local-login" popover="auto" className="account-panel local-login" method="post" action="/api/dev/sign-in">
          <label>
            Local user ID
            <input name="userId" defaultValue="dev" required maxLength={32} pattern={localIdPattern}
              autoCapitalize="none" spellCheck={false} aria-describedby="local-help"
              title="Use letters, numbers, underscores or hyphens." />
          </label>
          <button className="primary" type="submit">Sign in locally</button>
          <small id="local-help" className="muted">Anyone on this machine can use this test account.</small>
        </form>
      </>}
      {!user && !google && !devSignIn && <span className="muted">Sign-in isn’t configured.</span>}
    </header>
  );
}
