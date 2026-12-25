import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, Search, SquareTerminal } from "lucide";
import { StarButton } from "../Activity";
import { localNotebookPath, notebookPath, thumbnailPath, viewerPath } from "../lib/urls";
import { Icon } from "../notebook/Icon";
import { NotebookAvatar, notebookIcon } from "../notebook/NotebookAvatar";
import { findPreviews } from "../preview/client";
import type { Item } from "../server/library";
import { Toolbar, types } from "./Toolbar";

function target(item: Item) {
  if (item.kind === "file") return "/library/files#file-" + item.id;
  return item.draft ? notebookPath(item.id) : viewerPath(item);
}

function Art({ item }: { item: Item }) {
  if (item.thumbnail) return <img className="cover-photo" src={thumbnailPath(item.id, item.thumbnail)} alt="" />;
  if (item.kind === "notebook" || item.kind === "artifact") {
    return <NotebookAvatar icon={item.icon ?? notebookIcon(item.id)} size={78} />;
  }
  return <Icon shape={types[item.kind]} />;
}

function Card({ item, signedIn, compact = false }: { item: Item; signedIn: boolean; compact?: boolean }) {
  return <article className={"content-item" + (compact ? " compact" : "")} data-kind={item.kind}>
    <Link to={target(item)} prefetch={item.visibility === "public" ? "intent" : "none"}>
      <div className="cover"><Art item={item} /></div>
      <div className="card-copy">
        <div className="byline"><Icon shape={types[item.kind]} /><span>{item.kind}</span>
          {compact ? item.draft ? " · Working copy" : item.visibility && " · " + item.visibility
            : item.owned ? "· You" : item.author && "· " + item.author}
        </div>
        <h3>{item.title}</h3>
        {!compact && <p>{item.description}</p>}
      </div>
    </Link>
    {signedIn && <StarButton id={item.id} saved={!!item.starred} title={item.title} />}
  </article>;
}

