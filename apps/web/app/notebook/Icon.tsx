import type { IconNode } from "lucide";

export function Icon({ shape }: { shape: IconNode }) {
  return <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" fill="none">
    {shape.map(([Tag, attrs], i) => <Tag {...attrs} key={i} />)}
  </svg>;
}
