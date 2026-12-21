import type { ComponentType } from "react";

// Cards render only these checked-in components. The editor gets the same
// files as text, and sends all changes through the sandbox.
const previews = import.meta.glob<ComponentType>("./examples/*.tsx", { eager: true, import: "default" });
const sources = import.meta.glob<string>("./examples/*.tsx", { eager: true, query: "?raw", import: "default" });

function example(name: string, group: string, description: string) {
  const path = "./examples/" + name + ".tsx";
  return { name, group, description, Preview: previews[path], source: sources[path] };
}

export const examples = [
  example("Map", "Maps", "Color states with Fill and trace their Borders."),
  example("Slider", "Controls", "Adjust a number within a fixed range."),
  example("ElectoralBar", "Charts", "Track the race to 270 electoral votes."),
  example("Segmented", "Controls", "Switch between a few visible options."),
  example("Legend", "Charts", "Pair color swatches with formatted labels."),
  example("Region", "Maps", "Style a group of states and hatch one State."),
  example("Select", "Controls", "Pick a geography from a dropdown with images."),
  example("Combobox", "Controls", "Search a virtualized Select by county name or FIPS code."),
  example("SeatsBar", "Charts", "Show the majority in a chamber of any size."),
  example("Tooltip", "Charts", "Follow the pointer and flip near edges."),
  example("County", "Maps", "Highlight Maricopa County by FIPS code."),
  example("Toggle", "Controls", "Turn individual layers on or off."),
  example("District", "Maps", "Highlight Colorado’s third district by ID."),
  example("Focused", "Maps", "Draw county lines in the selected state."),
  example("Typography", "Styles", "Combine labels, headings and body text."),
  example("Colors", "Styles", "Explore the built-in interface colors."),
];
