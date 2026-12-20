import { useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import swing from "../../../../examples/swingometer/model.tsx?raw";
import atlas from "../../../../examples/atlas/model.tsx?raw";
import { previewFrameUrl } from "../lib/urls";
import { Editor } from "./Editor";
import "./editor.css";

const lite = new URLSearchParams(location.search).has("lite");
const starters = [swing, atlas];

function Console() {
  const [index, select] = useState(0);
  const drafts = useRef([...starters]);
  const update = useCallback((source: string) => { drafts.current[index] = source; }, [index]);

  return <Editor key={index} initialSource={drafts.current[index]} onChange={update}
    frameSrc={previewFrameUrl("/frame", lite)} resetSource={starters[index]}
    heading={<>
      <span className="page">Playground</span>
      <select aria-label="Example" value={index} onChange={event => select(Number(event.target.value))}>
        <option value={0}>State swing</option>
        <option value={1}>Boundary atlas</option>
      </select>
    </>}
    sourceStatus="Edits last until refresh"
    previewLink={index === 0 && <a href={lite ? "/swingometer?lite" : "/swingometer"} target="_blank" rel="noopener">Standalone sample ↗</a>}
    previewInfo={index === 0 ? "Synthetic data · US" : "Census boundaries · US"}
  />;
}

createRoot(document.getElementById("root")!).render(<Console />);
