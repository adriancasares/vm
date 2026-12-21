import { Marked, type Token, type Tokens } from "marked";

// Builds the public docs site from repo-root `docs/*.md`. A page is published
// only if `docs/README.md` links to it, so design notes stay repo-only until
// someone lists them. Each page has one source, served verbatim at `.md`
// apart from link rewriting, and rendered to HTML for the browser.

export const repoUrl = "https://github.com/adriancasares/models";
const branch = "main";

export type Heading = { depth: number; text: string; id: string };
export type NavGroup = { title: string; items: { title: string; href: string }[] };
export type DocPage = {
  slug: string; // "" for the index
  file: string; // repo path, e.g. docs/data-availability.md
  title: string;
  markdown: string;
  html: string;
  headings: Heading[];
  backlinks: { slug: string; title: string }[];
};
export type DocsSite = { pages: Map<string, DocPage>; nav: NavGroup[]; problems: string[] };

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

/** Rewrite one link target from a repo-relative path to a site URL. */
export function rewriteHref(href: string, file: string, published: Set<string>, onMissing?: (path: string) => void) {
  if (external.test(href)) return href;
  const hash = href.indexOf("#");
  const path = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? "" : href.slice(hash);
  const repoPath = resolveRepoPath(file, decodeURI(path));
  const doc = /^docs\/([^/]+)\.md$/.exec(repoPath)?.[1];
  if (doc !== undefined) {
    const slug = doc === "README" ? "" : doc;
    if (published.has(slug)) return docPath(slug, "markdown") + fragment;
  }
  onMissing?.(repoPath);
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

function navFrom(markdown: string): NavGroup[] {
  const groups: NavGroup[] = [];
  let group: NavGroup | undefined;
  const items = (tokens: Token[] | undefined): NavGroup["items"] => (tokens ?? []).flatMap(token =>
    token.type === "link" ? [{ title: plainText((token as Tokens.Link).tokens), href: htmlHref(token.href) }]
      : "tokens" in token ? items(token.tokens) : []);
  for (const token of new Marked().lexer(markdown)) {
    if (token.type === "heading" && token.depth === 2) groups.push(group = { title: plainText(token.tokens), items: [] });
    else if (token.type === "list" && group) {
      for (const item of (token as Tokens.List).items) group.items.push(...items(item.tokens).slice(0, 1));
    }
  }
  return groups.filter(g => g.items.length);
}

/** `files` maps repo paths (docs/name.md) to their contents. */
export function buildDocs(files: Record<string, string>): DocsSite {
  const problems: string[] = [];
  const bySlug = new Map(Object.entries(files).map(([file, text]) => {
    const name = file.replace(/^.*\//, "").replace(/\.md$/, "");
    return [name === "README" ? "" : name, { file: "docs/" + name + ".md", text }];
  }));
  const index = bySlug.get("");
  if (!index) return { pages: new Map(), nav: [], problems: ["docs/README.md is missing"] };

  // Publish the index and every doc it links to.
  const published = new Set([""]);
  rewriteLinks(index.text, href => {
    const doc = /^docs\/([^/]+)\.md$/.exec(resolveRepoPath(index.file, href.split("#")[0]))?.[1];
    if (doc && !external.test(href) && bySlug.has(doc)) published.add(doc === "README" ? "" : doc);
    return href;
  });

  const pages = new Map<string, DocPage>();
  const outgoing = new Map<string, Set<string>>();
  for (const slug of published) {
    const { file, text } = bySlug.get(slug)!;
    const markdown = rewriteLinks(text, href => rewriteHref(href, file, published, path => {
      if (path.startsWith("docs/") && path.endsWith(".md")) problems.push(`${file} links to unpublished ${path}`);
    }));
    const { html, headings, links } = render(markdown);
    const targets = new Set(links.flatMap(href => {
      const target = /^\/docs(?:\/([^#?.]+))?\.md(?:$|[#?])/.exec(href);
      return target ? [target[1] ?? ""] : [];
    }));
    targets.delete(slug);
    outgoing.set(slug, targets);
    const title = headings.find(h => h.depth === 1)?.text ?? (slug || "Docs");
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
    if (!from) continue; // Every page is linked from the index; that says nothing.
    for (const to of targets) pages.get(to)?.backlinks.push({ slug: from, title: pages.get(from)!.title });
  }
  return { pages, nav: navFrom(pages.get("")!.markdown), problems };
}

export const editUrl = (page: DocPage) => `${repoUrl}/edit/${branch}/${page.file}`;
export const historyUrl = (page: DocPage) => `${repoUrl}/commits/${branch}/${page.file}`;
