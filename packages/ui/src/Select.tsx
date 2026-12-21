import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ChoiceProps } from './controls.tsx';
import { colors, typography } from './theme.ts';

export interface SelectProps extends ChoiceProps {
  /** Render noninteractive content in the trigger and list. format supplies the text label. */
  renderOption?: (option: string, label: string) => ReactNode;
}

// Keep the popup in the same theme but above clipping ancestors, even in small frames.
function positionList(button: HTMLButtonElement, list: HTMLDivElement) {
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

export function Select({ param, format = String, renderOption, disabled, className, style }: SelectProps) {
  const { schema, value, setValue } = param;
  const { options } = schema;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', time: 0 });
  // The highlighted option is a draft. Only a selection writes to the host.
  const [active, setActive] = useState<string | null>(null);
  const open = !disabled && active !== null && options.includes(active);
  const index = options.indexOf(open ? active : value);

  function close() {
    setActive(null);
    search.current.text = '';
  }
  function choose(option: string) {
    close();
    if (option !== value) setValue(option);
  }

  useLayoutEffect(() => {
    if (!open) {
      // A disabled control or removed option must not reopen when restored.
      close();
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
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const popup = list.current!;
    const item = popup.children[index] as HTMLElement;
    if (item.offsetTop < popup.scrollTop) popup.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > popup.scrollTop + popup.clientHeight) {
      popup.scrollTop = item.offsetTop + item.offsetHeight - popup.clientHeight;
    }
  }, [open, index]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (event.key.length !== 1) search.current.text = '';
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowDown': setActive(open ? options[Math.min(last, index + 1)] : value); break;
      case 'ArrowUp': setActive(open ? options[Math.max(0, index - 1)] : value); break;
      case 'Home': setActive(options[0]); break;
      case 'End': setActive(options[last]); break;
      case 'Enter':
      case ' ':
        if (open) choose(active);
        else setActive(value);
        break;
      case 'Escape':
        if (!open) return;
        event.stopPropagation();
        close();
        break;
      default: {
        if (event.key.length !== 1 || event.altKey) return;
        const now = Date.now();
        const key = event.key.toLocaleLowerCase();
        const previous = now - search.current.time < 600 ? search.current.text : '';
        const text = previous === key ? key : previous + key;
        search.current = { text, time: now };
        // Repeated initials cycle through matches. Longer prefixes include the current match.
        const start = index + (text.length === 1 ? 1 : 0);
        for (let i = 0; i < options.length; i++) {
          const option = options[(start + i) % options.length];
          if (format(option).toLocaleLowerCase().startsWith(text)) {
            setActive(option);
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

  return (
    <div className={className} style={{ display: 'grid', gap: 6, minWidth: 0, ...typography.control, ...style }}>
      <label id={id + '-label'} htmlFor={id} style={{ fontWeight: 600 }}>{schema.label ?? schema.name}</label>
      <button ref={trigger} id={id} type="button" role="combobox" disabled={disabled}
        aria-labelledby={id + '-label'} aria-expanded={open} aria-controls={open ? id + '-list' : undefined}
        aria-activedescendant={open ? id + '-' + index : undefined}
        onKeyDown={onKeyDown} onBlur={close} onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          if (open) close();
          else setActive(value);
        }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
          padding: '8px 11px', minHeight: 38, font: 'inherit', textAlign: 'start', minWidth: 0,
          borderRadius: 8, border: `1px solid ${open ? colors.accent : '#8b909988'}`,
          background: 'Canvas', color: 'CanvasText', outlineOffset: 2, opacity: disabled ? 0.5 : 1,
          cursor: disabled ? 'not-allowed' : 'pointer' }}>
        {content(value, format(value))}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor"
          fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
          style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : undefined }}>
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open && <div ref={list} id={id + '-list'} role="listbox" aria-labelledby={id + '-label'}
        popover="manual" onMouseDown={event => event.preventDefault()}
        style={{ position: 'fixed', inset: 'auto', zIndex: 1000, margin: 0, padding: 4, maxWidth: '100vw',
          boxSizing: 'border-box', overflowY: 'auto', overscrollBehavior: 'contain', background: 'Canvas',
          color: 'CanvasText', border: '1px solid #8b909955', borderRadius: 10, boxShadow: '0 6px 22px #132a2126' }}>
        {options.map((option, i) => {
          const label = format(option);
          return <div key={option} role="option" id={id + '-' + i} aria-label={label} aria-selected={option === value}
            onPointerMove={event => { if (event.pointerType !== 'touch') setActive(option); }}
            onClick={() => choose(option)}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              borderRadius: 6, padding: '8px 10px', cursor: 'pointer',
              outline: option === active ? '1px solid transparent' : undefined,
              background: option === active ? 'color-mix(in srgb, currentColor 9%, Canvas)' : undefined }}>
            {content(option, label)}
            {option === value && <span aria-hidden="true" style={{ fontWeight: 700 }}>✓</span>}
          </div>;
        })}
      </div>}
    </div>
  );
}
