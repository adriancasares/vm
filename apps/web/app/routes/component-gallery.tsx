import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { createShapeSource, MapRendererContext, ShapeSourceContext } from "@models/map";
import national from "../../../components/public/geo/shapes/national.topojson?url";
import districts from "../../../components/public/geo/shapes/cd.topojson?url";
import { examples } from "../gallery/catalog";
import { LibraryHeader } from "../LibraryHeader";
import { previewFrameUrl } from "../lib/urls";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller, libraryAccount } from "../server/session";
import type { Route } from "./+types/component-gallery";
import "../editor/editor.css";
import "./component-gallery.css";

const Editor = lazy(async () => ({ default: (await import("../editor/Editor")).Editor }));
const groups = ["All", ...new Set(examples.map(item => item.group))];

export const headers = () => ({ "Cache-Control": "private, no-store" });

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const services = getServices(context);
  const account = libraryAccount(services.env, await getCaller(request, services));
  const frame = sandboxFrameUrl(services);
  return { account, origin: url.origin, frameSrc: frame && previewFrameUrl(frame, true) };
}

export default function ComponentGallery({ loaderData }: Route.ComponentProps) {
  const { account, origin, frameSrc } = loaderData;
  const [params, navigate] = useSearchParams();
  const active = examples.find(item => item.name === params.get("component"));
  const [tabs, setTabs] = useState<string[]>(active ? [active.name] : []);
  const drafts = useRef(new Map<string, string>());
  const update = useCallback((text: string) => {
    if (active) drafts.current.set(active.name, text);
  }, [active]);
  const [group, setGroup] = useState("All");
  const [query, setQuery] = useState("");
  const [shapes] = useState(() => createShapeSource({
    baseUrl: origin,
    files: {
      national: {
        state: { file: national, object: "states" },
        county: { file: national, object: "counties" },
        cd: { file: districts, object: "cds" },
      },
      detail: {},
    },
  }));

  useEffect(() => {
    if (active) setTabs(open => open.includes(active.name) ? open : [...open, active.name]);
  }, [active]);

  function close(name: string) {
    const rest = tabs.filter(tab => tab !== name);
    setTabs(rest);
    if (name === active?.name) {
      const next = rest[tabs.indexOf(name)] ?? rest.at(-1);
      navigate(next ? { component: next } : {}, { replace: true });
    }
  }

  const navigation = <nav className="component-tabs" aria-label="Component tabs">
    <Link to="." aria-current={!active ? "page" : undefined}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z" />
      </svg>
      Gallery
    </Link>
    <div>
      {tabs.map(name => <span key={name} ref={element => {
        if (element && name === active?.name) element.scrollIntoView({ block: "nearest", inline: "nearest" });
      }}>
        <Link to={"?component=" + name} aria-current={name === active?.name ? "page" : undefined}>{name}</Link>
        <button aria-label={"Close " + name} onClick={() => close(name)}>×</button>
      </span>)}
    </div>
  </nav>;

  if (active && frameSrc) return <div className="component-workspace">
    <title>{active.name + " · Components · Models"}</title>
    <Suspense fallback={<div className="empty">Loading editor…</div>}>
      <Editor key={active.name} entry={active.name + ".tsx"} heading={navigation}
        initialSource={drafts.current.get(active.name) ?? active.source} resetSource={active.source}
        onChange={update} frameSrc={frameSrc} sourceStatus="Edits last until refresh"
        previewInfo={active.name} />
    </Suspense>
  </div>;

  const matches = examples.filter(item => (group === "All" || item.group === group) &&
    (item.name + " " + item.description).toLowerCase().includes(query.trim().toLowerCase()));

  return <main className="library component-gallery">
    <title>Component gallery · Models</title>
    <LibraryHeader {...account} />
    {tabs.length > 0 && navigation}
    <div className="dataset-heading">
      <div className="section-heading"><h1>Component gallery</h1></div>
      <p className="muted">{frameSrc
        ? "Open an example to edit its code and see the preview side by side."
        : "Live editing is unavailable until the preview sandbox is configured."}</p>
    </div>
    <div className="component-filters">
      <div className="row" role="group" aria-label="Filter components">
        {groups.map(label => <button key={label} aria-pressed={label === group}
          onClick={() => setGroup(label)}>{label}</button>)}
      </div>
      <input type="search" aria-label="Search components" placeholder="Search components"
        value={query} onChange={event => setQuery(event.target.value)} />
    </div>
    <ShapeSourceContext.Provider value={shapes}>
      <MapRendererContext.Provider value="svg">
        <div className="component-grid">
          {matches.map(({ name, description, Preview, group }) => <article key={name}
            className="component-card" data-open={tabs.includes(name)}>
            <div className="component-sample" inert>
              <div><Preview /></div>
            </div>
            <div className="component-caption">
              <h2>{frameSrc ? <Link to={"?component=" + name}>{name}</Link> : name}</h2>
              <span>{group}</span>
              <p className="muted">{description}</p>
            </div>
          </article>)}
        </div>
      </MapRendererContext.Provider>
    </ShapeSourceContext.Provider>
    {!matches.length && <div className="empty-list">
      <p role="status">No matching components</p>
      <button onClick={() => { setGroup("All"); setQuery(""); }}>Clear filters</button>
    </div>}
  </main>;
}
