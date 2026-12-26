import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ArrowLeft, GripVertical, X, type IconNode } from "lucide";
import { Icon } from "./Icon";

export type Tab = { kind: "notebook" | "file" | "link" | "graph" | "result"; value: string; sourceBlock?: string };
export type Side = "left" | "right";
type Group = { tabs: Tab[]; active?: Tab };
type State = { left: Group; right: Group; focused: Side };

const notebook: Tab = { kind: "notebook", value: "Notebook" };
const initial: State = { left: { tabs: [notebook], active: notebook }, right: { tabs: [] }, focused: "left" };

function remove({ tabs, active }: Group, tab: Tab): Group {
  const index = tabs.indexOf(tab);
  return { tabs: tabs.filter(t => t !== tab), active: active === tab ? tabs[index - 1] ?? tabs[index + 1] : active };
}

function withoutResults({ tabs, active }: Group): Group {
  const remaining = tabs.filter(tab => tab.kind !== "result");
  return { tabs: remaining, active: active?.kind === "result" ? remaining.at(-1) : active };
}

export function useViewer(initialResult?: string) {
  const prefix = useId();
  // Only a run submitted from this mounted notebook may open the viewer on completion.
  const pendingResult = useRef<{ id: string; target?: string }>(undefined);
  const [state, set] = useState<State>(() => {
    if (!initialResult) return initial;
    const active: Tab = { kind: "result", value: initialResult };
    return { ...initial, right: { tabs: [active], active } };
  });
  const [dragging, setDragging] = useState<{ tab: Tab; from: Side }>();
  const { left, right } = state;
  const panelId = (tab: Tab) => prefix + "-" + tab.kind + "-" + encodeURIComponent(tab.value);

  function open(kind: Tab["kind"], value: string, sourceBlock?: string) {
    set(state => {
      // A file and a named output can have the same path. Reuse a moved tab wherever it lives.
      const matches = (tab: Tab) => tab.kind === kind && tab.value === value;
      const side = state.left.tabs.some(matches) ? "left" : "right";
      const { tabs } = state[side];
      const found = tabs.find(matches);
      // Several blocks can share one file. Remember which block opened it.
      const active = found && (!sourceBlock || found.sourceBlock === sourceBlock) ? found : { kind, value, sourceBlock };
      if (side === "right") {
        // Only temporary views have a Back action. Following a new result replaces the context.
        const context = kind !== "result" && tabs.find(tab => tab.kind === "result");
        return { ...state, focused: side, right: { tabs: context ? [context, active] : [active], active } };
      }
      const next = found ? tabs.map(tab => tab === found ? active : tab) : [...tabs, active];
      return { ...state, focused: side, [side]: { tabs: next, active } };
    });
  }
  function close(tab: Tab) {
    if (tab === notebook) return;
    set(state => {
      const side = state.left.tabs.includes(tab) ? "left" : "right";
      return { ...state, [side]: remove(state[side], tab) };
    });
  }
  const dismiss = useCallback(() => {
    set(state => ({ ...state, focused: "left", right: { tabs: [] } }));
  }, []);
  function move() {
    if (!dragging) return;
    const { from, tab } = dragging;
    const to = from === "left" ? "right" : "left";
    set(state => {
      if (!state[from].tabs.includes(tab)) return state;
      return { ...state, focused: to, [from]: remove(state[from], tab),
        [to]: { tabs: to === "left" ? [...state.left.tabs, tab] : [tab], active: tab } };
    });
    setDragging(undefined);
  }
  function focus(side: Side) {
    set(state => state.focused === side ? state : { ...state, focused: side });
  }
  function clearResults() {
    set(state => ({ ...state, left: withoutResults(state.left), right: withoutResults(state.right) }));
  }
  return { left, right, active: state[state.focused].active ?? left.active, panelId, open, close, focus,
    dragging, setDragging, move, dismiss, clearResults, pendingResult,
    clear: () => { pendingResult.current = undefined; set(initial); },
    openFile: (path: string, sourceBlock?: string) => open("file", path, sourceBlock),
    inspect: (key: string) => open("result", key) };
}

export type Viewer = ReturnType<typeof useViewer>;

export function DropZone({ viewer, edge }: { viewer: Viewer; edge?: boolean }) {
  const [over, setOver] = useState(false);
  return <div className="nb-drop" data-edge={edge || undefined} data-over={over || undefined}
    onDragOver={event => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setOver(true);
    }}
    onDragLeave={() => setOver(false)}
    onDrop={event => { event.preventDefault(); viewer.move(); }}>
    <span>{viewer.dragging?.from === "right" ? "Move beside Notebook" : "Move to viewer"}</span>
  </div>;
}

export function Tabs({ viewer, side, describe, children }: {
  viewer: Viewer; side: Side; describe: (tab: Tab) => [string, IconNode]; children: ReactNode;
}) {
  const { tabs, active } = viewer[side];
  const list = useRef<HTMLDivElement>(null);
  function close(tab: Tab) {
    viewer.close(tab);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
  }
  useEffect(() => {
    const strip = list.current;
    if (!strip) return;
    const reveal = () => strip.querySelector(".nb-tab[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active]);
  function drag(tab: Tab) {
    return {
      draggable: tab !== notebook,
      onDragStart(event: DragEvent) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-models-tab", tab.kind);
        viewer.setDragging({ tab, from: side });
      },
      onDragEnd: () => viewer.setDragging(undefined),
    };
  }
  if (side === "right" && active) {
    const [name, icon] = describe(active);
    const dismiss = <button type="button" aria-label={"Close " + name} title="Close viewer (Esc)"
      onClick={viewer.dismiss}><Icon shape={X} /></button>;
    if (active.kind === "result") return <div className="nb-strip nb-result-tools">
      {children}
      <div className="nb-result-grip" title={"Drag " + name + " beside the notebook"} {...drag(active)}>
        <Icon shape={GripVertical} />
      </div>
      {dismiss}
    </div>;
    return <div className="nb-strip nb-context">
      {tabs.length > 1 && <button type="button" aria-label="Back to results" title="Back to results"
        onClick={() => viewer.close(active)}><Icon shape={ArrowLeft} /></button>}
      <div className="nb-context-name" title={name} {...drag(active)}><Icon shape={icon} /><span>{name}</span></div>
      {children}
      {dismiss}
    </div>;
  }
  return <div className="nb-strip">
    <div role="tablist" aria-label="Notebook tabs" ref={list}>
      {tabs.map((tab, i) => {
        const selected = tab === active;
        const [name, icon] = describe(tab);
        return <div className="nb-tab" key={tab.kind + ":" + tab.value} data-active={selected || undefined}>
          <button role="tab" aria-controls={viewer.panelId(tab)} aria-selected={selected} tabIndex={selected ? 0 : -1} title={tab.value}
            {...drag(tab)}
            onClick={() => viewer.open(tab.kind, tab.value)}
            onKeyDown={e => {
              const n = tabs.length;
              const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n
                : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : undefined;
              if (next !== undefined) {
                e.preventDefault();
                viewer.open(tabs[next].kind, tabs[next].value);
                list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
              } else if (e.key === "Delete" && tab !== notebook) close(tab);
            }}>
            <Icon shape={icon} /><span>{name}</span>
          </button>
          {tab !== notebook && <button className="nb-close" aria-label={"Close " + name} onClick={() => close(tab)}><Icon shape={X} /></button>}
        </div>;
      })}
    </div>
    {children}
  </div>;
}
