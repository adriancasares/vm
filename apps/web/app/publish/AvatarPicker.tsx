import { STATES } from "@models/map/ids";
import type { StateIcon } from "@models/protocol";
import { colors, faces } from "./options";
import { Face, StateAvatar } from "./StateAvatar";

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
  function shuffle() {
    change({ state: pick(STATES)[1], color: pick(swatches)[0], face: pick(faces.slice(0, -1)) });
  }
  return <section className="avatar-picker">
    <div className="publisher-row">
      <label className="avatar-toggle">
        <input type="checkbox" checked={active} onChange={e => toggle(e.target.checked)} />
        State avatar
      </label>
      {active && <button className="plain" type="button" onClick={shuffle}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M2 5c7 0 7 10 15 10m-3-3 3 3-3 3M2 15q3 0 5-3m5-5q2-2 5-2m-3-3 3 3-3 3"/>
        </svg>
        Shuffle
      </button>}
    </div>
    {active && <>
      <div className="avatar-settings">
        <div className="avatar-sample"><StateAvatar icon={icon} size={106} /></div>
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
      <div role="group" aria-label="Expression" className="expressions">
        {faces.map(face => <button type="button" key={face} title={face === "None" ? "No face" : face}
          aria-label={face} aria-pressed={icon.face === face} onClick={() => change({ ...icon, face })}>
          <svg viewBox="-25 -25 50 50" aria-hidden="true">
            {face === "None" ? <path d="M-10 0H10" stroke="#182d28" strokeWidth="3" strokeLinecap="round"/> : <Face face={face}/>}
          </svg>
        </button>)}
      </div>
    </>}
  </section>;
}
