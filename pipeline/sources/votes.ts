import type { TableInfo } from "@models/data";
import type { TableFragment } from "./contract.ts";

export interface Votes {
  id: string;
  dem: number;
  rep: number;
  other: number;
  total: number;
}

export function voteTable(metadata: Omit<TableInfo, "columns" | "file">, votes: Votes[]): TableFragment {
  const rows = votes.map(({ id, dem, rep, other, total }) => {
    if (![dem, rep, other, total].every(n => Number.isSafeInteger(n) && n >= 0) || dem + rep + other !== total) {
      throw new Error(`${metadata.id}: invalid vote counts for ${id}`);
    }
    return { id, dem, rep, other, total, margin: total ? (dem - rep) / total : null };
  });
  return {
    metadata: {
      ...metadata,
      columns: {
        id: { kind: "id", description: "Reporting unit", units: "identifier" },
        dem: { kind: "count", description: "Democratic votes", units: "votes" },
        rep: { kind: "count", description: "Republican votes", units: "votes" },
        other: { kind: "count", description: "Other votes", units: "votes" },
        total: { kind: "count", description: "Total votes", units: "votes" },
        margin: { kind: "fraction", description: "(Democratic − Republican) / total votes", units: "share" },
      },
    },
    rows,
  };
}
