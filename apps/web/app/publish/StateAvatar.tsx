import type { StateIcon } from "@models/protocol";
import { colors } from "./options";
import states from "./states.json";
import { Face, Hat, ink } from "./MascotParts";

// Position the expression over the body of the state, away from panhandles.
const anchors: Record<string, [number, number, number]> = {
  AL: [47, 50, .86], AK: [52, 40, .63], CA: [46, 55, .5], CT: [46, 41, .88], DE: [52, 63, .59], FL: [73, 51, .48],
  HI: [79, 68, .39], ID: [51, 69, .8], IL: [50, 49, .84], IN: [51, 47, .78], KY: [57, 53, .66], LA: [35, 39, .64],
  MA: [36, 51, .62], MD: [54, 43, .38], ME: [48, 46, .73], MI: [68, 67, .64], MN: [39, 61, .78],
  MS: [51, 50, .88], NC: [57, 47, .72], NV: [52, 38, .86], NH: [51, 68, .54], NJ: [52, 65, .42],
  NY: [55, 54, .62], OK: [61, 50, .8], RI: [42, 45, .72], SC: [53, 44, .83], TN: [50, 49, .59],
  TX: [58, 49, .88], VA: [59, 53, .63], VT: [49, 33, .65], WV: [42, 58, .78],
};

// In the original 100-unit state viewBox, measured where the hat sits.
const hatAnchors: Record<string, [number, number]> = {
  AK: [48, 26], CA: [37, 15], CT: [44, 29], DE: [35, 17], FL: [62, 27], HI: [76, 54],
  KY: [61, 38], MA: [39, 35], MD: [53, 32], MI: [66, 43], NC: [59, 37], NJ: [58, 16],
  NY: [62, 27], OH: [52, 26], OK: [60, 32], TN: [52, 37], TX: [43, 17], VA: [60, 38], WV: [56, 29], WA: [55, 31], KS: [48, 31],
};

export function StateAvatar({ icon, size = 48, favicon = false }: { icon: StateIcon; size?: number; favicon?: boolean }) {
  const shape = states[icon.state as keyof typeof states];
  if (!shape) return null;
  const [x, y, w, h] = shape.viewBox.split(" ").map(Number);
  const [cx, cy, zoom] = anchors[icon.state] ?? [50, 50, 1];
  const color = colors[icon.color as keyof typeof colors];
  const { face, hat } = icon;
  const hasHat = hat && hat !== "None";
  // Both anchor tables use an 80-unit silhouette centered on (50, 50).
  const scale = 80 / Math.max(w, h);
  const [hx, hy] = hatAnchors[icon.state] ?? [cx, 55 - h * scale / 2];
  const hatScale = Math.max(.7, zoom);
  const clearance = hasHat ? Math.max(0, 50 - h * scale / 2 - hy + 23 * hatScale) : 0;
  const span = Math.max(80, h * scale + clearance) + 12;
  const label = [icon.state, face, icon.color, hat].filter(part => part && part !== "None").join(" · ");

  // At tab size, enlarge the expression and thicken its strokes and the state border.
  const faceScale = favicon ? zoom * 1.23 : zoom;
  const border = favicon ? 1.9 * 1.65 : 1.9;
  return <svg xmlns="http://www.w3.org/2000/svg" className="state-avatar" role="img" aria-label={label} width={size} height={size}
    viewBox={`${50 - span/2} ${50 - (span + clearance)/2} ${span} ${span}`}>
    <path d={shape.d} transform={`translate(50 50) scale(${scale}) translate(${-x-w/2} ${-y-h/2})`}
      fill={color} stroke={ink} strokeWidth={border/scale} strokeLinejoin="round"/>
    {hasHat && <g transform={`translate(${hx} ${hy}) rotate(-8) scale(${hatScale})`}>
      <Hat hat={hat}/>
    </g>}
    <g transform={`translate(${cx} ${cy}) scale(${faceScale})`}>
      <Face face={face} weight={favicon ? 1.42 : 1}/>
    </g>
  </svg>;
}
