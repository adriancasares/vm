import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { ChoiceProps } from './controls.tsx';
import { colors, typography } from './theme.ts';

export interface SelectProps extends ChoiceProps {
  /** Filter by label or value as you type. Defaults to true for 12 or more options. */
  searchable?: boolean;
  /** Render noninteractive content in the trigger and list. format supplies the text label. */
  renderOption?: (option: string, label: string) => ReactNode;
}

// Keep the popup in the same theme but above clipping ancestors, even in small frames.
function positionList(button: HTMLElement, list: HTMLDivElement) {
  const view = button.ownerDocument.defaultView!;
  if (list.isConnected) list.showPopover?.();
  function place() {
    const box = button.getBoundingClientRect();
    const above = box.top - 10;
    const below = view.innerHeight - box.bottom - 10;
    list.style.width = box.width + 'px';
    const flip = below < Math.min(list.scrollHeight + 2, 280) && above > below;
    list.style.left = Math.max(0, Math.min(box.left, view.innerWidth - box.width)) + 'px';
    list.style.maxHeight = Math.max(0, Math.min(280, flip ? above : below)) + 'px';
    list.style.top = (flip ? box.top - list.offsetHeight - 4 : box.bottom + 4) + 'px';
  }
  place();
  const observer = new ResizeObserver(place);
  observer.observe(button);
  observer.observe(list);
  view.addEventListener('resize', place);
  view.addEventListener('scroll', place, true);
  return () => {
    observer.disconnect();
    view.removeEventListener('resize', place);
    view.removeEventListener('scroll', place, true);
  };
}

export function Select({ param, format = String, renderOption, searchable, disabled, className, style }: SelectProps) {
  const { schema, value, setValue } = param;
  const { options } = schema;
  const editable = searchable ?? options.length >= 12;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: '', time: 0 });
  // Search and highlight are local drafts. Only a selection writes to the host.
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<number | null>(null);
  const open = !disabled && cursor !== null;
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!editable || !term) return options;
    return options.filter(option => option.toLocaleLowerCase().includes(term)
      || format(option).toLocaleLowerCase().includes(term));
  }, [editable, query, options, format]);
  const index = Math.min(cursor ?? -1, matches.length - 1);

  function close() {
    setCursor(null);
    setQuery('');
    typeahead.current.text = '';
  }
  function show() {
    if (!open && !disabled) setCursor(options.indexOf(value));
  }
  function choose(option: string) {
    close();
    if (option !== value) setValue(option);
  }

  useLayoutEffect(() => {
    if (!open) {
      if (disabled) close();
      return;
    }
    const button = trigger.current!;
    const popup = list.current!;
    const cleanup = positionList(button, popup);
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!button.contains(target) && !popup.contains(target)) close();
    }
    button.ownerDocument.addEventListener('pointerdown', outside, true);
    return () => {
      cleanup();
      button.ownerDocument.removeEventListener('pointerdown', outside, true);
    };
  }, [open, disabled]);

  useLayoutEffect(() => {
    if (!open) return;
    const popup = list.current!;
    if (index < 0) return;
    const item = popup.children[index] as HTMLElement;
    if (item.offsetTop < popup.scrollTop) popup.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > popup.scrollTop + popup.clientHeight) {
      popup.scrollTop = item.offsetTop + item.offsetHeight - popup.clientHeight;
    }
  }, [open, index, matches]);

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
                padding: '0 38px 0 11px', border: 0, background: 'transparent', font: 'inherit', outlineOffset: 3,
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
      {open && <div ref={list} id={id + '-list'} role="listbox" aria-labelledby={id + '-label'}
        popover="manual" onMouseDown={event => event.preventDefault()}
        style={{ position: 'fixed', inset: 'auto', zIndex: 1000, margin: 0, padding: 4, maxWidth: '100vw',
          boxSizing: 'border-box', overflowY: 'auto', overscrollBehavior: 'contain', background: 'Canvas',
          color: 'CanvasText', border: '1px solid #8b909955', borderRadius: 10, boxShadow: '0 6px 22px #132a2126' }}>
        {!matches.length && <div role="status" style={{ padding: '8px 10px' }}>No matches</div>}
        {matches.map((option, i) => {
          const label = format(option);
          return <div key={option} role="option" id={id + '-' + i} aria-label={label} aria-selected={option === value}
            onPointerMove={event => { if (event.pointerType !== 'touch') setCursor(i); }}
            onClick={() => choose(option)}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              borderRadius: 6, padding: '8px 10px', cursor: 'pointer',
              outline: i === index ? '1px solid transparent' : undefined,
              background: i === index ? 'color-mix(in srgb, currentColor 9%, Canvas)' : undefined }}>
            {content(option, label)}
            {option === value && <span aria-hidden="true" style={{ fontWeight: 700 }}>✓</span>}
          </div>;
        })}
      </div>}
    </div>
  );
}
