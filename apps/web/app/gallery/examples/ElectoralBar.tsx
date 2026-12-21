import { ElectoralBar, useParam } from "@models/ui";

export default function Model() {
  const label = useParam("label", "Electoral votes", {
    label: "Chart label", options: ["Electoral votes", "Projected votes", "Final votes"],
  });
  const left = useParam("left", "Blue", { label: "Democratic color", options: ["Blue", "Teal", "Purple"] });
  const right = useParam("right", "Red", { label: "Republican color", options: ["Red", "Orange", "Plum"] });
  const size = useParam("size", 14, { label: "Text size", min: 11, max: 16 });
  const total = useParam("total", 538, { label: "Total votes", min: 1, max: 1000 });
  const unassigned = useParam("unassigned", Math.min(38, total.value), {
    label: "Unassigned votes", min: 0, max: total.value,
  });
  const assigned = total.value - unassigned.value;
  const colors: Record<string, string> = {
    Blue: "#3562aa", Teal: "#127566", Purple: "#6337b3",
    Red: "#b83e37", Orange: "#b04e13", Plum: "#963560",
  };
  const style = {
    padding: 16, fontSize: size.value,
    "--models-dem": colors[left.value], "--models-rep": colors[right.value],
  };
  const chart = { total: total.value, label: label.value, style };
  return assigned === 0 ? <ElectoralBar {...chart} dem={0} rep={0} />
    : <Split {...chart} assigned={assigned} />;
}

function Split({ assigned, ...chart }: { assigned: number; total: number; label: string; style: React.CSSProperties }) {
  const dem = useParam("dem", Math.min(248, assigned), {
    label: "Democratic votes", min: 0, max: assigned,
  });
  return <ElectoralBar {...chart} dem={dem.value} rep={assigned - dem.value} />;
}
