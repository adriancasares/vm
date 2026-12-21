import { Select, useParam } from "@models/ui";

export default function Model() {
  const level = useParam("level", "County", {
    label: "Geography",
    options: ["State", "County", "District"],
  });

  return <Select param={level} style={{ padding: 24 }} />;
}
