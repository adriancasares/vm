export const number = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
export const percent = (value: number) => new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(value);
export const marginLabel = (margin: number) => Math.abs(margin) < .000005 ? 'Tied' : `${margin > 0 ? 'D' : 'R'} +${(Math.abs(margin) * 100).toFixed(1)}`;
/** Margin change, e.g. "D +3.2" / "R +1.0"; "No change" under 0.05 points. */
export const shiftLabel = (shift: number) => Math.abs(shift) < .0005 ? 'No change' : `${shift > 0 ? 'D' : 'R'} +${(Math.abs(shift) * 100).toFixed(1)}`;
