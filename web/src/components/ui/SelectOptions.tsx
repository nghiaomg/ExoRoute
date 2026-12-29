import { createSignal, For, Show, type Accessor } from 'solid-js';
import { ChevronDown, X } from 'lucide-solid';

export interface SelectOption { label: string; value: string; disabled?: boolean }
export interface SelectOptionsDisplay {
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
}
interface SelectOptionsProps {
  items: SelectOption[] | Accessor<SelectOption[]>;
  value?: string | Accessor<string>;
  display?: SelectOptionsDisplay | Accessor<SelectOptionsDisplay | undefined>;
  class?: string;
  onValueChange?: (value: string) => void;
}

export default function SelectOptions(props: SelectOptionsProps) {
  const [localValue, setLocalValue] = createSignal(typeof props.value === 'string' ? props.value : '');
  const value = () => typeof props.value === 'function' ? props.value() : localValue();
  const items = () => typeof props.items === 'function' ? props.items() : props.items;
  const display = () => typeof props.display === 'function' ? props.display() ?? {} : props.display ?? {};
  const emptyItem = () => items().find((item) => item.value === '');
  const hasEmptyOption = () => Boolean(emptyItem() || display().placeholder || display().clearable);
  const emptyOptionLabel = () => emptyItem()?.label ?? display().placeholder ?? (display().clearable ? display().clearLabel || display().noOptionsText || '—' : '—');
  const label = () => display().label ?? '';
  const ariaLabel = () => display().ariaLabel || label() || undefined;

  function change(next: string): void {
    if (display().disabled || next === value()) return;
    setLocalValue(next);
    props.onValueChange?.(next);
  }

  return <div class="grid content-start gap-1.5">
    <Show when={label()}>{(text) => <span class="text-xs font-semibold text-ink">{text()}</span>}</Show>
    <div class="relative flex w-full items-center">
      <select
        class={`min-h-[var(--control-height)] w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-[var(--rule)] bg-[var(--surface-2)] py-1.5 ps-3 pe-9 text-dash-body text-ink transition-[border-color,outline-color] duration-150 hover:border-text-dim! focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55 ${props.class ?? ''}`}
        disabled={display().disabled ?? false}
        aria-label={ariaLabel()}
        aria-describedby={display().ariaDescribedBy}
        aria-invalid={display().ariaInvalid || undefined}
        value={value()}
        onChange={(event) => change(event.currentTarget.value)}
      >
        <Show when={hasEmptyOption()}><option value="">{emptyOptionLabel()}</option></Show>
        <Show when={display().groupLabel} fallback={<For each={items().filter((item) => item !== emptyItem())}>{(item) => <option value={item.value} disabled={item.disabled || undefined}>{item.label}</option>}</For>}>
          {(group) => <optgroup label={group()}><For each={items().filter((item) => item !== emptyItem())}>{(item) => <option value={item.value} disabled={item.disabled || undefined}>{item.label}</option>}</For></optgroup>}
        </Show>
      </select>
      <Show when={!(display().clearable && value())}><ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" /></Show>
      <Show when={display().clearable && value()}>
        <button type="button" class="grid shrink-0 cursor-pointer place-items-center border-0 bg-transparent p-1 text-text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-55" aria-label={display().clearLabel} disabled={display().disabled} onClick={() => change('')}><X size={14} aria-hidden="true" /></button>
      </Show>
    </div>
  </div>;
}
