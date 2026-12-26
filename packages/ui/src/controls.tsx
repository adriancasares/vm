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

export interface ChoiceProps extends ControlProps<string> {
  format?: (option: string) => string;
}

export interface ToggleProps extends ControlProps<boolean> {
  variant?: 'switch' | 'checkbox' | 'button';
}

const field: CSSProperties = { display: 'grid', gap: 6, minWidth: 0, ...typography.control };
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10 };
const caption: CSSProperties = { fontWeight: 500 };
const accentColor = colors.accent;

// Browser engines expose different thumb selectors. Keep them in separate rules.
const thumbSize = 20;
const thumb = `appearance: none; box-sizing: border-box; width: ${thumbSize}px; height: ${thumbSize}px;
  border-radius: 50%; background: ${colors.ink}; border: 2px solid white;
  box-shadow: 0 1px 3px #22252833, 0 0 0 var(--models-slider-halo, 0px) color-mix(in srgb, ${accentColor} 15%, transparent);`;
const sliderStyles = `
  input[data-models-slider]::-webkit-slider-thumb { ${thumb} }
  input[data-models-slider]::-moz-range-thumb { ${thumb} }
  input[data-models-slider]::-moz-range-track { background: transparent; }
  input[data-models-slider]:enabled:is(:hover, :focus-visible) { --models-slider-halo: 4px; }
  input[data-models-slider]:enabled:active { --models-slider-halo: 6px; }
`;

export function Slider({ param, format = String, disabled, className, style }: SliderProps) {
  const { schema, value, setValue } = param;
  const id = useId();
  const formatted = format(value);
  const progress = (value - schema.min) / (schema.max - schema.min);
  return (
    <div className={className} style={{ ...field, ...style }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <label htmlFor={id} style={caption}>{schema.label ?? schema.name}</label>
        <span aria-hidden="true" style={{ ...typography.value, whiteSpace: 'nowrap' }}>{formatted}</span>
      </div>
      <div style={{ position: 'relative', display: 'grid', alignItems: 'center', opacity: disabled ? 0.5 : 1 }}>
        <style>{sliderStyles}</style>
        <div aria-hidden="true" style={{ position: 'absolute', insetInline: thumbSize / 2, height: 6,
          borderRadius: 6, background: colors.line, outline: '1px solid transparent' }}>
          <div style={{ height: '100%', borderRadius: 'inherit', width: progress * 100 + '%', background: colors.highlight }} />
        </div>
        <input id={id} type="range" data-models-slider="" min={schema.min} max={schema.max} step={schema.step}
          value={value} aria-valuetext={formatted} disabled={disabled}
          onChange={event => setValue(event.currentTarget.valueAsNumber)}
          style={{ position: 'relative', appearance: 'none', background: 'transparent', width: '100%',
            minWidth: 0, height: 32, padding: 0, border: 0, margin: 0, borderRadius: 8, outlineOffset: 2, outlineColor: accentColor,
            cursor: disabled ? 'not-allowed' : 'pointer' }} />
      </div>
    </div>
  );
}

function SwitchTrack({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden="true" dir="ltr" style={{ display: 'flex', alignItems: 'center', flexShrink: 0,
      boxSizing: 'border-box', width: 38, height: 22, padding: 2, border: '1px solid transparent',
      borderRadius: 20, background: checked ? colors.highlight : '#727780', transition: 'background 140ms' }}>
      <span style={{ boxSizing: 'border-box', width: 16, height: 16, background: checked ? colors.ink : 'white',
        border: '1px solid transparent', borderRadius: '50%', boxShadow: '0 1px 3px #0003',
        transform: checked ? 'translateX(16px)' : 'none', transition: 'transform 140ms' }} />
    </span>
  );
}

export function Toggle({ param, variant = 'switch', disabled, className, style }: ToggleProps) {
  const { schema, value, setValue } = param;
  const button = variant === 'button';
  const indicatorBorder = !value ? '#727780' : accentColor;
  const state = button ? { 'aria-pressed': value } : { role: variant, 'aria-checked': value };
  return (
    <button type="button" {...state} disabled={disabled} onClick={() => setValue(!value)} className={className}
      style={{ ...field, ...row, border: 0, padding: 0, minHeight: 32, background: 'transparent',
        color: 'inherit', textAlign: 'start', borderRadius: 6, outlineOffset: 3,
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
        ...(button && { padding: '7px 12px', justifyContent: 'center', gap: 7, borderRadius: 20,
          border: `1px solid ${value ? accentColor : '#8b909988'}`,
          background: value ? colors.highlight : 'transparent', color: value ? colors.ink : 'inherit' }), ...style }}>
      {variant === 'switch' ? <SwitchTrack checked={value} /> : (
        <span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', flexShrink: 0,
          boxSizing: 'border-box', width: 18, height: 18, borderRadius: button ? '50%' : 5,
          border: `1.5px solid ${indicatorBorder}`,
          background: value ? colors.highlight : 'transparent', color: colors.ink }}>
          {value && <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8 3.3 3.3L13 4.6" /></svg>}
        </span>
      )}
      <span style={caption}>{schema.label ?? schema.name}</span>
    </button>
  );
}

/** Inline alternative to Select for short lists. Native radios support arrow keys and focus rings. */
export function Segmented({ param, format = String, disabled, className, style }: ChoiceProps) {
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