function Recent({ items }: { items: Item[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const [atStart, setStart] = useState(true);
  const [atEnd, setEnd] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [previews, setPreviews] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState("");
  async function find() {
    setFinding(true);
    setNote("");
    try {
      const found = await findPreviews();
      setPreviews(found);
      setNote(found.length ? found.length + " running on this computer" : "No local notebooks are running");
    } catch (e) {
      setPreviews([]);
      setNote((e as Error).message);
    } finally { setFinding(false); }
  }
  function scroll(direction: number) {
    const list = strip.current!;
    list.scrollBy({ left: direction * list.clientWidth * .85, behavior: "smooth" });
  }
  function measure(list: HTMLDivElement) {
    setStart(list.scrollLeft <= 1);
    setEnd(list.scrollLeft + list.clientWidth >= list.scrollWidth - 1);
    setOverflow(list.scrollWidth > list.clientWidth + 1);
  }
  useEffect(() => {
    const node = strip.current!;
    const observer = new ResizeObserver(() => measure(node));
    observer.observe(node);
    return () => observer.disconnect();
  }, [items.length, previews.length]);
  return <section className="recent" aria-label="Your recent work">
    <div className="browse-heading"><h2>Your recent work</h2>
      {overflow && <div className="stepper">
        <button aria-label="Previous recent work" disabled={atStart} onClick={() => scroll(-1)}><Icon shape={ChevronLeft} /></button>
        <button aria-label="Next recent work" disabled={atEnd} onClick={() => scroll(1)}><Icon shape={ChevronRight} /></button>
      </div>}
    </div>
    <div className="recent-strip" onScroll={e => measure(e.currentTarget)} ref={strip}>
      <button type="button" className="content-item compact find-previews" disabled={finding} onClick={find}>
        <span className="cover"><Icon shape={SquareTerminal} /></span>
        <span className="find-copy"><strong>{finding ? "Looking for notebooks…" : "Find local notebooks"}</strong>
          <span role="status">{note || "Notebooks served from this computer"}</span></span>
      </button>
      {previews.map(path => <article key={path} className="content-item compact" data-kind="preview">
        <Link to={localNotebookPath(path)} prefetch="none">
          <div className="cover"><Icon shape={SquareTerminal} /></div>
          <div className="card-copy">
            <div className="byline"><Icon shape={SquareTerminal} /><span>Local notebook</span></div>
            <h3>{path.slice("/preview/".length, -13).replaceAll("-", " ")}</h3>
          </div>
        </Link>
      </article>)}
      {items.map(item => <Card key={item.id} item={item} signedIn compact />)}
    </div>
  </section>;
}

function NotebookRow({ item, releases }: { item: Item; releases: Item[] }) {
  return <article className="book-row">
    <Link className="book-title" to={target(item)}>
      <Art item={item} /><h3>{item.title}</h3>
    </Link>
    <div className="outputs">
      {releases.length === 0 && <span>Draft</span>}
      {releases.map(p => <Link key={p.id} to={target(p)} title={p.visibility + " " + p.kind + " · " + p.title}>
        <Icon shape={types[p.kind]} />{p.title === item.title ? "View " + p.kind : p.title}{p.visibility !== "public" && " · " + p.visibility}
      </Link>)}
    </div>
    <time>{new Date(item.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</time>
    <StarButton id={item.id} title={item.title} saved={!!item.starred} />
  </article>;
}

export function Browse({ items, personal, signedIn }: { items: Item[]; personal: boolean; signedIn: boolean }) {
  const [params] = useSearchParams();
  const kind = params.get("type") ?? "all";
  const starred = personal && params.get("tab") === "starred";
  const books = personal && !starred;
  const [filter, setFilter] = useState(params.get("status") ?? "all");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [order, setOrder] = useState("new");
  const [limit, setLimit] = useState(24);
  useEffect(() => { setLimit(24); }, [kind, query, filter, order, starred]);
  const outputs = new Map<string, Item[]>();
  for (const item of items) {
    if (!item.notebookId) continue;
    const list = outputs.get(item.notebookId) ?? [];
    list.push(item);
    outputs.set(item.notebookId, list);
  }
  function matches(item: Item) {
    const text = [item.title, item.description, item.id, item.author].join(" ").toLowerCase();
    return text.includes(query.trim().toLowerCase());
  }
  const selected = items.filter(item => kind === "all" || item.kind === kind);
  const recent = selected.filter(i => i.owned && i.kind !== "file" && (i.viewed || i.starred))
    .sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || b.viewed - a.viewed || b.starred - a.starred);
  const results = selected.filter(item => {
    if (starred) return item.starred && matches(item);
    if (!personal) return item.visibility === "public" && matches(item);
    if (item.localRelease) return matches(item) && (filter === "all" || filter === "published" || filter === item.kind);
    if (!item.draft) return false;
    const releases = outputs.get(item.id) ?? [];
    if (!matches(item) && !releases.some(matches)) return false;
    const shared = releases.filter(p => p.visibility !== "private");
    if (filter === "published") return !!shared.length;
    if (filter === "unpublished") return !shared.length;
    return filter === "all" || shared.some(p => p.kind === filter);
  }).sort((a, b) => order === "title" ? a.title.localeCompare(b.title)
    : order === "view" ? b.viewed - a.viewed : starred ? b.starred - a.starred : b.date - a.date);
  return <>
    <Toolbar personal={personal} signedIn={signedIn} />
    {personal && !signedIn ? <p className="empty-list">Sign in to see your notebooks, stars and files.</p> : <>
      {!personal && recent.length > 0 && <Recent key={kind} items={recent} />}
      <section className="content-list">
        <div className="browse-heading">
          <h1>{starred ? "Starred" : books ? "My notebooks" : "All public content"}</h1>
          <div className="browse-tools">
            <label><Icon shape={Search} /><input aria-label="Search" type="search" placeholder="Search"
              value={query} onChange={e => setQuery(e.target.value)} /></label>
            {books && <select aria-label="Publication status" value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">All statuses</option><option value="published">Published</option>
              <option value="unpublished">Unpublished</option>
              <option value="dataset">Has published dataset</option>
              <option value="artifact">Has published artifact</option>
              <option value="notebook">Has published notebook</option>
            </select>}
            <select aria-label="Sort by" value={order} onChange={e => setOrder(e.target.value)}>
              <option value="new">{books ? "Last updated" : starred ? "Last starred" : "Newest"}</option>
              {books && <option value="view">Last viewed</option>}<option value="title">Title A–Z</option>
            </select>
          </div>
        </div>
        <div className={books ? "book-list" : "content-grid"}>
          {results.slice(0, limit).map(item => books ? <NotebookRow key={item.id} item={item} releases={item.localRelease ? [item] : outputs.get(item.id) ?? []} />
            : <Card key={item.id} item={item} signedIn={signedIn} />)}
        </div>
        {results.length > limit && <div className="pagination"><button onClick={() => setLimit(limit + 24)}>Show more</button></div>}
        {!results.length && <p className="empty-list muted">{query || (books && filter !== "all") ? "No matches. Try a different search or filter."
          : starred ? "Star a notebook, artifact, dataset or file to save it here."
          : books ? "Choose Create to start your first notebook." : "No public content of this type yet."}</p>}
      </section>
    </>}
  </>;
}
