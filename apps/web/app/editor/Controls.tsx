import type { ParamSchema, ParamValue } from "@models/protocol";
import { Select, Slider, Toggle } from "@models/ui";

export function Controls({ params, values, onChange }: {
  params: ParamSchema[];
  values: Record<string, ParamValue>;
  onChange: (name: string, value: ParamValue) => void;
}) {
  if (!params.length) return null;
  return <div className="controls">
    {params.map(item => {
      const schema = item.label === "" ? { ...item, label: item.name } : item;
      const value = values[schema.name];
      const setValue = (next: ParamValue) => onChange(schema.name, next);
      switch (schema.kind) {
        case "number":
          return <Slider key={schema.name} className="number"
            param={{ schema, setValue, value: typeof value === "number" ? value : schema.default }} />;
        case "boolean":
          return <Toggle key={schema.name}
            param={{ schema, setValue, value: typeof value === "boolean" ? value : schema.default }} />;
        case "enum":
          return <Select key={schema.name} className="enum"
            param={{ schema, setValue, value: typeof value === "string" ? value : schema.default }} />;
      }
    })}
  </div>;
}
