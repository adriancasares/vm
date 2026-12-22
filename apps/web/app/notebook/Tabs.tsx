import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X, type IconNode } from "lucide";
import { Icon } from "./Icon";

export type Tab = { kind: "file" | "link" | "graph" | "result"; value: string; sourceBlock?: string };
type State = { tabs: Tab[]; active?: Tab };

export function useViewer() {
  const prefix = useId();
  const [{ tabs, active }, set] = useState<State>({ tabs: [] });
  const panelId = (tab: Tab) => prefix + "-" + tabs.indexOf(tab);
  function open(kind: Tab["kind"], value: string, sourceBlock?: string) {
    set(({ tabs }) => {
      // A file and a named output can have the same path.
      const found = tabs.find(tab => tab.kind === kind && tab.value === value);
      if (found) {
        // Several blocks can use the same file. Keep one tab and remember which block opened it.
        if (!sourceBlock || found.sourceBlock === sourceBlock) return { tabs, active: found };
        const active = { ...found, sourceBlock };
        return { tabs: tabs.map(tab => tab === found ? active : tab), active };
      }
      const active = { kind, value, sourceBlock };
      return { tabs: [...tabs, active], active };
    });
  }
  function close(tab: Tab) {
    set(({ tabs, active }) => {
      const index = tabs.indexOf(tab);
      return { tabs: tabs.filter(t => t !== tab), active: active === tab ? tabs[index - 1] ?? tabs[index + 1] : active };
    });
  }
  function clearResults() {
    set(({ tabs, active }) => {
      const remaining = tabs.filter(tab => tab.kind !== "result");
      return { tabs: remaining, active: active?.kind === "result" ? remaining.at(-1) : active };
    });
  }
  return { tabs, active, panelId, open, close, clearResults, clear: () => set({ tabs: [] }),
    openFile: (path: string, sourceBlock?: string) => open("file", path, sourceBlock),
    inspect: (key: string) => open("result", key) };
}

export type Viewer = ReturnType<typeof useViewer>;

export function Tabs({ viewer, describe, children }: {
  viewer: Viewer; describe: (tab: Tab) => [string, IconNode]; children: ReactNode;
}) {
  const { tabs, active } = viewer;
  const list = useRef<HTMLDivElement>(null);
  function close(tab: Tab) {
    viewer.close(tab);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
  }
  useEffect(() => {
    const strip = list.current!;
    const reveal = () => strip.querySelector(".nb-tab[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active]);
  return <div className="nb-strip">
    <div role="tablist" aria-label="Viewer tabs" ref={list}>
      {tabs.map((tab, i) => {
        const selected = tab === active;
        const [name, icon] = describe(tab);
        return <div className="nb-tab" key={tab.kind + ":" + tab.value} data-active={selected || undefined}>
          <button role="tab" aria-controls={viewer.panelId(tab)} aria-selected={selected} tabIndex={selected ? 0 : -1} title={tab.value}
            onClick={() => viewer.open(tab.kind, tab.value)}
            onKeyDown={e => {
              const n = tabs.length;
              const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n
                : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : undefined;
              if (next !== undefined) {
                e.preventDefault();
                viewer.open(tabs[next].kind, tabs[next].value);
                list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
              } else if (e.key === "Delete") close(tab);
            }}>
            <Icon shape={icon} /><span>{name}</span>
          </button>
          <button className="nb-close" aria-label={"Close " + name} onClick={() => close(tab)}><Icon shape={X} /></button>
        </div>;
      })}
    </div>
    {children}
  </div>;
}
