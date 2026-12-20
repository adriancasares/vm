export const ink = "#171f24";
const red = "#ff5746";
const blue = "#5688ff";
const cream = "#fffdf2";
const gold = "#ffcb43";
const line = { stroke: ink, strokeWidth: 2.3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Eye({ face, right }: { face: string; right: boolean }) {
  if (face === "Laugh") return <path d="M3-2Q8-14 15-3M5-13l4-2" strokeWidth="3.5" fill="none"/>;
  if (face === "Specs") return <g>
    <path d="M0-6H21" strokeWidth="3"/>
    <circle cx="10" cy="-5" r="8" fill="#eafaff" strokeWidth="3"/>
    <ellipse cx="9" cy="-4" rx="1.6" ry="2.4" fill={ink}/>
  </g>;
  if (face === "Side-eye") return <g>
    <path d="M1-9H17Q17 3 9 3T1-9" fill={cream}/>
    <ellipse cx={right ? 5 : 13} cy="-4" rx="2.4" ry="3.8" fill={ink}/>
    <path d={right ? "M5-14Q10-19 16-15" : "M5-12H14"} strokeWidth="3" fill="none"/>
  </g>;
  if (face === "Wink" && right) return <path d="M5-7Q9-13 14-10M14-6 5-2 14 0" strokeWidth="3" fill="none" />;
  if (face === "Cool") return <g>
    <path d="M0-8H20L17-1Q15 5 8 4T2-6H0" fill={ink}/>
    <path d="m6-4 2-2m1 5 5-5" stroke={cream} strokeWidth="1.8"/>
  </g>;
  if (face === "Stars") return <path d="M9-16l2.5 7 7.5.3-6 4.6 2 7.3-6-4.4-6 4.4 2-7.3-6-4.6L6.5-9Z" fill={cream}/>;
  if (face === "Sleepy") return <g>
    <path d="M1-5Q2 5 9 5T16-5Z" fill={cream}/>
    <path d="M6-5v5q4 3 5-5M0-5h18M6-11l7-1" fill={ink}/>
  </g>;
  const wide = face === "Surprised";
  return <g>
    <ellipse cx="7.4" cy="-5" rx="7.7" ry="10.5" fill={cream}/>
    {wide ? <circle cx="7" cy="-4" r="2.2" fill={ink}/> :
      <path transform={right ? "translate(9 -4)" : "translate(6 -4) scale(-1 1)"}
        d="M4 0C4.6 9-4 9-4 0S3-8 4-3L.5-1Z" stroke="none" fill={ink}/>}
  </g>;
}

export function Mouth({ mouth }: { mouth: string }) {
  switch (mouth) {
    case "Smile": return <path d="M-11 7Q-2 20 11 7m-2-1 4 2" strokeWidth="2.9" fill="none"/>;
    case "Grin": return <g transform="rotate(-6 0 10)">
      <path d="M-13 6Q0 10 13 6C9 22-9 22-13 6Z" fill={ink}/>
      <path d="M-11 7Q0 10 11 7L9 10Q0 13-9 10Z" stroke="none" fill={cream}/>
      <path d="M-6 15Q-2 12 4 15Q0 19-6 15Z" stroke="none" fill="#ff8173"/>
    </g>;
    case "Smirk": return <path d="M-7 10Q5 15 12 6m-3-1 5 2" fill="none" strokeWidth="3"/>;
    case "Ooh": return <ellipse cy="12" rx="4.1" ry="5" fill={ink}/>;
    case "Flat": return <path d="M-7 10H7" strokeWidth="3.5"/>;
    default: return null;
  }
}

export function Face({ face, mouth = "Auto" }: { face: string; mouth?: string }) {
  const natural = face === "None" ? "None" : face === "Surprised" ? "Ooh" : face === "Sleepy" ? "Flat"
    : face === "Cool" || face === "Side-eye" ? "Smirk" : face === "Wink" || face === "Specs" ? "Smile" : "Grin";
  return <g {...line}>
    {face !== "None" && <>
      <g transform="scale(-1 1)"><Eye face={face} right={false}/></g>
      <Eye face={face} right/>
    </>}
    <Mouth mouth={mouth === "Auto" ? natural : mouth}/>
  </g>;
}

// The bottom of each hat sits at the crown of the state.
export function Hat({ hat }: { hat: string }) {
  switch (hat) {
    case "Cap": return <g {...line}>
      <path d="M-17 0Q-17-17 0-17T16 0Z" fill={blue}/>
      <path d="M0-17Q6-14 5-1H-11Q-11-14 0-17Z" fill={cream}/>
      <path d="M-16-1H6Q14-1 6 2L-23 5Q-28 3-16-1Z" fill={blue}/>
      <path d="M-2-18H1" strokeWidth="4"/>
      <path d="m-3-12 1.3 3 3 .2-2.4 2 .9 3-2.8-1.7-2.8 1.7.9-3-2.4-2 3-.2Z" fill={red} stroke="none"/>
    </g>;
    case "Cowboy": return <g {...line}>
      <path d="M-17-1-13-17Q-12-23-5-19Q0-16 6-20T14-16L17-1Z" fill="#f7b760"/>
      <path d="M-15-9Q0-6 15-9L16-2H-16Z" fill={red}/>
      <path d="M-24-7Q0 2 24-7Q22 6 0 5T-24-7Z" fill="#f7b760"/>
    </g>;
    case "Crown": return <g {...line} fill={gold}>
      <path d="M-16 2-21-17-9-10 0-21 9-10 21-17 16 2Z"/>
      <path d="M-15-3H15"/>
      <path d="m0-14 4 4-4 4-4-4Z" fill={red} strokeWidth="1.4"/>
      <circle cx="-21" cy="-18" r="2.4"/><circle cy="-22" r="2.4"/><circle cx="21" cy="-18" r="2.4"/>
    </g>;
    case "Beanie": return <g {...line} fill={red}>
      <circle cy="-19" r="5" fill={cream}/>
      <path d="M-17-3Q-17-16 0-16T17-3Z"/>
      <path d="M-6-6Q-5-13-2-15M6-6Q5-13 2-15" strokeWidth="1.6" fill="none"/>
      <rect x="-19" y="-7" width="38" height="10" rx="4"/>
      <rect x="-5" y="-6" width="10" height="8" rx="1" fill={cream} strokeWidth="1.4"/>
    </g>;
    default: return null;
  }
}

export function Prop({ prop }: { prop: string }) {
  switch (prop) {
    case "Pennant": return <g {...line}>
      <path d="M0-35V10" strokeWidth="3"/>
      <path d="M0-33 25-26 0-17Z" fill={red}/>
      <path d="M5-28V-23" stroke={cream} strokeWidth="3"/>
    </g>;
    case "Flower": return <g {...line}>
      <path d="M0-24V9M0-10Q-2-21-11-18Q-8-10 0-10Z" fill="#66c88e"/>
      <path d="M-5-31C-5-42 7-42 5-31C15-35 18-23 8-23C16-12 1-11 0-19C-6-11-15-19-8-24C-18-24-15-36-5-31Z" fill="#ff88ac"/>
      <circle cy="-26" r="5" fill={gold}/>
    </g>;
    case "Coffee": return <g {...line}>
      <path d="M-10-22H10L7 2H-7Z" fill={cream}/>
      <path d="M-12-22-10-27H10L12-22Z" fill={ink}/>
      <path d="M-9-16H9L8-7H-8Z" fill="#5ec28e"/>
      <path d="M-3-32q-3-3 0-6M4-31q3-3 0-5" fill="none"/>
    </g>;
    case "Ice cream": return <g {...line}>
      <path d="M-10-18H10L0 6Z" fill="#ffc064"/>
      <path d="M-11-21a11 11 0 1 1 22 0Q14-14 7-16Q3-10-2-15Q-6-11-8-16Q-15-14-11-21Z" fill="#ffa7bb"/>
      <circle cy="-34" r="4" fill={red}/>
    </g>;
    default: return null;
  }
}

// Shoe collar at (0, 0). Mirror the same artwork for the left foot.
export function Shoe({ shoes }: { shoes: string }) {
  switch (shoes) {
    case "Loafers": return <g {...line}>
      <path d="M-4-8H4V2H-4Z" fill={cream}/>
      <path d="M-7-1Q0 3 6-1C9 0 19-2 18 8Q8 12-7 9Z" fill="#79422d"/>
      <path d="M7 0 4 4" stroke={gold}/>
      <path d="M-6 9H16" strokeWidth="4"/>
    </g>;
    case "Boots": return <g {...line}>
      <path d="M-8-9Q0-6 7-9L6-1C17-3 21 5 17 9H-7Z" fill="#efa641"/>
      <path d="M3-5 8-4M3-1 8 0M4 3 9 4" strokeWidth="1.8"/>
      <path d="M-7 9H17M-5 11H0M7 11H15" strokeWidth="3.5"/>
    </g>;
    case "Sneakers":
    case "Skates": {
      const skates = shoes === "Skates";
      return <g {...line} transform={skates ? "translate(0 -4)" : undefined}>
        <path d="M-5-10H5V0H-5Z" fill={cream}/>
        <path d="M-7-4Q-3-2 5-5L11 0Q19-1 19 8H-8Z" fill={skates ? blue : red}/>
        <path d="M8-3 4-1M11 0 7 2" stroke={cream} strokeWidth="1.8"/>
        <path d="M10 6Q11-2 16 1Q19 2 19 6Z" fill={cream} strokeWidth="1.5"/>
        <rect x="-9" y="6" width="29" height="5" rx="2.5" fill={cream}/>
        {skates && <g fill={gold}><circle cx="-4" cy="14" r="3.1"/><circle cx="14" cy="14" r="3.1"/></g>}
      </g>;
    }
    default: return null;
  }
}

function Glove({ open }: { open: boolean }) {
  return <g {...line} fill={cream}>
    {open
      ? <path d="M-5 7Q-11 4-11-4Q-10-9-6-4L-7-11Q-6-16-2-12L-1-6V-14Q3-18 5-13L4-5L7-10Q12-12 11-6L8 3Q6 9-5 7Z"/>
      : <path d="M-6 6Q-12 4-9-4Q-9-9-3-8Q0-12 4-8Q12-8 10 1Q10 8 5 7L-3 8Z"/>}
    {open ? <path d="M-5-4Q1-4 2 1" fill="none" strokeWidth="1.6"/> :
      <path d="M-4-7Q-6 0-2 1M3-8Q1-1 4 0" fill="none" strokeWidth="1.6"/>}
    <rect x="-7" y="5" width="14" height="5" rx="2.5"/>
  </g>;
}

export function Arm({ arms, prop, side, x, y, foreground }: {
  arms?: string; prop?: string; side: number; x: number; y: number; foreground: boolean;
}) {
  const holding = side === 1 && prop && prop !== "None";
  if (!holding && (!arms || arms === "None")) return null;
  const raised = !holding && (arms === "Cheer" || (arms === "Wave" && side < 0));
  const stride = arms === "Strut";
  const handX = 60 + side * (holding ? 42 : 44);
  const handY = holding ? (arms === "Cheer" ? 43 : 58) : raised ? 37 : stride ? 54 - side * 6 : 76;
  const curve = raised || holding || (stride && side > 0) ? 82 : 45;
  if (!foreground) return <path d={`M${x} ${y}Q${handX} ${curve} ${handX} ${handY}`}
    stroke={ink} fill="none" strokeWidth="5.5"/>;
  return <g transform={`translate(${handX} ${handY}) scale(.9)`}>
    {holding && <g transform={prop === "Pennant" ? "rotate(-10)" : "rotate(6)"}><Prop prop={prop}/></g>}
    <g transform={`scale(${side} 1) rotate(${raised ? 12 : holding ? 10 : stride && side > 0 ? 40 : 164})`}>
      <Glove open={raised}/>
    </g>
  </g>;
}
