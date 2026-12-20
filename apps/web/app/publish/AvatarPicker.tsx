import { STATES } from "@models/map/ids";
import type { StateIcon } from "@models/protocol";
import { useState } from "react";
import { Arm, Face, Hat, ink, Mouth, Prop, Shoe } from "./MascotParts";
import { colors, faces, parts } from "./options";
import { StateAvatar } from "./StateAvatar";

const labels = { face: "Face", mouth: "Mouth", hat: "Hats", arms: "Arms", prop: "Props", shoes: "Shoes" };
type Category = keyof typeof labels;

function Sample({ category, name }: { category: Category; name: string }) {
  if (name === "Auto") return <>Auto</>;
  if (name === "None") return <svg viewBox="-20 -20 40 40" fill="none" stroke={ink} strokeWidth="2">
    <circle r="12"/><path d="M-8-8 8 8"/>
  </svg>;
  switch (category) {
    case "face": return <svg viewBox="-24 -24 48 48"><Face face={name}/></svg>;
    case "mouth": return <svg viewBox="-22 -12 44 44" stroke={ink} strokeWidth="2" strokeLinecap="round">
      <Mouth mouth={name}/>
    </svg>;
    case "hat": return <svg viewBox="-30 -40 60 60"><Hat hat={name}/></svg>;
    case "shoes": return <svg viewBox="-13 -18 38 38"><Shoe shoes={name}/></svg>;
    case "prop": return <svg viewBox={name === "Pennant" ? "-14 -39 52 52" : "-26 -43 52 52"}>
      <Prop prop={name}/>
    </svg>;
    case "arms": return <svg viewBox="-5 -10 130 130">
      {[-1, 1].map(side => <Arm key={side} arms={name} x={60} y={54} side={side} foreground={false}/>)}
      <circle cx="60" cy="54" r="24" fill={colors.honey} stroke={ink} strokeWidth="5"/>
      {[-1, 1].map(side => <Arm key={side} arms={name} x={60} y={54} side={side} foreground/>)}
    </svg>;
  }
}

function pick<T>(values: readonly T[]) {
  return values[Math.floor(Math.random() * values.length)];
}

interface Props {
  icon: StateIcon;
  active: boolean;
  toggle: (enabled: boolean) => void;
  change: (value: StateIcon) => void;
}

export function AvatarPicker({ icon, active, toggle, change }: Props) {
  const swatches = Object.entries(colors);
  const [category, choose] = useState<Category>("face");
  const options = category === "face" ? faces : parts[category];
  const selected = icon[category] ?? options[0];
  function select(name: string) {
    const next = { ...icon, [category]: name };
    // A handheld prop needs an arm. Removing the arms also puts it down.
    if (category === "prop" && name !== "None" && (!icon.arms || icon.arms === "None")) next.arms = "Relaxed";
    if (category === "arms" && name === "None") next.prop = "None";
    change(next);
  }

  function shuffle() {
    change({
      state: icon.state, color: pick(swatches)[0], face: pick(faces.slice(0, -1)),
      hat: pick(parts.hat), arms: pick(parts.arms.slice(1)), prop: pick(parts.prop),
      shoes: pick(parts.shoes.slice(1)),
    });
  }
  return <section className="avatar-picker">
    <div className="publisher-row">
      <label className="avatar-toggle">
        <input type="checkbox" checked={active} onChange={e => toggle(e.target.checked)} />
        State avatar
      </label>
      {active && <button className="plain" type="button" title="Shuffle the look and keep your state" onClick={shuffle}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M2 5c7 0 7 10 15 10m-3-3 3 3-3 3M2 15q3 0 5-3m5-5q2-2 5-2m-3-3 3 3-3 3"/>
        </svg>
        Shuffle
      </button>}
    </div>
    {active && <>
      <div className="avatar-settings">
        <div className="avatar-sample"><StateAvatar icon={icon} size={144} /></div>
        <div>
          <select aria-label="State" value={icon.state} onChange={e => change({ ...icon, state: e.target.value })}>
            {STATES.map(([, code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <div role="group" aria-label="Avatar color" className="swatches">
            {swatches.map(([name, color]) => <button key={name} aria-label={name} title={name}
              type="button" style={{ backgroundColor: color }} onClick={() => change({ ...icon, color: name })}
              aria-pressed={icon.color === name} />)}
          </div>
        </div>
      </div>
      <div role="group" aria-label="Customize avatar" className="avatar-categories">
        {(Object.keys(labels) as Category[]).map(key => <button type="button" key={key}
          aria-pressed={category === key} onClick={() => choose(key)}>{labels[key]}</button>)}
      </div>
      <div role="group" aria-label={labels[category]} className="expressions" data-category={category}>
        {options.map(name => <button type="button" key={name} title={name}
          aria-label={name} aria-pressed={selected === name}
          onClick={() => select(name)}>
          <Sample category={category} name={name}/>
        </button>)}
      </div>
    </>}
  </section>;
}
