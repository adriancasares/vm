import { useState } from "react";
import { Tooltip, useParam } from "@models/ui";

export default function Model() {
  const show = useParam("show", true, { label: "Show tooltip" });
  const [point, setPoint] = useState({ x: 88, y: 32 });

  return <div style={{ position: "relative", height: 140 }}
    onPointerMove={event => {
      const box = event.currentTarget.getBoundingClientRect();
      setPoint({ x: event.clientX - box.left, y: event.clientY - box.top });
    }}>
    <span style={{
      position: "absolute", left: point.x - 5, top: point.y - 5,
      width: 10, height: 10, borderRadius: "50%", background: "#268364",
    }} />
    {show.value && <Tooltip {...point}>Move the pointer</Tooltip>}
  </div>;
}
