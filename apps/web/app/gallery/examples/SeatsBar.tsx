import { SeatsBar, useParam } from "@models/ui";

export default function Model() {
  const seats = useParam("seats", 53, {
    label: "Democratic seats", min: 0, max: 100,
  });

  return <SeatsBar total={100} dem={seats.value} rep={100 - seats.value}
    style={{ padding: 20 }} />;
}
