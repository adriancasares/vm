import { Legend, useParam } from "@models/ui";

export default function Model() {
  const reverse = useParam("reverse", false, { label: "Reverse colors" });
  const scale = {
    domain: [0, 10, 20, 30],
    colors: ["#f9d978", "#e0775c", "#b14765", "#732f60"],
  };

  if (reverse.value) scale.colors.reverse();
  return <Legend scale={scale} format={n => n + "%"}
    style={{ padding: 16 }} />;
}
