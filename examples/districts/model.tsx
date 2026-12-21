import { useState } from "react";
import { Map, Fill, Borders, METROS, STATES, statePostal, type MapEvent } from "@models/map";
import { Tooltip, colors, typography, useParam } from "@models/ui";

// District IDs are state FIPS + seat number; "00" marks an at-large seat.
function label(event: MapEvent) {
  const seat = event.unit.id.slice(2);
  return statePostal(event.unit.state) + "-" + (seat === "00" ? "AL" : seat);
}

export default function Districts() {
  const width = useParam("width", 0.6, {
    label: "District line width", min: 0.1, max: 3, step: 0.1
  });
  const [focus, setFocus] = useState<string>();
  const [hover, setHover] = useState<MapEvent>();

  function zoom(state?: string) {
    setHover(undefined);
    setFocus(state);
  }

  return (
    <main style={{ padding: "3% 4%", color: colors.ink }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: "clamp(20px, 5vw, 34px)" }}>Congressional districts</h1>
        <select aria-label="Zoom to state" value={focus ?? ""}
          onChange={e => zoom(e.target.value || undefined)}
          style={{ ...typography.caption, padding: 6, color: colors.ink,
            border: "1px solid " + colors.line, borderRadius: 6, background: "white" }}>
          <option value="">All states</option>
          <optgroup label="Metro areas">
            {METROS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </optgroup>
          <optgroup label="States">
            {STATES.map(([, code, name]) => <option key={code} value={code}>{name}</option>)}
          </optgroup>
        </select>
      </header>
      <p style={{ ...typography.caption, color: colors.muted }}>
        Click a state or pick a metro area to zoom in. Click outside to zoom out.
      </p>

      <div style={{ position: "relative" }}>
        <Map geography="cd" padding={8} focus={focus ?? null} onFocusChange={zoom}
          onHover={setHover} onClick={setHover}
          style={{ height: "clamp(200px, 100vh - 160px, 62vw)" }}>
          <Fill color="#dfe8f5" />
          <Borders color="#5a7bb0" width={focus ? width.value * 1.6 : width.value} />
          <Borders level="state" color="#1d2f4f" width={1.2} />
        </Map>
        {hover && <Tooltip x={hover.x} y={hover.y}>
          <strong>{label(hover)}</strong>
        </Tooltip>}
      </div>

      <p style={{ ...typography.caption, color: colors.muted, margin: "8px 0 0" }}>
        Boundaries · 119th Congress
      </p>
    </main>
  );
}
