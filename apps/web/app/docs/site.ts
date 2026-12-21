import { Marked, type Token } from "marked";

// Builds the public docs site from every Markdown file under repo-root `docs/`.
// docs/README.md is the overview; a folder's README.md is that folder's page.
// Each page has one source, served verbatim at `.md` apart from link
// rewriting, and rendered to HTML for the browser.

export const repoUrl = "https://github.com/adriancasares/models";
const branch = "main";

export type Heading = { depth: number; text: string; id: string };
/** A page in the sidebar tree. Folders without a README have no href. */
export type TreeNode = { title: string; href?: string; children: TreeNode[] };
export type DocPage = {
  slug: string; // "" for the index
  file: string; // repo path, e.g. docs/data-availability.md or docs/guides/README.md
  title: string;
  markdown: string;
  html: string;
  headings: Heading[];
  backlinks: { slug: string; title: string }[];
};
export type DocsSite = { pages: Map<string, DocPage>; tree: TreeNode[]; problems: string[] };

export const docPath = (slug: string, format?: "markdown") =>
  "/docs" + (slug ? "/" + slug : "") + (format ? ".md" : "");

/** GitHub-compatible heading slugs, so anchors work in both places. */
export function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  };
}

/** Resolve a link written in docs/<from>.md, as GitHub would read it. */
function resolveRepoPath(from: string, target: string) {
  const parts = from.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

const external = /^[a-z][a-z\d+.-]*:|^\/\/|^\/|^#/i;

/** docs/guides/README.md → "guides"; docs/a.md → "a"; anything else → undefined. */
function slugOf(repoPath: string) {
  const path = /^docs\/(.+)\.md$/.exec(repoPath)?.[1];
  return path === undefined ? undefined : path.replace(/(^|\/)README$/, "");
}

/** Rewrite one link target from a repo-relative path to a site URL. */
export function rewriteHref(href: string, file: string, pages: Set<string>, onMissing?: (path: string) => void) {
  if (external.test(href)) return href;
  const hash = href.indexOf("#");
  const path = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? "" : href.slice(hash);
  const repoPath = resolveRepoPath(file, decodeURI(path));
  const slug = slugOf(repoPath);
  if (slug !== undefined) {
    if (pages.has(slug)) return docPath(slug, "markdown") + fragment;
    onMissing?.(repoPath);
  }
  return `${repoUrl}/blob/${branch}/${encodeURI(repoPath)}${fragment}`;
}

/** Apply `rewrite` to inline link targets outside code. */
export function rewriteLinks(source: string, rewrite: (href: string) => string) {
  // Fenced blocks and inline code are copied unchanged.
  return source.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$)/m).map((chunk, i) =>
    i % 2 ? chunk : chunk.split(/(`+[^`]*`+)/).map((text, j) =>
      j % 2 ? text : text.replace(/\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(\s+"[^"]*")?\s*\)/g,
        (_, bracketed: string | undefined, bare: string | undefined, title = "") => {
          const href = rewrite(bracketed ?? bare!);
          return `](${/\s/.test(href) ? `<${href}>` : href}${title})`;
        })).join("")).join("");
}

// Every public page has a Markdown twin at <path>.md; HTML links to the page.
const htmlHref = (href: string) => href.replace(/^(\/[^#?]*?)\.md(?=$|[#?])/, (_, path: string) => path || "/");

function plainText(tokens: Token[] | undefined): string {
  return (tokens ?? []).map(token => "tokens" in token && token.tokens ? plainText(token.tokens)
    : token.type === "codespan" || token.type === "text" || token.type === "escape" ? token.text : "").join("");
}

function render(markdown: string) {
  const headings: Heading[] = [];
  const links: string[] = [];
  const slug = slugger();
  const marked = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type === "link") {
        links.push(token.href);
        token.href = htmlHref(token.href);
      }
    },
    renderer: {
      heading({ tokens, depth }) {
        const text = plainText(tokens);
        const id = slug(text);
        headings.push({ depth, text, id });
        const inner = this.parser.parseInline(tokens);
        return depth === 1 ? `<h1 id="${id}">${inner}</h1>\n`
          : `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link to this section">#</a>${inner}</h${depth}>\n`;
      },
    },
  });
  // Wide tables scroll inside their own box on narrow screens.
  const html = marked.parse(markdown, { async: false })
    .replace(/<table>/g, '<div class="table-scroll" tabindex="0"><table>').replace(/<\/table>/g, "</table></div>");
  return { html, headings, links };
}

