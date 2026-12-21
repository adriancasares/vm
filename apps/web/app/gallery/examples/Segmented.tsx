import { Segmented, useParam } from "@models/ui";

export default function Model() {
  const scenario = useParam("scenario", "Base", {
    label: "Scenario",
    options: ["Low", "Base", "High"],
  });

  return <Segmented param={scenario} style={{ padding: 16 }} />;
}
