import { data, Link, NavLink, useNavigate } from "react-router";
import { LibraryHeader } from "../LibraryHeader";
import { docPath, editUrl, historyUrl, type TreeNode } from "../docs/site";
import { docsSite } from "../docs/content";
import { wantsMarkdown } from "../server/markdown-viewer";
import { getServices } from "../server/context";
import { markdown } from "../server/markdown";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/docs";
import "./docs.css";

// Serves /docs, /docs.md and /docs/<page>[.md] from repo-root docs/**/*.md.
// Static routes such as /docs/component-gallery take precedence over the splat.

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
    return markdown(request, page.markdown, { headers: { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "all" } });
  },
];

// The header shows who is signed in, so the HTML is per-viewer.
export const headers = () => ({ "Cache-Control": "private, no-store", Vary: "Accept" });

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { pages, tree } = docsSite();
  const page = pages.get(pageSlug(params).slug);
  if (!page) throw data("Not found", { status: 404 });
  const s = getServices(context);
  const { markdown: _, ...rest } = page;
  return {
    account: libraryAccount(s.env, await getCaller(request, s)),
    page: { ...rest, edit: editUrl(page), history: historyUrl(page) },
    tree,
    overview: pages.get("")?.title ?? "Overview",
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found · Models docs" }];
  const { page } = loaderData;
  return [
    { title: page.slug ? `${page.title} · Models docs` : "Docs · Models" },
    { tagName: "link", rel: "alternate", type: "text/markdown", href: docPath(page.slug, "markdown") },
  ];
}

function Tree({ nodes }: { nodes: TreeNode[] }) {
  return <ul>{nodes.map(node => <li key={node.href ?? node.title}>
    {node.href ? <NavLink to={node.href} end>{node.title}</NavLink> : <span className="docs-folder">{node.title}</span>}
    {node.children.length > 0 && <Tree nodes={node.children} />}
  </li>)}</ul>;
}

export default function Docs({ loaderData: { account, page, tree, overview } }: Route.ComponentProps) {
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
  return <main className="library docs">
    <LibraryHeader {...account} />
    <div className="docs-layout">
      <nav className="docs-nav" aria-label="Docs">
        <NavLink to="/docs" end>{overview}</NavLink>
        <a href="/skill.md" type="text/markdown">Agent skill (Markdown)</a>
        <Tree nodes={tree} />
      </nav>

      <div className="docs-page">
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
      </div>

      {toc.length > 1 && <nav className="docs-toc" aria-label="On this page">
        <h2>On this page</h2>
        <ul>{toc.map(h => <li key={h.id} className={h.depth === 3 ? "sub" : undefined}>
          <a href={"#" + h.id}>{h.text}</a>
        </li>)}</ul>
      </nav>}
    </div>
  </main>;
}
