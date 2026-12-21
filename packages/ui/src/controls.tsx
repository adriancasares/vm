import { useId, type CSSProperties } from 'react';
import { colors, typography } from './theme.ts';
import type { Param } from './param.ts';

interface ControlProps<T extends number | string | boolean> {
  param: Param<T>;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

export interface SliderProps extends ControlProps<number> {
  format?: (value: number) => string;
}

export interface SelectProps extends ControlProps<string> {
  format?: (option: string) => string;
}

export type ToggleProps = ControlProps<boolean>;

const field: CSSProperties = { display: 'grid', gap: 6, minWidth: 0, ...typography.control };
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10 };
const caption: CSSProperties = { fontWeight: 600 };
const accentColor = colors.accent;

export function Slider({ param, format = String, disabled, className, style }: SliderProps) {
  const { schema, value, setValue } = param;
  const id = useId();
  const formatted = format(value);
  return (
    <div className={className} style={{ ...field, ...style }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <label htmlFor={id} style={caption}>{schema.label ?? schema.name}</label>
        <span aria-hidden="true" style={{ ...typography.value, whiteSpace: 'nowrap' }}>{formatted}</span>
      </div>
      <input id={id} type="range" min={schema.min} max={schema.max} step={schema.step}
        value={value} aria-valuetext={formatted} disabled={disabled}
        onChange={event => setValue(event.currentTarget.valueAsNumber)}
        style={{ accentColor, width: '100%', minWidth: 0, height: 24, margin: 0 }} />
    </div>
  );
}

export function Select({ param, format = String, disabled, className, style }: SelectProps) {
  const { schema, value, setValue } = param;
  return (
    <label className={className} style={{ ...field, ...style }}>
      <span style={caption}>{schema.label ?? schema.name}</span>
      <select value={value} disabled={disabled} onChange={event => setValue(event.currentTarget.value)}
        style={{ padding: '7px 10px', font: 'inherit', minWidth: 0, borderRadius: 6, border: '1px solid #8b909966' }}>
        {schema.options.map(option => <option key={option} value={option}>{format(option)}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ param, disabled, className, style }: ToggleProps) {
  const { schema, value, setValue } = param;
  return (
    <button type="button" role="switch" aria-checked={value} disabled={disabled}
      onClick={() => setValue(!value)} className={className}
      style={{ ...field, ...row, border: 0, padding: 0, minHeight: 32, background: 'transparent',
        color: 'inherit', textAlign: 'start', borderRadius: 6, outlineOffset: 3,
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, ...style }}>
      <span aria-hidden="true" dir="ltr" style={{ display: 'flex', alignItems: 'center', flexShrink: 0,
        boxSizing: 'border-box', width: 38, height: 22, padding: 2, border: '1px solid transparent',
        borderRadius: 20, background: value ? accentColor : '#727e79', transition: 'background 140ms' }}>
        <span style={{ boxSizing: 'border-box', width: 16, height: 16, background: 'white',
          border: '1px solid transparent', borderRadius: '50%', boxShadow: '0 1px 3px #0003',
          transform: value ? 'translateX(16px)' : 'none', transition: 'transform 140ms' }} />
      </span>
      <span style={caption}>{schema.label ?? schema.name}</span>
    </button>
  );
}

/** Inline alternative to Select for short lists. Native radios support arrow keys and focus rings. */
export function Segmented({ param, format = String, disabled, className, style }: SelectProps) {
  const { schema, value, setValue } = param;
  const name = useId();
  return (
    <fieldset disabled={disabled} className={className} style={{ ...field, border: 0, padding: 0, margin: 0, ...style }}>
      <legend style={{ ...caption, padding: 0, marginBottom: 6 }}>{schema.label ?? schema.name}</legend>
      <div style={{ ...row, gap: 4, flexWrap: 'wrap' }}>
        {schema.options.map(option => (
          <label key={option} style={{ ...row, gap: 6, borderRadius: 6, padding: '7px 10px',
            border: `1px solid ${option === value ? accentColor : '#8b909966'}` }}>
            <input type="radio" name={name} value={option} checked={option === value}
              onChange={() => setValue(option)} style={{ accentColor, margin: 0 }} />
            {format(option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
