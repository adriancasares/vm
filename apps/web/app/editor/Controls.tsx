import type { ParamSchema, ParamValue } from "@models/protocol";

export function Controls({ params, values, onChange }: {
  params: ParamSchema[];
  values: Record<string, ParamValue>;
  onChange: (name: string, value: ParamValue) => void;
}) {
  if (!params.length) return null;
  return <div className="controls">
    {params.map(item => {
      const value = values[item.name] ?? item.default;
      const update = (value: ParamValue) => onChange(item.name, value);
      return <label key={item.name} className={item.kind}>
        <span>{item.label || item.name}</span>
        {item.kind === "number" ? <>
          <output>{String(value)}</output>
          <input type="range" aria-label={item.label || item.name} min={item.min} max={item.max} step={item.step} value={Number(value)}
            onChange={e => update(e.target.valueAsNumber)} />
        </> : item.kind === "boolean" ?
          <input type="checkbox" checked={Boolean(value)} onChange={e => update(e.target.checked)} /> :
          <select value={String(value)} onChange={e => update(e.target.value)}>
            {item.options.map(option => <option key={option}>{option}</option>)}
          </select>}
      </label>;
    })}
  </div>;
}
