import { Legend } from "@models/ui";

export default function Model() {
  const scale = {
    domain: [0, 10, 20, 30],
    colors: ["#f9d978", "#e0775c", "#b14765", "#732f60"],
  };

  return <Legend scale={scale} format={n => n + "%"}
    style={{ padding: 16 }} />;
}
