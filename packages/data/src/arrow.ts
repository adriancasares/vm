import { tableFromIPC, Type } from "@uwdata/flechette";

export type ArrowCell = string | number | boolean | null;
export interface ArrowTable {
  columns: string[];
  rows: Record<string, ArrowCell>[];
  total: number;
}

function cell(value: unknown, column: string): ArrowCell {
  if (typeof value === "bigint") {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw Error(`Unsafe integer in ${column}. Export as text to preserve precision.`);
    return number;
  }
  if (value === null || typeof value === "string" || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value))) return value;
  throw Error(`Invalid Arrow value in ${column}`);
}

const scalars = new Set<number>([Type.Null, Type.Bool, Type.Int, Type.Float, Type.Utf8, Type.LargeUtf8, Type.Utf8View]);

/** Read a flat Arrow IPC table in source order, without any geographic ID requirement.
 * The limit bounds materialized rows for previews. total covers the entire file. */
export function readArrowTable(bytes: Uint8Array, limit = Infinity): ArrowTable {
  if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0)) throw Error("Invalid preview limit");
  const table = tableFromIPC(bytes, { useBigInt: true });
  const columns = table.schema.fields.map(({ name, type }) => {
    const scalar = type.typeId === Type.Dictionary ? type.dictionary : type;
    if (!scalars.has(scalar.typeId)) throw Error(`Unsupported Arrow type in ${name}`);
    return name;
  });
  if (!columns.length || columns.some(name => !name.trim()) || new Set(columns).size !== columns.length) {
    throw Error("Use unique, nonempty Arrow column names");
  }
  const total = table.numRows;
  if (table.children.some(column => column.length !== total)) throw Error("Inconsistent Arrow column lengths");
  const rows = Array.from({ length: Math.min(limit, total) }, (_, i) =>
    Object.fromEntries(columns.map((name, j) => [name, cell(table.getChildAt(j).get(i), name)])));
  return { columns, rows, total };
}
