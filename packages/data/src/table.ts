import type { Table } from "@uwdata/flechette";
import type { GeographyRef, Level, TableInfo } from "./manifest.ts";

function values(table: Table, name: string): ArrayLike<unknown> {
  const col = table.getChild(name);
  if (!col) throw new Error(`Missing Arrow column: ${name}`);
  return col.toArray();
}

function strings(table: Table, name: string) {
  return Array.from(values(table, name), value => {
    if (typeof value !== "string" || !value) throw new Error(`Expected a nonempty string in ${name}`);
    return value;
  });
}

/** The Arrow geography file defines canonical order for this release, independent of shape order. */
export class Geography implements GeographyRef {
  readonly ids: readonly string[];
  readonly names: readonly string[];
  readonly parentIndex: Int32Array;
  readonly attrs: Readonly<Record<string, ArrayLike<unknown>>>;
  private readonly index = new Map<string, number>();

  constructor(
    readonly level: Level,
    readonly vintage: string,
    table: Table,
    readonly parent?: Geography,
  ) {
    this.ids = strings(table, "id");
    this.names = strings(table, "name");
    this.ids.forEach((id, i) => {
      if (this.index.has(id)) throw new Error(`${level}: duplicate id ${id}`);
      this.index.set(id, i);
    });
    this.parentIndex = parent ? Int32Array.from(strings(table, "parent"), (id, i) => {
      const p = parent.indexOf(id);
      if (p < 0 || !this.ids[i].startsWith(id)) throw new Error(`${level} ${this.ids[i]}: invalid parent ${id}`);
      return p;
    }) : new Int32Array();
    this.attrs = Object.fromEntries(table.names
      .filter(name => !["id", "parent", "name"].includes(name))
      .map(name => [name, values(table, name)]));
  }

  indexOf(id: string) {
    return this.index.get(id) ?? -1;
  }

  /** Map-ready values by ID. Entries without known values are omitted. */
  keyed(column: Float64Array): Record<string, number> {
    if (column.length !== this.ids.length) throw new Error("Unaligned column");
    const out: Record<string, number> = Object.create(null);
    this.ids.forEach((id, i) => {
      if (Number.isFinite(column[i])) out[id] = column[i];
    });
    return out;
  }
}

/** Columns in geography order. The row mask distinguishes a missing row from a null cell. */
export class AlignedTable {
  readonly present: Uint8Array;
  private readonly numbers = new Map<string, Float64Array>();
  private readonly categories = new Map<string, (string | null)[]>();

  constructor(readonly info: TableInfo, readonly geography: Geography, table: Table) {
    if (info.geography.level !== geography.level || info.geography.vintage !== geography.vintage) {
      throw new Error(`${info.id}: incompatible geography`);
    }
    const length = geography.ids.length;
    this.present = new Uint8Array(length);
    const index = strings(table, "id").map(id => {
      const i = geography.indexOf(id);
      if (i < 0) throw new Error(`${info.id}: unknown id ${id}`);
      if (this.present[i]) throw new Error(`${info.id}: duplicate id ${id}`);
      this.present[i] = 1;
      return i;
    });
    if (info.coverage === "complete" && index.length !== length) {
      throw new Error(`${info.id}: incomplete coverage`);
    }
    for (const [name, { kind }] of Object.entries(info.columns)) {
      const source = values(table, name);
      if (kind === "count" || kind === "fraction") {
        const output = new Float64Array(length).fill(NaN);
        index.forEach((i, row) => {
          const value = source[row];
          if (value === null) return;
          if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${info.id}: invalid number in ${name}`);
          output[i] = value;
        });
        this.numbers.set(name, output);
      } else {
        const output = new Array<string | null>(length).fill(null);
        index.forEach((i, row) => {
          const value = source[row];
          if (value !== null && typeof value !== "string") throw new Error(`${info.id}: invalid string in ${name}`);
          output[i] = value;
        });
        this.categories.set(name, output);
      }
    }
  }

  col(name: string): Float64Array {
    const values = this.numbers.get(name);
    if (!values) throw new Error(`${this.info.id}: no numeric column ${name}`);
    return values;
  }

  strings(name: string): readonly (string | null)[] {
    const values = this.categories.get(name);
    if (!values) throw new Error(`${this.info.id}: no string column ${name}`);
    return values;
  }

  byId(name: string) {
    return this.geography.keyed(this.col(name));
  }
}
