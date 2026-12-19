import { hydrateRoot } from "react-dom/client";
import { readStateSnapshot } from "@models/map/progressive";
import { Swingometer, type PublishedInputs } from "./Swingometer.tsx";

const root = document.getElementById("root")!;
const snapshot = readStateSnapshot(root.querySelector("svg")!);
const inputs: PublishedInputs = JSON.parse(document.getElementById("inputs")!.textContent!);
const lite = new URLSearchParams(location.search).has("lite");
hydrateRoot(root, <Swingometer snapshot={snapshot} inputs={inputs} lite={lite} />);
