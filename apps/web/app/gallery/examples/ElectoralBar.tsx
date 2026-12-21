import { ElectoralBar, useParam } from "@models/ui";

export default function Model() {
  const votes = useParam("votes", 248, {
    label: "Democratic votes", min: 0, max: 500,
  });

  return <ElectoralBar dem={votes.value} rep={500 - votes.value}
    style={{ padding: 20 }} />;
}
