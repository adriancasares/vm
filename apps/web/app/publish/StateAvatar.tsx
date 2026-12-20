import type { StateIcon } from "@models/protocol";
import { colors } from "./options";
import states from "./states.json";
import { Arm, Face, Hat, ink, Shoe } from "./MascotParts";

// Position the expression over the body of the state, away from panhandles.
const anchors: Record<string, [number, number, number]> = {
  AL: [47, 50, .86], AK: [53, 38, .74], CA: [46, 55, .5], CT: [46, 41, .88], DE: [52, 63, .59], FL: [73, 51, .48],
  HI: [79, 68, .39], ID: [51, 69, .8], IL: [50, 49, .84], IN: [51, 47, .78], KY: [57, 53, .66], LA: [35, 39, .64],
  MA: [36, 51, .62], MD: [55, 46, .49], ME: [48, 46, .73], MI: [68, 67, .64], MN: [39, 61, .78],
  MS: [51, 50, .88], NC: [57, 47, .72], NV: [52, 38, .86], NH: [51, 68, .54], NJ: [52, 65, .42],
  NY: [55, 54, .62], OK: [61, 50, .8], RI: [42, 45, .72], SC: [53, 44, .83], TN: [50, 49, .59],
  TX: [58, 49, .88], VA: [59, 53, .63], VT: [49, 33, .65], WV: [42, 58, .78],
};

// In the original 100-unit state viewBox, measured where the hat sits.
const hats: Record<string, [number, number]> = {
  AK: [48, 26], CA: [37, 15], CT: [44, 32], DE: [35, 17], FL: [62, 27], HI: [76, 54],
  KY: [61, 38], MA: [39, 35], MD: [53, 32], MI: [66, 43], NC: [59, 37], NJ: [58, 16],
  NY: [62, 27], OK: [60, 35], TN: [52, 37], TX: [43, 17], VA: [60, 40], WV: [56, 29], WA: [55, 31], KS: [48, 31],
};

export function StateAvatar({ icon, size = 48 }: { icon: StateIcon; size?: number }) {
  const shape = states[icon.state as keyof typeof states];
  if (!shape) return null;
  const [x, y, w, h] = shape.viewBox.split(" ").map(Number);
  const [cx, cy, zoom] = anchors[icon.state] ?? [50, 50, 1];
  const color = colors[icon.color as keyof typeof colors];
  const { face, mouth, hat, arms, prop, shoes } = icon;
  const dressed = [hat, arms, prop, shoes].some(part => part && part !== "None");
  // Leave room around the state for hands and feet. Placement coordinates
  // above are relative to an 80-unit silhouette centered at (50, 50).
  const span = dressed ? 70 : 96;
  const unit = span / 80;
  const scale = span / Math.max(w, h);
  const center = dressed ? 57 : 60;
  const fx = 60 + (cx - 50) * unit;
  const fy = center + (cy - 50) * unit;
  const faceScale = Math.max(.6, zoom) * (dressed ? .89 : 1.16);
  const [hx, hy] = hats[icon.state] ?? [cx, 56 - h * scale / (2 * unit)];
  const armLayer = (foreground: boolean) => [-1, 1].map(side =>
    <Arm key={side} x={fx} y={fy} side={side} arms={arms} prop={prop} foreground={foreground}/>);
  const label = [icon.state, face, icon.color, mouth, hat, arms, prop, shoes]
    .filter(part => part && part !== "Auto" && part !== "None").join(" · ");

  return <svg className="state-avatar" role="img" aria-label={label} viewBox="0 0 120 120" width={size} height={size}>
    {shoes && shoes !== "None" && [-1, 1].map(side => {
      const foot = 60 + side * 15;
      return <g key={side}>
        <path d={`M${fx} ${fy} Q${foot} 76 ${foot} 104`} fill="none" stroke={ink} strokeWidth="6"/>
        <g transform={`translate(${foot} 101) scale(${side} 1)`}><Shoe shoes={shoes}/></g>
      </g>;
    })}
    {armLayer(false)}
    <g transform={`translate(60 ${center}) scale(${scale}) translate(${-x-w/2} ${-y-h/2})`} strokeLinejoin="round">
      {!dressed && <path d={shape.d} fill="white" stroke="white" strokeWidth={8/scale}/>}
      <path d={shape.d} fill={color} stroke={ink} strokeWidth={3.4/scale}/>
    </g>
    {armLayer(true)}
    {hat && hat !== "None" && <g transform={`translate(${60 + (hx - 50) * unit} ${center + (hy - 50) * unit}) rotate(-9) scale(${Math.max(.68, zoom)})`}>
      <Hat hat={hat}/>
    </g>}
    <g transform={`translate(${fx} ${fy}) scale(${faceScale})`}>
      {zoom < .68 && face !== "None" && <ellipse rx="18" ry="17" fill={color}/>}
      <Face face={face} mouth={mouth}/>
    </g>
  </svg>;
}
