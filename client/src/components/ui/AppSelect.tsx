'use client';

import { Check, ChevronDown } from 'lucide-react';
import { Children, forwardRef, isValidElement, useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactElement } from 'react';

type Props = ComponentProps<'select'>;
type Choice = { value: string; label: string; disabled: boolean };

function getChoices(children: React.ReactNode): Choice[] {
  const choices: Choice[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === 'option') {
      const option = child as ReactElement<ComponentProps<'option'>>;
      choices.push({
        value: String(option.props.value ?? option.props.children ?? ''),
        label: String(option.props.children ?? ''),
        disabled: Boolean(option.props.disabled),
      });
    } else if (child.props && typeof child.props === 'object' && 'children' in child.props) {
      choices.push(...getChoices(child.props.children as React.ReactNode));
    }
  });
  return choices;
}

/** Custom popover with the original native select preserved for form values and change handlers. */
export const AppSelect = forwardRef<HTMLSelectElement, Props>(function AppSelect(
  { className = '', children, value, defaultValue, disabled, onChange, onBlur, onKeyDown, ...props },
  forwardedRef,
) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const fallbackId = useId();
  const listboxId = `${props.id ?? fallbackId}-options`;
  const [uncontrolled, setUncontrolled] = useState<string | undefined>(defaultValue === undefined ? undefined : String(defaultValue));
  const rootRef = useRef<HTMLDivElement>(null);
  const nativeRef = useRef<HTMLSelectElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const choices = getChoices(children);
  const selectedValue = value === undefined ? uncontrolled ?? choices.find((c) => !c.disabled)?.value ?? '' : String(value);
  const selected = choices.find((c) => c.value === selectedValue);
  const activeIndex = choices.findIndex((choice) => choice.value === (highlighted ?? selectedValue));

  const close = useCallback(() => { setOpen(false); setHighlighted(null); }, []);

  useEffect(() => {
    if (!open) return;
    const onDocumentPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) close();
    };
    const onDocumentKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { close(); triggerRef.current?.focus(); } };
    document.addEventListener('pointerdown', onDocumentPointer);
    document.addEventListener('keydown', onDocumentKey);
    return () => { document.removeEventListener('pointerdown', onDocumentPointer); document.removeEventListener('keydown', onDocumentKey); };
  }, [open, close]);

  const choose = (next: string) => {
    if (!nativeRef.current || disabled || !choices.some((choice) => choice.value === next && !choice.disabled)) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(nativeRef.current, next);
    nativeRef.current.dispatchEvent(new Event('change', { bubbles: true }));
    if (value === undefined) setUncontrolled(next);
    close();
    triggerRef.current?.focus();
  };

  const highlight = (next: string) => {
    setHighlighted(next);
    const listbox = listboxRef.current;
    const option = listbox?.children[choices.findIndex((choice) => choice.value === next)];
    if (!listbox || !(option instanceof HTMLElement)) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < listbox.scrollTop) listbox.scrollTop = top;
    if (bottom > listbox.scrollTop + listbox.clientHeight) {
      listbox.scrollTop = bottom - listbox.clientHeight;
    }
  };

  const move = (direction: number) => {
    const enabled = choices.filter((choice) => !choice.disabled);
    if (!enabled.length) return;
    const index = enabled.findIndex((choice) => choice.value === (highlighted ?? selectedValue));
    const nextIndex = index < 0 ? (direction > 0 ? 0 : enabled.length - 1)
      : (index + direction + enabled.length) % enabled.length;
    highlight(enabled[nextIndex].value);
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <select
        {...props}
        id={props.id ? `${props.id}-native` : undefined}
        ref={(node) => { nativeRef.current = node; if (typeof forwardedRef === 'function') forwardedRef(node); else if (forwardedRef) forwardedRef.current = node; }}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        onChange={(event) => { if (value === undefined) setUncontrolled(event.target.value); onChange?.(event); }}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {children}
      </select>
      <button
        id={props.id}
        role="combobox"
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={props['aria-label'] ?? 'Select an option'}
        aria-describedby={props['aria-describedby']}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
        onClick={() => {
          if (open) close();
          else { highlight(selectedValue); setOpen(true); }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) { highlight(selectedValue); setOpen(true); }
            else move(event.key === 'ArrowDown' ? 1 : -1);
          }
          if (open && (event.key === 'Home' || event.key === 'End')) {
            event.preventDefault();
            const enabled = choices.filter((choice) => !choice.disabled);
            const next = event.key === 'Home' ? enabled[0] : enabled.at(-1);
            if (next) highlight(next.value);
          }
          if ((event.key === 'Enter' || event.key === ' ') && open) {
            event.preventDefault();
            choose(highlighted ?? selectedValue);
          }
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (event.key === 'Tab') close();
          if (event.key.length === 1 && !/\s/.test(event.key) && event.key !== ' ') {
            const match = choices.find((choice) => !choice.disabled && choice.label.toLowerCase().startsWith(event.key.toLowerCase()));
            if (match) { highlight(match.value); setOpen(true); }
          }
        }}
        className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-white/15 bg-[#0f1817] px-3 py-1.5 text-left text-sm leading-5 text-white transition-colors hover:border-white/30 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <span className={selectedValue ? 'truncate' : 'truncate text-white/45'}>{selected?.label ?? 'Select an option'}</span>
        <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-white/45 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div ref={listboxRef} id={listboxId} role="listbox" aria-label={props['aria-label'] ?? 'Options'} aria-hidden={!open} inert={!open}
        className={`absolute inset-x-0 top-[calc(100%+5px)] z-[100] max-h-60 overflow-y-auto rounded-xl border border-white/15 bg-[#182320] p-1 shadow-2xl shadow-black/60 transition-[opacity,transform,visibility] duration-150 ease-out motion-reduce:transition-none ${open ? 'visible translate-y-0 scale-100 opacity-100 pointer-events-auto' : 'invisible -translate-y-1 scale-[0.985] opacity-0 pointer-events-none'}`}>
          {choices.map((choice, index) => (
            <button key={choice.value} id={`${listboxId}-opt-${index}`} type="button" role="option" tabIndex={-1} aria-selected={choice.value === selectedValue} disabled={choice.disabled} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setHighlighted(choice.value)} onClick={() => choose(choice.value)} className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-white/10 focus-visible:bg-white/10 disabled:opacity-40 ${choice.value === (highlighted ?? selectedValue) ? 'bg-primary/10 text-primary' : 'text-white/80'}`}>
              <span className="truncate">{choice.label}</span>
              {choice.value === selectedValue && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
      </div>
    </div>
  );
});
