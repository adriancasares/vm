import { Select, useParam } from "@models/ui";

function thumbnail(level: string) {
  const lines = level === "State" ? "M16 0v22" : level === "County"
    ? "M8 0v22M16 0v22M24 0v22M0 7h32M0 15h32"
    : "M0 12h10V6h12V0M10 12v10M22 6v10h10";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="22">
    <rect width="32" height="22" rx="4" fill="#a1d9c5"/>
    <path d="M0 18L9 8l9 4L32 3v19H0Z" fill="#43846b"/>
    <path d="${lines}" fill="none" stroke="white" stroke-width="1.5"/>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

export default function Model() {
  const level = useParam("level", "County", {
    label: "Geography",
    options: ["State", "County", "District"],
  });

  return <Select param={level} searchable style={{ padding: 24 }} renderOption={option => <>
    <img src={thumbnail(option)} width={32} height={22} alt="" />
    {option}
  </>} />;
}
