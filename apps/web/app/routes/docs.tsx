import { data, Link, NavLink, useNavigate } from "react-router";
import { docPath, editUrl, historyUrl } from "../docs/site";
import { docsSite } from "../docs/content";
import { wantsMarkdown } from "../server/agent-viewer";
import { markdown } from "../server/markdown";
import type { Route } from "./+types/docs";
import "./docs.css";

// Serves /docs, /docs.md and /docs/<page>[.md] from repo-root docs/*.md.
// Static routes such as /docs/agents take precedence over the splat.

const cache = { "Cache-Control": "public, max-age=300" };

function pageSlug(params: Route.LoaderArgs["params"]) {
  const path = params["*"] ?? "";
  return { slug: path.replace(/\.md$/, "").replace(/\/$/, ""), suffix: path.endsWith(".md") };
}

export const middleware: Route.MiddlewareFunction[] = [
  ({ request, params }) => {
    if (request.method !== "GET" && request.method !== "HEAD") return;
    const url = new URL(request.url);
    if (url.pathname.endsWith(".data")) return;
    const { slug, suffix } = pageSlug(params);
    if (!suffix && url.pathname !== "/docs.md" && !wantsMarkdown(request.headers.get("Accept"))) return;
    const page = docsSite().pages.get(slug);
    if (!page) return markdown(request, `Page not found. [All docs](${docPath("", "markdown")})\n`, { status: 404 });
    return markdown(request, page.markdown, { headers: { ...cache, "X-Robots-Tag": "all" } });
  },
];

export const headers = () => ({ ...cache, Vary: "Accept" });

export function loader({ params }: Route.LoaderArgs) {
  const { pages, nav } = docsSite();
  const page = pages.get(pageSlug(params).slug);
  if (!page) throw data("Not found", { status: 404 });
  const { markdown: _, ...rest } = page;
  return { page: { ...rest, edit: editUrl(page), history: historyUrl(page) }, nav };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found · Models docs" }];
  const { page } = loaderData;
  return [
    { title: page.slug ? `${page.title} · Models docs` : "Models docs" },
    { tagName: "link", rel: "alternate", type: "text/markdown", href: docPath(page.slug, "markdown") },
  ];
}

export default function Docs({ loaderData: { page, nav } }: Route.ComponentProps) {
  const toc = page.headings.filter(h => h.depth === 2 || h.depth === 3);
  const navigate = useNavigate();
  // Keep in-site links from rendered Markdown on client-side navigation.
  function follow(event: React.MouseEvent) {
    const link = (event.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!href?.startsWith("/") || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void navigate(href);
  }
  return <div className="docs">
    <aside className="docs-nav">
      <Link className="docs-home" to="/">Models</Link>
      <nav aria-label="Docs">
        <NavLink to="/docs" end>Overview</NavLink>
        {nav.map(group => <section key={group.title}>
          <h2>{group.title}</h2>
          <ul>{group.items.map(item => <li key={item.href}>
            <NavLink to={item.href} end>{item.title}</NavLink>
          </li>)}</ul>
        </section>)}
      </nav>
    </aside>

    <main className="docs-page">
      {page.slug && <p className="docs-crumbs"><Link to="/docs">Docs</Link> / {page.title}</p>}
      <article onClick={follow} dangerouslySetInnerHTML={{ __html: page.html }} />
      {page.backlinks.length > 0 && <section className="docs-backlinks">
        <h2>Linked from</h2>
        <ul>{page.backlinks.map(link => <li key={link.slug}><Link to={docPath(link.slug)}>{link.title}</Link></li>)}</ul>
      </section>}
      <footer className="docs-footer">
        <a href={page.edit} rel="noopener">Edit this page</a>
        <a href={page.history} rel="noopener">History</a>
        <a href={docPath(page.slug, "markdown")} type="text/markdown">View as Markdown</a>
      </footer>
    </main>

    {toc.length > 1 && <nav className="docs-toc" aria-label="On this page">
      <h2>On this page</h2>
      <ul>{toc.map(h => <li key={h.id} className={h.depth === 3 ? "sub" : undefined}>
        <a href={"#" + h.id}>{h.text}</a>
      </li>)}</ul>
    </nav>}
  </div>;
}
