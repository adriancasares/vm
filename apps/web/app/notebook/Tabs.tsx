import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X, type IconNode } from "lucide";
import { Icon } from "./Icon";

export function useTabs(pinned?: string) {
  const prefix = useId();
  const [keys, setKeys] = useState<string[]>(pinned === undefined ? [] : [pinned]);
  const [active, setActive] = useState(pinned);
  const panelId = (key: string) => prefix + "-" + keys.indexOf(key);
  function open(key: string) {
    setKeys(list => list.includes(key) ? list : [...list, key]);
    setActive(key);
  }
  function close(key: string) {
    if (key === pinned) return;
    const index = keys.indexOf(key);
    setKeys(keys.filter(k => k !== key));
    if (active === key) setActive(keys[index - 1] ?? keys[index + 1]);
  }
  function closeWhere(matches: (key: string) => boolean) {
    const remaining = keys.filter(key => key === pinned || !matches(key));
    setKeys(remaining);
    if (active !== undefined && !remaining.includes(active)) setActive(remaining.at(-1));
  }
  return { keys, active, pinned, open, close, closeWhere, panelId };
}

export function Tabs({ tabs, label, describe, children }: {
  tabs: ReturnType<typeof useTabs>; label: string;
  describe: (key: string) => [string, IconNode]; children?: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  function close(key: string) {
    tabs.close(key);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
  }
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tabs.active]);
  return <div className="nb-strip">
    <div role="tablist" aria-label={label} ref={list}>
      {tabs.keys.map((key, i) => {
        const selected = key === tabs.active;
        const [name, icon] = describe(key);
        return <div className="nb-tab" key={key} data-active={selected || undefined}>
          <button role="tab" aria-controls={tabs.panelId(key)} aria-selected={selected} tabIndex={selected ? 0 : -1} title={key || name}
            onClick={() => tabs.open(key)}
            onKeyDown={e => {
              const n = tabs.keys.length;
              const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n
                : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : undefined;
              if (next !== undefined) {
                e.preventDefault();
                tabs.open(tabs.keys[next]);
                list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
              } else if (e.key === "Delete") close(key);
            }}>
            <Icon shape={icon} /><span>{name}</span>
          </button>
          {key !== tabs.pinned && <button className="nb-close" aria-label={"Close " + name}
            onClick={() => close(key)}><Icon shape={X} /></button>}
        </div>;
      })}
    </div>
    {children}
  </div>;
}
