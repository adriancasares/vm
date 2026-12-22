import { Play } from "lucide";
import { Icon } from "./Icon";

export function PlayButton({ action, name, title, disabled, onClick }: {
  action: "Run" | "Show"; name: string; title?: string; disabled?: boolean; onClick: () => void;
}) {
  return <button type="button" className="nd-play" aria-label={action + " " + name} title={title}
    disabled={disabled} onClick={onClick}>
    <Icon shape={Play} />{action}
  </button>;
}
