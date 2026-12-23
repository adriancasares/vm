import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { SelectList } from './SelectList.tsx';
import type { ChoiceProps } from './controls.tsx';
import { colors, typography } from './theme.ts';

export interface SelectProps extends ChoiceProps {
  /** Filter by label or value as you type. Defaults to true for 12 or more options. */
  searchable?: boolean;
  /** Supply prefiltered options for this query. An empty string opens the list, null closes it. */
  onSearch?: (query: string | null) => void;
  emptyMessage?: string;
  /** Window 44px rows. Defaults to true for lists of 100 or more. */
  virtualize?: boolean;
  /** Render noninteractive content in the trigger and list. format supplies the text label. */
  renderOption?: (option: string, label: string) => ReactNode;
}

export function Select({ param, format = String, renderOption, searchable, onSearch, emptyMessage,
  virtualize, disabled, className, style }: SelectProps) {
  const { schema, value, setValue } = param;
  const { options } = schema;
  const editable = searchable ?? (!!onSearch || options.length >= 12);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: '', time: 0 });
  // Search and highlight are local drafts. Only a selection writes to the host.
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<number | null>(null);
  const open = !disabled && cursor !== null;
  useEffect(() => {
    if (editable) onSearch?.(open ? query : null);
  }, [editable, onSearch, open, query]);
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!editable || !term || onSearch) return options;
    return options.filter(option => option.toLocaleLowerCase().includes(term)
      || format(option).toLocaleLowerCase().includes(term));
  }, [editable, query, options, format, onSearch]);
  const index = Math.min(cursor ?? -1, matches.length - 1);

  const close = useCallback(() => {
    setCursor(null);
    setQuery('');
    typeahead.current.text = '';
  }, []);
  function show() {
    if (!open && !disabled) setCursor(Math.max(0, options.indexOf(value)));
  }
  function choose(option: string) {
    close();
    if (option !== value) setValue(option);
  }

  useLayoutEffect(() => {
    if (disabled) close();
  }, [disabled, close]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLButtonElement>) {
    if (disabled || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (event.key.length !== 1) typeahead.current.text = '';
    const last = matches.length - 1;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        if (!open) show();
        else if (last >= 0) setCursor(event.key === 'ArrowDown' ? Math.min(last, index + 1) : Math.max(0, index - 1));
        break;
      case 'PageDown':
      case 'PageUp':
        if (!open) return;
        if (last >= 0) setCursor(Math.max(0, Math.min(last, index + (event.key === 'PageDown' ? 6 : -6))));
        break;
      case 'Home':
      case 'End':
        if (editable && query) return; // Keep native text navigation while editing.
        setCursor(event.key === 'Home' ? 0 : last);
        break;
      case 'Enter':
      case ' ':
        if (editable && event.key === ' ' && open) return;
        if (!open) show();
        else if (index >= 0) choose(matches[index]);
        break;
      case 'Escape':
        if (!open) return;
        event.stopPropagation();
        close();
        break;
      default: {
        if (event.key.length !== 1 || event.altKey) return;
        if (editable) {
          if (!open) input.current?.select();
          return;
        }
        const now = Date.now();
        const key = event.key.toLocaleLowerCase();
        const previous = now - typeahead.current.time < 600 ? typeahead.current.text : '';
        const text = previous === key ? key : previous + key;
        typeahead.current = { text, time: now };
        // Repeated initials cycle through matches. Longer prefixes include the current match.
        const start = (open ? index : options.indexOf(value)) + (text.length === 1 ? 1 : 0);
        for (let i = 0; i < options.length; i++) {
          const next = (start + i) % options.length;
          if (format(options[next]).toLocaleLowerCase().startsWith(text)) {
            setCursor(next);
            break;
          }
        }
      }
    }
    event.preventDefault();
  }

  function content(option: string, label: string) {
    return <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, overflowWrap: 'anywhere' }}>
      {renderOption ? renderOption(option, label) : label}
    </span>;
  }

  const control = {
    id, disabled, role: 'combobox', 'aria-labelledby': id + '-label', 'aria-expanded': open,
    'aria-controls': open ? id + '-list' : undefined,
    'aria-activedescendant': index >= 0 && open ? id + '-' + index : undefined,
    onKeyDown, onBlur: close,
  };
  const selected = format(value);
  const frame: CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minWidth: 0,
    padding: '8px 11px', minHeight: 38, boxSizing: 'border-box', width: '100%', font: 'inherit',
    borderRadius: 8, border: `1px solid ${open ? colors.accent : '#8b909988'}`, textAlign: 'start',
    background: 'Canvas', color: 'CanvasText', opacity: disabled ? 0.5 : 1, outlineOffset: 2,
  };
  const chevron = (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor"
      fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
      style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : undefined }}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
  return (
    <div className={className} style={{ display: 'grid', gap: 6, minWidth: 0, ...typography.control, ...style }}>
      <label id={id + '-label'} htmlFor={id} style={{ fontWeight: 600 }}>{schema.label ?? schema.name}</label>
      <div ref={trigger} style={{ minWidth: 0 }}>
        {editable ? (
          <div style={{ ...frame, position: 'relative' }}>
            <span aria-hidden="true" style={{ minWidth: 0, visibility: open ? 'hidden' : undefined }}>
              {content(value, selected)}
            </span>
            <input ref={input} {...control} type="text" autoComplete="off" spellCheck={false} aria-autocomplete="list"
              value={open ? query : selected} placeholder="Search…" onFocus={show} onClick={show}
              onChange={event => { setQuery(event.currentTarget.value); setCursor(0); }}
              style={{ position: 'absolute', inset: 0, width: '100%', boxSizing: 'border-box', borderRadius: 'inherit',
                padding: '0 38px 0 11px', border: 0, background: 'transparent', font: 'inherit', outlineOffset: 2,
                outline: open ? `2px solid color-mix(in srgb, ${colors.accent} 30%, transparent)` : undefined,
                color: open ? 'inherit' : 'transparent', cursor: disabled ? 'not-allowed' : 'text' }} />
            <button type="button" tabIndex={-1} disabled={disabled} aria-label={open ? 'Close options' : 'Show options'}
              onMouseDown={event => event.preventDefault()} onClick={() => {
                if (open) close();
                else {
                  input.current?.focus({ preventScroll: true });
                  show();
                }
              }} style={{ position: 'relative', display: 'flex', margin: -8, padding: 8, border: 0,
                background: 'transparent', color: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer' }}>
              {chevron}
            </button>
          </div>
        ) : (
          <button {...control} type="button" onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            if (open) close();
            else show();
          }} style={{ ...frame, cursor: disabled ? 'not-allowed' : 'pointer' }}>
            {content(value, selected)}
            {chevron}
          </button>
        )}
      </div>
      {open && <SelectList id={id} anchor={trigger} matches={matches} index={index} value={value}
        virtualize={virtualize ?? options.length >= 100} format={format} content={content}
        highlight={setCursor} choose={choose} close={close} emptyMessage={emptyMessage} />}
    </div>
  );
}
