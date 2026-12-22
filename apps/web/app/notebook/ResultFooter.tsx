import { ArrowRight, ChartNoAxesCombined } from "lucide";
import { Icon } from "./Icon";

export function ResultFooter({ name, rows, open }: {
  name: string; rows?: string; open: () => void;
}) {
  const artifact = rows === undefined;
  const action = artifact ? "Open preview" : "Open results";
  return <button type="button" className={artifact ? "nd-artifact" : "nb-footer nd-table-footer"}
    aria-label={action + " for " + name + " in side panel"} onClick={open}>
    {artifact && <span><Icon shape={ChartNoAxesCombined} /></span>}
    <strong>{name}</strong>
    {!artifact && <span aria-live="polite">{rows}</span>}
    <span className="nd-open">{action} <Icon shape={ArrowRight} /></span>
  </button>;
}