const folderTitle = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/[-_]/g, " ");

/** Nest pages by folder, each level sorted by title. */
function treeOf(pages: Map<string, DocPage>): TreeNode[] {
  type Folder = TreeNode & { folders: Map<string, Folder> };
  const root: Folder = { title: "", children: [], folders: new Map() };
  const folder = (parts: string[]) => parts.reduce((parent, name, i) => {
    let child = parent.folders.get(name);
    if (!child) {
      const slug = parts.slice(0, i + 1).join("/");
      const page = pages.get(slug);
      child = { title: page?.title ?? folderTitle(name), href: page && docPath(slug), children: [], folders: new Map() };
      parent.folders.set(name, child);
      parent.children.push(child);
    }
    return child;
  }, root);
  for (const page of pages.values()) {
    if (!page.slug) continue;
    const parts = page.slug.split("/");
    if (page.file.endsWith("/README.md")) folder(parts); // The folder itself.
    else folder(parts.slice(0, -1)).children.push({ title: page.title, href: docPath(page.slug), children: [] });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] => nodes
    .map(({ title, href, children }) => ({ title, href, children: sort(children) }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return sort(root.children);
}

/** `files` maps paths under docs/ (README.md, guides/setup.md) to their contents. */
export function buildDocs(files: Record<string, string>): DocsSite {
  const problems: string[] = [];
  const sources = new Map<string, { file: string; text: string }>();
  for (const [path, text] of Object.entries(files)) {
    const file = "docs/" + path;
    sources.set(slugOf(file)!, { file, text });
  }
  if (!sources.has("")) problems.push("docs/README.md is missing");
  const slugs = new Set(sources.keys());

  const pages = new Map<string, DocPage>();
  const outgoing = new Map<string, Set<string>>();
  for (const [slug, { file, text }] of sources) {
    const markdown = rewriteLinks(text, href => rewriteHref(href, file, slugs, path => problems.push(`${file} links to missing ${path}`)));
    const { html, headings, links } = render(markdown);
    const targets = new Set(links.flatMap(href => {
      const target = /^\/docs(?:\/([^#?]+?))?\.md(?:$|[#?])/.exec(href);
      return target ? [target[1] ?? ""] : [];
    }));
    targets.delete(slug);
    outgoing.set(slug, targets);
    const title = headings.find(h => h.depth === 1)?.text ?? (slug ? folderTitle(slug.split("/").pop()!) : "Docs");
    pages.set(slug, { slug, file, title, markdown, html, headings, backlinks: [] });
  }

  // Check in-site anchors now that every page's headings are known.
  for (const page of pages.values()) {
    for (const match of page.markdown.matchAll(/\]\((\/docs(?:\/[^#)\s]+)?\.md)#([^)\s]+)\)/g)) {
      const slug = match[1].replace(/^\/docs\/?/, "").replace(/\.md$/, "");
      if (pages.has(slug) && !pages.get(slug)?.headings.some(h => h.id === match[2])) problems.push(`${page.file} links to missing anchor ${match[1]}#${match[2]}`);
    }
  }

  for (const [from, targets] of outgoing) {
    if (!from) continue; // The overview links everywhere; that says nothing.
    for (const to of targets) pages.get(to)?.backlinks.push({ slug: from, title: pages.get(from)!.title });
  }
  for (const page of pages.values()) page.backlinks.sort((a, b) => a.title.localeCompare(b.title));
  return { pages, tree: treeOf(pages), problems };
}

export const editUrl = (page: DocPage) => `${repoUrl}/edit/${branch}/${page.file}`;
export const historyUrl = (page: DocPage) => `${repoUrl}/commits/${branch}/${page.file}`;
