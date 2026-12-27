import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, Search, SquareTerminal } from "lucide";
import { StarButton } from "../Activity";
import { localNotebookPath, viewerPath } from "../lib/urls";
import { Icon } from "../notebook/Icon";
import { findPreviews } from "../preview/client";
import type { Item } from "../server/library";
import { CardIcon, ContentPreview, types } from "./ContentPreview";
import { Toolbar } from "./Toolbar";

function Card({ item, signedIn, compact = false }: { item: Item; signedIn: boolean; compact?: boolean }) {
  return <article className={"content-item" + (compact ? " compact" : "")} data-kind={item.kind}>
    <Link to={viewerPath(item)} prefetch={item.visibility === "public" ? "intent" : "none"}>
      <div className="cover"><ContentPreview item={item} small={compact} /></div>
      <div className="card-copy">
        {!compact && <CardIcon item={item} />}
        <div className="byline"><span>{item.kind}</span>
          {compact ? item.visibility && " · " + item.visibility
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

function Row({ item }: { item: Item }) {
  return <article className="book-row">
    <Link className="book-title" to={viewerPath(item)}>
      <span className="book-mark"><ContentPreview item={item} small /></span><h3>{item.title}</h3>
    </Link>
    <div className="outputs"><span><Icon shape={types[item.kind]} />{item.kind} · {item.visibility}</span></div>
    <time>{item.date ? new Date(item.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""}</time>
    <StarButton id={item.id} title={item.title} saved={!!item.starred} />
  </article>;
}

const filters = {
  all: "Everything", shared: "Public and unlisted", private: "Private",
  notebook: "Notebooks", artifact: "Artifacts", dataset: "Datasets",
};

export function Browse({ items, personal, signedIn }: { items: Item[]; personal: boolean; signedIn: boolean }) {
  const [params] = useSearchParams();
  const kind = params.get("type") ?? "all";
  const starred = personal && params.get("tab") === "starred";
  const mine = personal && !starred;
  const [filter, setFilter] = useState(Object.hasOwn(filters, params.get("status") ?? "") ? params.get("status")! : "all");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [order, setOrder] = useState("new");
  const [limit, setLimit] = useState(24);
  useEffect(() => { setLimit(24); }, [kind, query, filter, order, starred]);
  function matches(item: Item) {
    const text = [item.title, item.description, item.id, item.author].join(" ").toLowerCase();
    return text.includes(query.trim().toLowerCase());
  }
  const selected = items.filter(item => kind === "all" || item.kind === kind);
  const recent = selected.filter(i => i.owned && (i.viewed || i.starred))
    .sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || b.viewed - a.viewed || b.starred - a.starred);
  const results = selected.filter(item => {
    if (starred) return item.starred && matches(item);
    if (!personal) return item.visibility === "public" && matches(item);
    if (!item.owned || !matches(item)) return false;
    if (filter === "shared") return item.visibility !== "private";
    return filter === "all" || filter === item.visibility || filter === item.kind;
  }).sort((a, b) => order === "title" ? a.title.localeCompare(b.title)
    : order === "view" ? b.viewed - a.viewed : starred ? b.starred - a.starred : b.date - a.date);
  return <>
    <Toolbar personal={personal} />
    {personal && !signedIn ? <p className="empty-list">Sign in to see your publications and stars.</p> : <>
      {!personal && recent.length > 0 && <Recent key={kind} items={recent} />}
      <section className="content-list">
        <div className="browse-heading">
          <h1>{starred ? "Starred" : mine ? "My publications" : "All public content"}</h1>
          <div className="browse-tools">
            <label><Icon shape={Search} /><input aria-label="Search" type="search" placeholder="Search"
              value={query} onChange={e => setQuery(e.target.value)} /></label>
            {mine && <select aria-label="Filter publications" value={filter} onChange={e => setFilter(e.target.value)}>
              {Object.entries(filters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>}
            <select aria-label="Sort by" value={order} onChange={e => setOrder(e.target.value)}>
              <option value="new">{mine ? "Last updated" : starred ? "Last starred" : "Newest"}</option>
              {mine && <option value="view">Last viewed</option>}<option value="title">Title A–Z</option>
            </select>
          </div>
        </div>
        <div className={mine ? "book-list" : "content-grid"}>
          {results.slice(0, limit).map(item => mine ? <Row key={item.id} item={item} />
            : <Card key={item.id} item={item} signedIn={signedIn} />)}
        </div>
        {results.length > limit && <div className="pagination"><button onClick={() => setLimit(limit + 24)}>Show more</button></div>}
        {!results.length && <p className="empty-list muted">{query || (mine && filter !== "all") ? "No matches. Try a different search or filter."
          : starred ? "Star a notebook, artifact or dataset to save it here."
          : mine ? <>Nothing published yet. Run <code>votermodels open</code> in a notebook project, then choose Publish.</> : "No public content of this type yet."}</p>}
      </section>
    </>}
  </>;
}
