import { useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import counties from "../../../../examples/counties/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";
import { previewFrameUrl } from "../lib/urls";
import { Editor } from "./Editor";
import "./editor.css";

const query = new URLSearchParams(location.search);
const lite = query.has("lite");
const starters = [
  { id: "swing", name: "State swing", source: swing, info: "Synthetic data · US" },
  { id: "atlas", name: "Boundary atlas", source: atlas, info: "Census boundaries · US" },
  { id: "counties", name: "County swing", source: counties, info: "MEDSL · 2016–2024" },
];

function Console() {
  const [index, select] = useState(() => Math.max(0, starters.findIndex(s => s.id === query.get("example"))));
  const drafts = useRef(starters.map(s => s.source));
  const update = useCallback((source: string) => { drafts.current[index] = source; }, [index]);

  return <Editor key={index} initialSource={drafts.current[index]} onChange={update}
    frameSrc={previewFrameUrl("/frame", lite)} resetSource={starters[index].source}
    heading={<>
      <span className="page">Playground</span>
      <select aria-label="Example" value={index} onChange={event => select(Number(event.target.value))}>
        {starters.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
      </select>
    </>}
    sourceStatus="Edits last until refresh"
    previewLink={index === 0 && <a href={lite ? "/swingometer?lite" : "/swingometer"} target="_blank" rel="noopener">Standalone sample ↗</a>}
    previewInfo={starters[index].info}
  />;
}

createRoot(document.getElementById("root")!).render(<Console />);
