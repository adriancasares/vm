import type { ModelsHost, ParamSchema, ParamValue } from '@models/protocol';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';

// A page can embed several independent sets of controls, even with identical names.
export const ParamHostContext = createContext<Pick<ModelsHost, 'register' | 'get' | 'set' | 'subscribe'> | null>(null);

export interface Param<T extends ParamValue> {
  value: T;
  setValue(value: T): void;
  schema: Extract<ParamSchema, { default: T }>;
}

type Label = { label?: string };
type NumberOptions = Label & { min: number; max: number; step?: number };
type EnumOptions = Label & { options: readonly string[] };

function accepts(schema: ParamSchema, value: ParamValue | undefined): value is ParamValue {
  switch (schema.kind) {
    case 'boolean': return typeof value === 'boolean';
    case 'enum': return typeof value === 'string' && schema.options.includes(value);
    case 'number': {
      if (typeof value !== 'number' || value < schema.min || value > schema.max) return false;
      const steps = (value - schema.min) / schema.step;
      return Math.abs(steps - Math.round(steps)) < 1e-8;
    }
  }
}

function declare(name: string, initial: ParamValue, options: NumberOptions | EnumOptions | Label): ParamSchema {
  if (!name.trim()) throw new Error('Parameter name cannot be empty');
  const base = { name, label: options.label };
  if (typeof initial === 'boolean') return { ...base, kind: 'boolean', default: initial };
  if (typeof initial === 'string') {
    if (!('options' in options) || !options.options.includes(initial)
      || new Set(options.options).size !== options.options.length) {
      throw new Error(`${name} needs distinct options including its default`);
    }
    return { ...base, kind: 'enum', default: initial, options: options.options };
  }
  if (!('min' in options)) throw new Error(`${name} needs min and max`);
  const { min, max, step = 1 } = options;
  const schema = { ...base, kind: 'number', default: initial, min, max, step } as const;
  if (![min, max, step].every(Number.isFinite) || max <= min || step <= 0 || !accepts(schema, initial)) {
    throw new Error(`${name} needs a finite range, a positive step and a default on that step`);
  }
  return schema;
}

export function useParam(name: string, initial: number, options: NumberOptions): Param<number>;
export function useParam(name: string, initial: string, options: EnumOptions): Param<string>;
export function useParam(name: string, initial: boolean, options?: Label): Param<boolean>;
export function useParam(name: string, initial: ParamValue, options: NumberOptions | EnumOptions | Label = {}): {
  value: ParamValue; setValue(value: ParamValue): void; schema: ParamSchema;
} {
  const host = useContext(ParamHostContext) ?? globalThis.__models;
  // Inline option arrays are common in artifacts. Reregister only when the declaration changes.
  const declaration = declare(name, initial, options);
  const key = JSON.stringify(declaration);
  const schema = useMemo(() => declaration, [key]);
  useLayoutEffect(() => host?.register(schema), [host, schema]);

  const [local, setLocal] = useState({ name, value: initial });
  const subscribe = useCallback((notify: () => void) => host?.subscribe(name, notify) ?? (() => {}), [host, name]);
  const snapshot = () => host ? host.get(name) : local.name === name ? local.value : undefined;
  const current = useSyncExternalStore(subscribe, snapshot, () => initial);
  const setValue = useCallback((value: ParamValue) => {
    if (!accepts(schema, value)) throw new Error(`Invalid value for ${name}`);
    if (host) host.set(name, value);
    else setLocal({ name, value });
  }, [host, name, schema]);
  return { schema, value: accepts(schema, current) ? current : initial, setValue };
}
