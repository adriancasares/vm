import type { StateIcon } from "@models/protocol";
import { colors } from "./options";
import states from "./states.json";

const ink = "#182d28";

// Position the expression over the body of the state, away from panhandles.
const anchors: Record<string, [number, number, number]> = {
  AL: [47, 50, .86], AK: [53, 38, .74], CA: [46, 55, .5], CT: [46, 41, .88], DE: [52, 63, .59], FL: [73, 52, .48],
  HI: [79, 68, .39], ID: [51, 71, .85], IL: [50, 49, .84], IN: [51, 47, .78], KY: [57, 52, .78], LA: [35, 39, .64],
  MA: [36, 51, .62], MD: [56, 44, .49], ME: [48, 46, .73], MI: [68, 67, .64], MN: [39, 61, .78],
  MS: [51, 50, .88], NC: [57, 47, .72], NV: [52, 38, .86], NH: [51, 68, .54], NJ: [52, 65, .42],
  NY: [55, 54, .62], OK: [61, 54, .8], RI: [42, 45, .72], SC: [53, 44, .83], TN: [50, 49, .68],
  TX: [58, 49, .88], VA: [59, 55, .67], VT: [49, 33, .65], WV: [42, 58, .78],
};

export function Face({ face }: { face: string }) {
  if (face === "None") return null;
  return <g fill={ink} stroke={ink} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
    {[-1, 1].map(side => <g key={side} transform={`scale(${side} 1)`}>
      <ellipse cx="15" cy="5" rx="4" ry="2.6" fill="#f66554" opacity=".64" stroke="none" />
      {face === "Stars" ? <path d="m11-11 2.1 5 5.5.5-4.1 3.6 1.3 5.3L11 .5 6.2 3.4l1.3-5.3-4.1-3.6L9-6Z" strokeWidth="1" />
        : face === "Cool" ? <path d="M0-6H21M4-6H19Q19 2 12 2T4-6Z" />
        : face === "Sleepy" ? <path d="M6-2Q11 3 16-2" fill="none" />
        : face === "Wink" && side === 1 ? <path d="M15-6 8-3 15 0" fill="none" />
        : <g stroke="none">
          <ellipse cx="11" cy="-3" rx="3.9" ry="5.6" />
          <circle cx="10" cy="-5.4" r="1.45" fill="white" />
        </g>}
    </g>)}
    {face === "Surprised" ? <ellipse cy="6" rx="2.2" ry="3.3" />
      : face === "Wink" ? <path d="M-5 5Q0 6 6 3Q4 13-5 5" />
      : <path d="M-5 5Q0 11 5 5" fill="none" />}
  </g>;
}

export function StateAvatar({ icon, size = 48 }: { icon: StateIcon; size?: number }) {
  const shape = states[icon.state as keyof typeof states];
  if (!shape) return null;
  const [x, y, w, h] = shape.viewBox.split(" ").map(Number);
  const scale = 80 / Math.max(w, h);
  const [cx, cy, zoom] = anchors[icon.state] ?? [50, 50, 1];
  const color = colors[icon.color as keyof typeof colors];
  return <svg className="state-avatar" role="img" aria-label={`${icon.state} · ${icon.face} · ${icon.color}`}
      viewBox="0 0 100 100" width={size} height={size}>
    <g transform={`translate(50 50) scale(${scale}) translate(${-x-w/2} ${-y-h/2})`} strokeLinejoin="round">
      <path d={shape.d} fill="white" stroke="white" strokeWidth={10/scale} />
      <path d={shape.d} fill={color} stroke={ink} strokeWidth={3.4/scale} />
    </g>
    <g transform={`translate(${cx} ${cy}) scale(${zoom})`}><Face face={icon.face} /></g>
  </svg>;
}
