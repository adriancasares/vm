import { Children, createContext, useContext, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Level } from '../geometry/types.ts';
import type { Palette } from '../palette.ts';
import type { Order, Registration, Registry, Scope } from './registry.ts';

export interface MapContextValue {
  registry: Registry;
  /** The map's level; the default for layers. */
  geography: Level;
  palette: Palette;
  /** Focused state FIPS or metro id. */
  focus: string | undefined;
  /** The focused state, or every state a focused metro overlaps. */
  focusStates: ReadonlySet<string> | undefined;
  setFocus: (focus: string | undefined) => void;
}

export const MapContext = createContext<MapContextValue | null>(null);

export function useMapContext(component: string): MapContextValue {
  const ctx = useContext(MapContext);
  if (!ctx) throw new Error(`<${component}> must be inside a <Map>.`);
  return ctx;
}

export const ScopeContext = createContext<Scope>([]);

const OrderContext = createContext<Order>([]);

/**
 * Gives each child its index in the tree, so registrations sort in JSX order even
 * when they mount later. Components inside a custom wrapper share its index and
 * fall back to mount order among themselves.
 */
export function Ordered({ children }: { children?: ReactNode }) {
  const parent = useContext(OrderContext);
  // Reuse each index's array so the context value stays stable across renders.
  const cache = useRef<{ parent: Order; paths: Order[] }>({ parent, paths: [] });
  if (cache.current.parent !== parent) cache.current = { parent, paths: [] };
  const paths = cache.current.paths;
  return Children.map(children, (child, i) => (
    <OrderContext.Provider value={(paths[i] ??= [...parent, i])}>{child}</OrderContext.Provider>
  ));
}

/** Register with the nearest map while mounted; re-registers when `build`'s output would change (`deps`). */
export function useRegistration(component: string, build: (base: { key: string; scope: Scope; order: Order }) => Registration | undefined, deps: readonly unknown[]) {
  const { registry } = useMapContext(component);
  const scope = useContext(ScopeContext);
  const order = useContext(OrderContext);
  const key = useId();
  useLayoutEffect(() => {
    const reg = build({ key, scope, order });
    if (reg) registry.set(reg);
    else registry.delete(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, key, scope, order, ...deps]);
  useLayoutEffect(() => () => registry.delete(key), [registry, key]);
}
