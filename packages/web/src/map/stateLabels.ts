/** Label variants per state, longest first. The map picks the longest one that fits the state's on-screen width. */
const VARIANTS: Record<string, string[]> = {
  AL: ['Ala.', 'AL'], AK: ['Alas.', 'AK'], AZ: ['Ariz.', 'AZ'], AR: ['Ark.', 'AR'], CA: ['Calif.', 'Cal.', 'CA'],
  CO: ['Colo.', 'CO'], CT: ['Conn.', 'CT'], DE: ['Del.', 'DE'], DC: ['D.C.', 'DC'], FL: ['Fla.', 'FL'],
  GA: ['Ga.', 'GA'], HI: ['Haw.', 'HI'], ID: ['Idaho', 'Ida.', 'ID'], IL: ['Ill.', 'IL'], IN: ['Ind.', 'IN'],
  IA: ['Iowa', 'IA'], KS: ['Kan.', 'KS'], KY: ['Ky.', 'KY'], LA: ['La.', 'LA'], ME: ['Maine', 'Me.', 'ME'],
  MD: ['Md.', 'MD'], MA: ['Mass.', 'MA'], MI: ['Mich.', 'MI'], MN: ['Minn.', 'MN'], MS: ['Miss.', 'MS'],
  MO: ['Mo.', 'MO'], MT: ['Mont.', 'MT'], NE: ['Neb.', 'NE'], NV: ['Nev.', 'NV'], NH: ['N.H.', 'NH'],
  NJ: ['N.J.', 'NJ'], NM: ['N.M.', 'NM'], NY: ['N.Y.', 'NY'], NC: ['N.C.', 'NC'], ND: ['N.D.', 'ND'],
  OH: ['Ohio', 'OH'], OK: ['Okla.', 'OK'], OR: ['Ore.', 'OR'], PA: ['Penn.', 'Pa.', 'PA'], RI: ['R.I.', 'RI'],
  SC: ['S.C.', 'SC'], SD: ['S.D.', 'SD'], TN: ['Tenn.', 'TN'], TX: ['Texas', 'Tex.', 'TX'], UT: ['Utah', 'UT'],
  VT: ['Vt.', 'VT'], VA: ['Va.', 'VA'], WA: ['Wash.', 'WA'], WV: ['W.Va.', 'WV'], WI: ['Wis.', 'WI'], WY: ['Wyo.', 'WY'],
};

// Rough glyph widths for 10px bold Arial; periods are narrow.
const textWidth = (text: string) => [...text].reduce((w, c) => w + (c === '.' ? 3 : 6.5), 0);

export function stateLabel(abbr: string, widthPx: number) {
  const variants = VARIANTS[abbr] ?? [abbr];
  return variants.find(v => textWidth(v) <= widthPx - 6) ?? variants[variants.length - 1];
}
