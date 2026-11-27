import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
import { servicesMiddleware } from "./server/context";

// Builds { env, db, store, auth, artifacts } once per request for every route
// below (pages and resource routes alike); read it with `getServices(context)`.
export const middleware: Route.MiddlewareFunction[] = [servicesMiddleware];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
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
        <a href="/">Home</a>
      </p>
      {stack && (
        <pre>
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
