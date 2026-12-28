import { createSignal, For, onCleanup, onMount, Show, type Accessor } from 'solid-js';
import { Check, ChevronDown, X } from 'lucide-solid';

export interface SelectSearchItem {
  label: string;
  value: string;
  hint?: string;
  keywords?: string;
}

export interface SelectSearchDisplay {
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  pill?: boolean;
  ariaLabel?: string;
  clearable?: boolean;
  clearLabel?: string;
  openOnClick?: boolean;
  noOptionsText?: string;
  inputClass?: string;
}

interface SelectSearchSolidProps {
  items: SelectSearchItem[] | Accessor<SelectSearchItem[]>;
  value?: string | Accessor<string | undefined>;
  display?: SelectSearchDisplay | Accessor<SelectSearchDisplay | undefined>;
  onSearch?: (query: string) => void;
  class?: string;
  onValueChange?: (value: string) => void;
}

let instanceCounter = 0;

export default function SelectSearchSolid(props: SelectSearchSolidProps) {
  const display = () => typeof props.display === 'function' ? props.display() ?? {} : props.display ?? {};
  const items = () => typeof props.items === 'function' ? props.items() : props.items;
  const value = () => typeof props.value === 'function' ? props.value() ?? '' : props.value ?? '';
  const [open, setOpen] = createSignal(false);
  const [filterQuery, setFilterQuery] = createSignal('');
  const [activeIndex, setActiveIndex] = createSignal(0);
  const id = `select-search-${++instanceCounter}`;
  let root: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  const query = () => filterQuery().trim().toLocaleLowerCase();
  const filteredItems = () => props.onSearch || !query()
    ? items()
    : items().filter((item) => `${item.label} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLocaleLowerCase().includes(query()));
  const selectedItem = () => items().find((item) => item.value === value());

  onMount(() => {
    const clickOutside = (event: MouseEvent) => {
      if (open() && root && !root.contains(event.target as Node)) setOpen(false);
    };
    const keydown = (event: KeyboardEvent) => {
      if (open() && event.key === 'Escape') { setOpen(false); setFilterQuery(''); }
    };
    document.addEventListener('click', clickOutside, true);
    document.addEventListener('keydown', keydown);
    onCleanup(() => {
      document.removeEventListener('click', clickOutside, true);
      document.removeEventListener('keydown', keydown);
    });
  });

  function openPanel(resetQuery = true): void {
    if (display().disabled || open()) return;
    setOpen(true);
    if (resetQuery) setFilterQuery('');
    const selected = items().findIndex((item) => item.value === value());
    setActiveIndex(Math.max(0, selected));
    props.onSearch?.('');
  }

  function closePanel(): void {
    setOpen(false);
    setFilterQuery('');
  }

  function handleInput(event: InputEvent & { currentTarget: HTMLInputElement }): void {
    setFilterQuery(event.currentTarget.value);
    if (!open()) openPanel(false);
    props.onSearch?.(event.currentTarget.value);
  }

  function selectItem(item: SelectSearchItem | undefined): void {
    if (!item) return;
    closePanel();
    if (item.value !== value()) props.onValueChange?.(item.value);
  }

  function handleKeyDown(event: KeyboardEvent): void {
    const items = filteredItems();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open()) { openPanel(); return; }
      setActiveIndex((index) => Math.min(index + 1, Math.max(0, items.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open()) { openPanel(); return; }
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Home' && open()) {
      event.preventDefault(); setActiveIndex(0);
    } else if (event.key === 'End' && open()) {
      event.preventDefault(); setActiveIndex(Math.max(0, items.length - 1));
    } else if (event.key === 'Enter') {
      if (!open()) { event.preventDefault(); openPanel(); return; }
      event.preventDefault(); selectItem(items[activeIndex()]);
    } else if (event.key === 'Escape') {
      event.preventDefault(); closePanel();
    } else if (event.key === 'Tab') closePanel();
  }

  function clearSelection(event: MouseEvent): void {
    event.preventDefault(); event.stopPropagation();
    if (display().disabled) return;
    setFilterQuery(''); props.onValueChange?.('');
  }

  return <div ref={root} class={`relative grid w-full content-start gap-1.5 ${props.class ?? ''}`}>
    <Show when={display().label && !display().pill}>
      <label class="text-xs font-semibold text-ink" for={`${id}-input`}>{display().label}</label>
    </Show>
    <div class="relative flex w-full items-center">
      <input
        ref={input}
        id={`${id}-input`}
        type="text"
        role="combobox"
        value={open() ? filterQuery() : selectedItem()?.label ?? filterQuery()}
        placeholder={display().placeholder ?? ''}
        disabled={display().disabled ?? false}
        aria-label={display().ariaLabel || display().label || display().placeholder}
        aria-expanded={open()}
        aria-controls={open() ? `${id}-list` : undefined}
        aria-activedescendant={open() && filteredItems()[activeIndex()] ? `${id}-option-${activeIndex()}` : undefined}
        aria-autocomplete="list"
        class={display().pill
          ? `min-h-[var(--control-height-compact)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-2.5 pe-8 text-xs text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-55 ${display().inputClass ?? ''}`
          : `min-h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 pe-8 text-xs text-ink placeholder:text-muted hover:border-text-dim focus:border-accent-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-55 disabled:bg-surface-sunken ${display().inputClass ?? ''}`}
        onClick={() => { if (display().openOnClick !== false) openPanel(); }}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
      />
      <div class="pointer-events-none absolute end-2 flex items-center gap-1 text-muted">
          <Show when={value() && (display().clearable ?? true)}>
          <button type="button" class="pointer-events-auto grid place-items-center border-0 bg-transparent p-0 text-text-dim hover:text-ink" aria-label={display().clearLabel} disabled={display().disabled} onClick={clearSelection}><X size={14} /></button>
        </Show>
        <ChevronDown size={14} aria-hidden="true" />
      </div>
    </div>
    <Show when={open()}>
      <div class="absolute inset-x-0 top-full z-50 mt-1 max-h-[240px] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface py-1 shadow-lg" role="listbox" id={`${id}-list`}>
        <Show when={filteredItems().length} fallback={<p class="m-0 px-3 py-2 text-xs text-ink-2" role="status">{display().noOptionsText ?? ''}</p>}>
          <For each={filteredItems()}>{(item, index) => <button
            type="button"
            role="option"
            id={`${id}-option-${index()}`}
            aria-selected={item.value === value()}
            class={`flex w-full cursor-pointer appearance-none items-center justify-between gap-2 border-0 px-3 py-1.5 text-left text-xs leading-snug text-ink transition-colors hover:bg-surface-sunken ${index() === activeIndex() ? 'bg-surface-sunken' : 'bg-transparent'} ${item.value === value() ? 'font-semibold text-accent' : ''}`}
            onMouseEnter={() => setActiveIndex(index())}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => selectItem(item)}
          >
            <span class="min-w-0 truncate">{item.label}</span>
            <span class="flex items-center gap-2">{item.hint}<Show when={item.value === value()}><Check size={14} aria-hidden="true" /></Show></span>
          </button>}</For>
        </Show>
      </div>
    </Show>
  </div>;
}
