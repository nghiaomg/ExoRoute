import { createEffect, createSignal, For, onCleanup, onMount, Show, type Accessor } from 'solid-js';
import { Check, ChevronDown, X } from 'lucide-solid';
import { scrollElementById } from '../../lib/browser/browser';
import { watchDismiss } from '../../lib/browser/dismiss';

interface SelectOption { label: string; value: string; disabled?: boolean }
interface SelectOptionsDisplay {
  placeholder?: string;
  label?: string;
  ariaLabel?: string;
  groupLabel?: string;
  disabled?: boolean;
  clearable?: boolean;
  clearLabel?: string;
  noOptionsText?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  /** Opens the list above the trigger, for a select at the bottom of the screen. */
  above?: boolean;
}
interface SelectOptionsProps {
  id?: string;
  items: ReadonlyArray<SelectOption> | Accessor<ReadonlyArray<SelectOption>>;
  value?: string | Accessor<string>;
  display?: SelectOptionsDisplay | Accessor<SelectOptionsDisplay | undefined>;
  class?: string;
  onValueChange?: (value: string) => void;
}

let instanceCounter = 0;

export default function SelectOptions(props: SelectOptionsProps) {
  const uid = `select-options-${++instanceCounter}`;
  const [localValue, setLocalValue] = createSignal(typeof props.value === 'string' ? props.value : '');
  const [open, setOpen] = createSignal(false);
  const [activeIndex, setActiveIndex] = createSignal(-1);
  let root: HTMLDivElement | undefined;
  let trigger: HTMLDivElement | undefined;
  let typed = '';
  let typedTimer: ReturnType<typeof setTimeout> | undefined;

  const value = () => typeof props.value === 'function' ? props.value() : localValue();
  const items = (): ReadonlyArray<SelectOption> => typeof props.items === 'function' ? props.items() : props.items;
  const display = () => typeof props.display === 'function' ? props.display() ?? {} : props.display ?? {};
  const emptyItem = () => items().find((item) => item.value === '');
  const hasEmptyOption = () => Boolean(emptyItem() || display().placeholder || display().clearable);
  const emptyOptionLabel = () => emptyItem()?.label ?? display().placeholder ?? '—';
  const options = (): SelectOption[] => {
    const rest = items().filter((item) => item.value !== '');
    return hasEmptyOption() ? [{ label: emptyOptionLabel(), value: '' }, ...rest] : [...rest];
  };
  const selectedOption = () => items().find((item) => item.value === value() && item.value !== '');
  const ariaLabel = () => display().ariaLabel || display().label || undefined;
  const optionId = (index: number) => `${uid}-option-${index}`;
  const listId = `${uid}-list`;

  function stepEnabled(from: number, step: 1 | -1): number {
    const list = options();
    let index = from;
    do { index += step; } while (index >= 0 && index < list.length && list[index].disabled);
    return index >= 0 && index < list.length ? index : from;
  }

  function firstEnabled(): number {
    return options().findIndex((option) => !option.disabled);
  }

  function lastEnabled(): number {
    for (let index = options().length - 1; index >= 0; index -= 1) {
      if (!options()[index].disabled) return index;
    }
    return -1;
  }

  function change(next: string): void {
    if (display().disabled || next === value()) return;
    setLocalValue(next);
    props.onValueChange?.(next);
  }

  function openList(): void {
    if (display().disabled || open()) return;
    const selectedIndex = options().findIndex((option) => option.value === value());
    setActiveIndex(selectedIndex >= 0 && !options()[selectedIndex].disabled ? selectedIndex : firstEnabled());
    setOpen(true);
  }

  function closeList(restoreFocus = false): void {
    setOpen(false);
    if (restoreFocus) trigger?.focus();
  }

  function choose(index: number): void {
    const option = options()[index];
    if (!option || option.disabled) return;
    closeList(true);
    change(option.value);
  }

  function typeahead(character: string): void {
    typed += character.toLocaleLowerCase();
    clearTimeout(typedTimer);
    typedTimer = setTimeout(() => { typed = ''; }, 600);
    const list = options();
    const start = Math.max(activeIndex(), 0);
    for (let step = 1; step <= list.length; step += 1) {
      const index = (start + step) % list.length;
      if (!list[index].disabled && list[index].label.toLocaleLowerCase().startsWith(typed)) {
        setActiveIndex(index);
        return;
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (display().disabled) return;
    if (!open()) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openList();
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(stepEnabled(activeIndex(), 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(stepEnabled(activeIndex(), -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(firstEnabled());
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(lastEnabled());
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(activeIndex());
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeList(true);
    } else if (event.key === 'Tab') {
      closeList();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeahead(event.key);
    }
  }

  function clearSelection(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (display().disabled) return;
    closeList();
    change('');
  }

  onMount(() => {
    const stopWatching = watchDismiss({ inside: () => root, onOutsideClick: () => { if (open()) closeList(); } });
    onCleanup(() => {
      stopWatching();
      clearTimeout(typedTimer);
    });
  });

  createEffect(() => {
    const index = activeIndex();
    if (!open() || index < 0) return;
    scrollElementById(optionId(index), { block: 'nearest' });
  });

  const renderOptions = () => <For each={options()}>{(option, index) => <div
    id={optionId(index())}
    role="option"
    aria-selected={option.value === value()}
    aria-disabled={option.disabled || undefined}
    class={`flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-sm leading-snug text-ink aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${index() === activeIndex() ? 'bg-hover' : ''} ${option.value === value() ? 'font-semibold' : ''}`}
    onMouseEnter={() => { if (!option.disabled) setActiveIndex(index()); }}
    onMouseDown={(event) => event.preventDefault()}
    onClick={() => choose(index())}
  >
    <span class={`min-w-0 truncate ${option.value === '' ? 'text-muted' : ''}`}>{option.label}</span>
    <Show when={option.value === value()}><Check size={14} aria-hidden="true" class="shrink-0 text-muted" /></Show>
  </div>}</For>;

  return <div ref={root} class={`relative grid content-start gap-1.5 ${props.class ?? ''}`}>
    <Show when={display().label}>{(text) => <span class="text-xs font-semibold text-ink">{text()}</span>}</Show>
    <div class="relative flex w-full items-center">
      <div
        ref={trigger}
        id={props.id}
        role="combobox"
        tabindex={display().disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={open() ? listId : undefined}
        aria-activedescendant={open() && activeIndex() >= 0 ? optionId(activeIndex()) : undefined}
        aria-label={ariaLabel()}
        aria-describedby={display().ariaDescribedBy}
        aria-invalid={display().ariaInvalid || undefined}
        aria-disabled={display().disabled || undefined}
        class="relative flex min-h-(--control-height) w-full cursor-pointer items-center rounded-control border border-rule bg-surface py-1.5 ps-3 pe-9 text-left text-sm text-ink transition-[border-color,outline-color] duration-150 hover:border-text-dim focus-visible:outline-2 focus-visible:outline-(--focus-ring) aria-[expanded=true]:border-text-dim aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
        onClick={() => (open() ? closeList() : openList())}
        onKeyDown={handleKeyDown}
      >
        <span class={`min-w-0 truncate ${selectedOption() ? '' : 'text-muted'}`}>{selectedOption()?.label ?? emptyOptionLabel()}</span>
        <Show when={!(display().clearable && value())}>
          <ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />
        </Show>
      </div>
      <Show when={display().clearable && value()}>
        <button
          type="button"
          class="absolute end-2 grid place-items-center border-0 bg-transparent p-1 text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"
          aria-label={display().clearLabel}
          disabled={display().disabled ?? false}
          onClick={clearSelection}
        ><X size={14} aria-hidden="true" /></button>
      </Show>
    </div>
    <Show when={open()}>
      <div
        id={listId}
        role="listbox"
        aria-label={ariaLabel()}
        class={`absolute inset-x-0 z-50 max-h-64 overflow-y-auto rounded-control border border-rule bg-surface p-1 shadow-lg ${display().above ? 'bottom-full mb-1' : 'top-full mt-1'}`}
      >
        <Show
          when={options().length}
          fallback={<p class="m-0 px-2.5 py-2 text-xs text-muted" role="status">{display().noOptionsText ?? ''}</p>}
        >
          <Show
            when={display().groupLabel}
            fallback={renderOptions()}
          >
            {(group) => <div role="group" aria-label={group()}>
              <div class="px-2.5 pt-1.5 pb-1 text-[12px] text-muted" aria-hidden="true">{group()}</div>
              {renderOptions()}
            </div>}
          </Show>
        </Show>
      </div>
    </Show>
  </div>;
}
