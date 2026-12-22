import { useEffect, useState } from "react";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useNavigation,
  useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import type { loader as viewerLoader } from "./routes/viewer";
import type { loader as notebookLoader } from "./routes/notebooks";
import "./app.css";
import { servicesMiddleware } from "./server/context";

// Builds { env, db, store, auth, artifacts } once per request for every route
// below (pages and resource routes alike); read it with `getServices(context)`.
export const middleware: Route.MiddlewareFunction[] = [servicesMiddleware];

export function Layout({ children }: { children: React.ReactNode }) {
  const viewer = useRouteLoaderData<typeof viewerLoader>("routes/viewer");
  const notebook = useRouteLoaderData<typeof notebookLoader>("routes/notebooks");
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/svg+xml" sizes="any" href={viewer?.favicon ?? notebook?.favicon ?? "/favicon.svg"} />
        <Meta />
        <Links />
      </head>
      <body>
        <NavigationProgress />
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

function NavigationProgress() {
  const pending = useNavigation().state !== "idle";
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, [pending]);

  if (!visible) return null;
  return <div className="navigation-progress" role="progressbar" aria-label="Loading page"
    aria-hidden={!pending} onAnimationEnd={() => setVisible(false)} />;
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let status = 500;
  let title = "Something went wrong";
  let details = "An unexpected error occurred. Try again in a moment.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    if (status === 404) {
      title = "Not found";
      details = "There's nothing here — it may have been removed, or it isn't shared with you.";
    } else {
      title = error.statusText || title;
      if (typeof error.data === "string" && error.data) details = error.data;
    }
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main>
      <title>{`${status} · models`}</title>
      <p className="muted">{status}</p>
      <h1>{title}</h1>
      <p>{details}</p>
      <p>
        <Link to="/">Home</Link>
      </p>
      {stack && (
        <pre>
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
