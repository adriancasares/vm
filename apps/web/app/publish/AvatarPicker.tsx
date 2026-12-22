import { STATES } from "@models/map/ids";
import type { StateIcon } from "@models/protocol";
import { Face, Hat } from "./MascotParts";
import { colors, faces, hats } from "./options";
import { StateAvatar } from "./StateAvatar";

interface Props {
  icon: StateIcon;
  active: boolean;
  toggle?: (enabled: boolean) => void;
  change: (value: StateIcon) => void;
}

export function AvatarPicker({ icon, active, toggle, change }: Props) {
  return <section className="avatar-picker">
    {toggle && <label className="avatar-toggle">
      <input type="checkbox" checked={active} onChange={e => toggle(e.target.checked)} />
      State avatar
    </label>}
    {active && <>
      <div className="avatar-settings">
        <div className="avatar-sample"><StateAvatar icon={icon} size={144} /></div>
        <div>
          <select aria-label="State" value={icon.state} onChange={e => change({ ...icon, state: e.target.value })}>
            {STATES.map(([, code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <div role="group" aria-label="Avatar color" className="swatches">
            {Object.entries(colors).map(([name, color]) => <button key={name} aria-label={name} title={name}
              type="button" style={{ backgroundColor: color }} onClick={() => change({ ...icon, color: name })}
              aria-pressed={icon.color === name} />)}
          </div>
        </div>
      </div>
      {(["hat", "face"] as const).map(field => {
        const isHat = field === "hat";
        const selected = icon[field] ?? "None";
        const heading = isHat ? "Hat" : "Expression";
        return <div key={field} className="avatar-options" role="group" aria-label={heading}>
          <div className="publisher-row">{heading}<small>{selected}</small></div>
          <div className="avatar-choices">
            {(isHat ? hats : faces).map(name => {
              const label = name === "None" ? (isHat ? "No hat" : "No expression") : name;
              return <button type="button" key={name} title={label} aria-label={label}
                aria-pressed={selected === name} onClick={() => change({ ...icon, [field]: name })}>
                {name === "None" ?
                  <svg viewBox="-20 -20 40 40" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <circle r="11"/><path d="M-8-8 8 8"/>
                  </svg> : isHat ?
                  <svg viewBox="-30 -39 60 60"><Hat hat={name}/></svg> :
                  <svg viewBox="-23 -23 46 46"><Face face={name}/></svg>}
              </button>;
            })}
          </div>
        </div>;
      })}
    </>}
  </section>;
}
