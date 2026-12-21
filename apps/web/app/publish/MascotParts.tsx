export const ink = "#1d312d";

// The brows, lids and mouth move together. Keep the marks legible at card size.
export function Face({ face, weight = 1 }: { face: string; weight?: number }) {
  const strokes = { fill: "none", stroke: ink, strokeWidth: 2.9 * weight, strokeLinecap: "round" } as const;
  switch (face) {
    case "Happy": return <g {...strokes}>
      <path d="M-11-4v3m22-3v3" strokeWidth={4.4 * weight}/>
      <path d="M-7 6Q0 14 8 5"/>
    </g>;
    case "Side-eye": return <g {...strokes}>
      <path d="M-17-9q6-5 12-2M6-7l10 2" strokeWidth={2.4 * weight}/>
      <path d="M-14-3v2M8-1v2" strokeWidth={4.4 * weight}/>
      <path d="M-6 9Q1 10 7 6"/>
    </g>;
    case "Laugh": return <g {...strokes}>
      <path d="M-16-1q5-8 11-1M5-2q6-7 11 1"/>
      <path d="M-8 5Q1 7 9 4C6 15-5 16-8 5Z" fill={ink} strokeWidth={1.6 * weight}/>
    </g>;
    case "Wink": return <g {...strokes}>
      <path d="M-11-5v4" strokeWidth={4.4 * weight}/>
      <path d="M6-1q5-5 10-1M-6 7Q3 13 10 4"/>
    </g>;
    case "Worried": return <g {...strokes}>
      <path d="M-16-7q7 0 10-5M6-12q4 5 10 5" strokeWidth={2.4 * weight}/>
      <path d="M-10-2v3M10-2v3" strokeWidth={4.4 * weight}/>
      <path d="M-6 10Q0 5 6 10"/>
    </g>;
    case "Surprised": return <g {...strokes}>
      <path d="M-16-10q5-5 10-2M6-12q5-3 10 2" strokeWidth={2.4 * weight}/>
      <path d="M-11-4v3M11-4v3" strokeWidth={4.4 * weight}/>
      <ellipse cy="8" rx="3" ry="4"/>
    </g>;
    case "Sleepy": return <g {...strokes}>
      <path d="M-16-3q5 6 11 0M5-3q6 6 11 0M-4 8h8"/>
    </g>;
    default: return null;
  }
}

export function Hat({ hat }: { hat: string }) {
  const outline = { stroke: ink, strokeWidth: 1.9, strokeLinejoin: "round", strokeLinecap: "round" } as const;
  switch (hat) {
    case "Cap": return <g {...outline} fill="#557da0">
      <path d="M-17 0Q-17-17 0-17T16 0Z"/>
      <path d="M0-17Q-9-13-8-1M-2-18H1" fill="none"/>
      <path d="M-16-1H6Q12-1 6 2L-23 4Q-28 3-16-1Z" fill="#395e7b"/>
    </g>;
    case "Cowboy": return <g {...outline} fill="#d8a36b">
      <path d="M-17-1-13-17Q-12-22-5-19Q0-16 6-19T14-16L17-1Z"/>
      <path d="M-15-9Q0-6 15-9L16-2H-16Z" fill="#90583b"/>
      <path d="M-24-7Q0 2 24-7Q22 6 0 5T-24-7Z"/>
    </g>;
    case "Crown": return <g {...outline} fill="#e8af44">
      <path d="M-16 2-21-17-9-10 0-21 9-10 21-17 16 2Z"/>
      <path d="M-16-3H16"/>
      <path d="m0-14 3 4-3 4-3-4Z" fill={ink} stroke="none"/>
    </g>;
    case "Beanie": return <g {...outline} fill="#c76850">
      <path d="M-17-3Q-17-19 0-19T17-3Z"/>
      <path d="M-6-6Q-5-15-2-18M6-6Q5-15 2-18" strokeWidth="1.4" fill="none"/>
      <rect x="-19" y="-7" width="38" height="10" rx="3"/>
      <rect x="-13" y="-5" width="7" height="6" rx="1" fill="#fff6dd" strokeWidth="1.2"/>
    </g>;
    default: return null;
  }
}
