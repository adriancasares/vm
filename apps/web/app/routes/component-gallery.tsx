import { useLayoutEffect, useRef, useState } from "react";
import { useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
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
import { ExampleCard } from "../gallery/ExampleCard";
import "./component-gallery.css";

const groups = ["All", ...new Set(examples.map(item => item.group))];

export const headers = () => ({ "Cache-Control": "private, no-store" });

// Selecting a component changes only the local workspace.
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.search !== nextUrl.search) return false;
  return defaultShouldRevalidate;
}

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const services = getServices(context);
  const account = libraryAccount(services.env, await getCaller(request, services));
  const frame = sandboxFrameUrl(services);
  return { account, origin: url.origin, frameSrc: frame && previewFrameUrl(frame, true) };
}

export default function ComponentGallery({ loaderData }: Route.ComponentProps) {
  const { account, origin, frameSrc } = loaderData;
  const [params, navigate] = useSearchParams();
  const selected = examples.find(item => item.name === params.get("component"));
  const active = frameSrc ? selected : undefined;
  const [tabs, setTabs] = useState<string[]>(active ? [active.name] : []);
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const selectedTab = useRef<HTMLSpanElement>(null);
  const grid = useRef<HTMLDivElement>(null);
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

  function matches(item: typeof examples[number]) {
    return (group === "All" || item.group === group) &&
      (item.name + " " + item.description).toLowerCase().includes(query.trim().toLowerCase());
  }

  function select(name?: string) {
    if (name && !tabs.includes(name)) setTabs([...tabs, name]);
    navigate(name ? { component: name } : {}, { replace: true, preventScrollReset: true });
  }

  function closeTab(name: string) {
    const remaining = tabs.filter(tab => tab !== name);
    setTabs(remaining);
    if (name === active?.name) select(remaining[tabs.indexOf(name)] ?? remaining.at(-1));
  }

  // Reflowing the grid or changing tabs can move the selected example offscreen.
  useLayoutEffect(() => {
    selectedTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    grid.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return <main className="library component-gallery" data-split={!!active}>
    <title>Component gallery · Models</title>
    <link rel="alternate" type="text/markdown"
      href={"/docs/component-gallery.md" + (selected ? "?component=" + selected.name : "")} />
    <LibraryHeader {...account} />
    <div className="dataset-heading">
      <div className="section-heading"><h1>Component gallery</h1></div>
      <p className="muted">{frameSrc
        ? "Try a component, then select its settings button to adjust parameters or edit code."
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
    <div className="component-workspace">
      <ShapeSourceContext.Provider value={shapes}>
        <MapRendererContext.Provider value="svg">
          <div className="component-grid" ref={grid}>
            {examples.map(example => <ExampleCard key={example.name} example={example}
              hidden={!matches(example) && active !== example} active={active === example}
              pane={pane} frameSrc={frameSrc} onEdit={() => select(active === example ? undefined : example.name)} />)}
            {!active && !examples.some(matches) && <div className="empty-list">
              <p role="status">No matching components</p>
              <button onClick={() => { setGroup("All"); setQuery(""); }}>Clear filters</button>
            </div>}
          </div>
        </MapRendererContext.Provider>
      </ShapeSourceContext.Provider>
      {active && <aside className="component-editor" aria-label="Code editor">
        <div className="component-tabs">
          <nav aria-label="Component tabs">
            {tabs.map(name => <span key={name} ref={active.name === name ? selectedTab : undefined}>
              <button aria-current={active.name === name ? "true" : undefined}
                onClick={() => select(name)}>{name}.tsx</button>
              {tabs.length > 1 && <button aria-label={"Close " + name} onClick={() => closeTab(name)}>×</button>}
            </span>)}
          </nav>
          <button aria-label="Close editor" onClick={() => select()}>×</button>
        </div>
        <div className="component-pane" ref={setPane} />
      </aside>}
    </div>
  </main>;
}
