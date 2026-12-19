import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ProgressiveStateMap, marginLegend, stateFips, stateName, type MapEvent, type StateSnapshot,
} from "@models/map/progressive";
import { Legend, Slider, Toggle, Tooltip, useParam } from "@models/ui";
import { useModelValue } from "./useModelValue.ts";

export const swingRange = { min: -15, max: 15, step: 0.5 };

export interface PublishedInputs {
  projections: Record<string, Record<string, number>>;
  shape: { file: string; object: string };
}

function marginLabel(value: number) {
  return value === 0 ? "Tie" : (value > 0 ? "D+" : "R+") + (100 * Math.abs(value)).toFixed(1);
}

const legend = marginLegend({ showMissing: false });

export function Swingometer({ snapshot, inputs, lite: initialLite = false }: {
  snapshot: StateSnapshot; inputs: PublishedInputs; lite?: boolean;
}) {
  const swing = useParam("swing", 0, { ...swingRange, label: "Uniform swing" });
  const lines = useParam("lines", true, { label: "State borders" });
  const [hydrated, setHydrated] = useState(false);
  const [lite, setLite] = useState(initialLite);
  const [renderer, setRenderer] = useState<"svg" | "deck">("svg");
  const [focus, setFocus] = useState<string>();
  const [hover, setHover] = useState<MapEvent>();
  useEffect(() => setHydrated(true), []);
  const points = useModelValue(swing.value, renderer === "deck");
  const margins = inputs.projections[points];
  const { blue, red, tied } = useMemo(() => {
    const values = Object.values(margins);
    const blue = values.filter(m => m > 0).length;
    const red = values.filter(m => m < 0).length;
    return { blue, red, tied: values.length - blue - red };
  }, [margins]);
  const selected = focus && stateFips(focus);

  const changeFocus = useCallback((next?: string) => {
    setHover(undefined);
    setFocus(next);
  }, []);

  function switchToNormal() {
    const url = new URL(location.href);
    url.searchParams.delete("lite");
    history.replaceState(null, "", url);
    setLite(false);
  }

  return <main>
    <header>
      <div>
        <div className="eyebrow">Swingometer · Fictional results</div>
        <h1>{selected ? stateName(selected) : "State by state"}</h1>
      </div>
      {selected ? <button onClick={() => changeFocus()}>All states</button>
        : <span className="hint">Select a state to zoom in</span>}
    </header>
    <div className="totals">
      <strong>{blue} Democratic</strong>
      <span>{tied} tied</span>
      <strong>{red} Republican</strong>
    </div>
    <div className="map" onMouseLeave={() => setHover(undefined)}>
      <ProgressiveStateMap snapshot={snapshot} enhance={lite ? undefined : inputs.shape}
        values={margins} borders={lines.value} focus={focus} onFocusChange={changeFocus}
        onRendererChange={setRenderer} onHover={setHover} />
      {hover && <Tooltip x={hover.x} y={hover.y}>
        {stateName(hover.unit.id)} · {marginLabel(margins[hover.unit.id])}
      </Tooltip>}
    </div>
    <Legend scale={legend} />
    <section aria-label="Scenario controls">
      <Slider param={swing} disabled={!hydrated}
        format={n => n === 0 ? "No swing" : (n > 0 ? "D+" : "R+") + Math.abs(n).toFixed(1) + " pp"} />
      <Toggle param={lines} disabled={!hydrated} />
      <button disabled={!hydrated} onClick={() => {
        swing.setValue(0);
        lines.setValue(true);
        changeFocus();
      }}>Reset</button>
      {hydrated && lite && <button className="normal" onClick={switchToNormal}>Switch to normal</button>}
    </section>
    <footer>Positive swing favors Democrats. Counts include the District of Columbia.</footer>
  </main>;
}
