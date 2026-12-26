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

export function AccountControls({ user, devSignIn, google, viewer }: ReturnType<typeof libraryAccount> & { viewer?: string }) {
  const { pathname, search } = useLocation();
  const destination = viewer ? <input type="hidden" name="viewer" value={viewer} />
    : pathname.startsWith("/notebook/local/") && <input type="hidden" name="preview" value={pathname + search} />;
  return <>
    {user && <Account name={user.name} />}
    {google && (
      <Form method="post" action="/?index" reloadDocument>
        {destination}
        <button className="primary" name="intent" value="google">Sign in with Google</button>
      </Form>
    )}
    {devSignIn && <>
      <button popoverTarget="local-login">Sign in</button>
      <form id="local-login" popover="auto" className="account-panel local-login" method="post" action="/api/dev/sign-in">
        {destination}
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
  </>;
}

export function ViewerLogo() {
  return <Link prefetch="intent" className="viewer-logo" to="/" aria-label="Models">
    <img src="/favicon.svg" width="26" height="26" alt="" />
  </Link>;
}

function Wordmark() {
  return <Link prefetch="intent" className="wordmark" to="/" aria-label="Models">
    <img src="/favicon.svg" width="30" height="30" alt="" />
    Models
  </Link>;
}

export function LibraryHeader({ children, ...account }: React.PropsWithChildren<ReturnType<typeof libraryAccount>>) {
  const { pathname } = useLocation();
  const inLibrary = /^\/(library|files|notebook)(\/|$)/.test(pathname);
  return (
    <header className="masthead">
      <Wordmark />
      <nav aria-label="Main">
        <NavLink prefetch="intent" to="/" end>Explore</NavLink>
        <Link prefetch="intent" to="/library" aria-current={inLibrary ? "page" : undefined}>My Library</Link>
        <NavLink prefetch="intent" to="/docs">Docs</NavLink>
      </nav>
      <div className="masthead-actions">
        <AccountControls {...account} />
        {children}
      </div>
    </header>
  );
}
