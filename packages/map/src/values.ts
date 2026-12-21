import type { Geometry, Level } from './geometry/types.ts';
import { warn } from './dev.ts';
import { stateFips } from './ids.ts';

type Value = number | null | undefined;

/**
 * Per-unit values in any of the accepted forms. Keys may be any spelling of an
 * id that `canonicalId` understands (`'TX'` or `'48'`, `'TX-07'` or `'4807'`).
 * Functions get the geometry id. A typed array or number[] must be in the order
 * of the level's national shapes (`useGeometry(level).geometry.ids`); it is the fast path.
 */
export type Values =
  | Readonly<Record<string, Value>>
  | ReadonlyMap<string, Value>
  | ((id: string) => Value)
  | ArrayLike<number>;

export const isArrayValues = (v: Values): v is ArrayLike<number> => Array.isArray(v) || ArrayBuffer.isView(v);

/** The geometry id for any accepted spelling at `level`; unknown spellings pass through. */
export function canonicalId(level: Level, id: string): string {
  if (level === 'state') return stateFips(id) ?? id;
  if (level === 'cd') {
    const m = /^([a-z]{2})-?(\d{1,2}|al)$/i.exec(id);
    const fips = m && stateFips(m[1]);
    if (fips) return fips + (m[2].toLowerCase() === 'al' ? '00' : m[2].padStart(2, '0'));
    return id;
  }
  return /^\d{4}$/.test(id) ? `0${id}` : id;
}

const indexCache = new WeakMap<Geometry, Map<string, number>>();
/** Feature index by id. */
export function indexOf(g: Geometry): Map<string, number> {
  let index = indexCache.get(g);
  if (!index) {
    index = new Map(g.ids.map((id, i) => [id, i]));
    indexCache.set(g, index);
  }
  return index;
}

const normalized = new WeakMap<object, WeakMap<Geometry, Float32Array>>();

/**
 * Values aligned to `g.ids`; NaN where a unit has none. Cached by the identity of
 * `values` and `g`. Arrays are in the order of the national shapes for the level;
 * pass those as `order` when `g` is a state detail file.
 */
export function normalizeValues(values: Values, g: Geometry, order: Geometry = g): Float32Array {
  let byGeometry = normalized.get(values);
  const cached = byGeometry?.get(g);
  if (cached) return cached;
  const out = new Float32Array(g.ids.length).fill(NaN);
  const put = (key: string, v: Value) => {
    if (v == null) return;
    // Values only ever fill geography levels, never water.
    const i = indexOf(g).get(canonicalId(g.level as Level, key));
    if (i !== undefined) out[i] = v;
  };
  if (typeof values === 'function') {
    for (let i = 0; i < out.length; i++) out[i] = values(g.ids[i]) ?? NaN;
  } else if (isArrayValues(values)) {
    if (values.length !== order.ids.length) {
      warn(`values has ${values.length} entries but the ${g.level} shapes have ${order.ids.length}. Arrays must follow useGeometry('${g.level}').geometry.ids; otherwise key values by id.`);
    } else if (order === g) {
      out.set(values);
    } else {
      for (let i = 0; i < order.ids.length; i++) put(order.ids[i], values[i]);
    }
  } else if (values instanceof Map) {
    for (const [k, v] of values) put(k, v);
  } else {
    for (const k in values) put(k, (values as Record<string, Value>)[k]);
  }
  if (!byGeometry) normalized.set(values, (byGeometry = new WeakMap()));
  byGeometry.set(g, out);
  return out;
}

const same = (a: Value, b: Value) => a === b || (Number.isNaN(a) && Number.isNaN(b));

/** Same contents in the same form. Functions only equal themselves. */
export function sameValues(a: Values | undefined, b: Values | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a === 'function' || typeof b === 'function') return false;
  if (isArrayValues(a) || isArrayValues(b)) {
    if (!isArrayValues(a) || !isArrayValues(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false;
    for (const [k, v] of a) if (!same(v, b.get(k))) return false;
    return true;
  }
  const ra = a as Record<string, Value>, rb = b as Record<string, Value>;
  const keys = Object.keys(ra);
  if (keys.length !== Object.keys(rb).length) return false;
  return keys.every(k => same(ra[k], rb[k]));
}
