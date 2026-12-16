<script lang="ts">
  import { ChevronDown, X } from '@lucide/svelte';

  export interface SelectOption { label: string; value: string; disabled?: boolean; }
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

  interface Props {
    items: SelectOption[];
    value?: string;
    /** Presentation/copy options grouped as one object. */
    display?: SelectOptionsDisplay;
    class?: string;
    onValueChange?: (value: string) => void;
  }
  // No English defaults: callers own the copy. `placeholder`, `clearLabel`
  // and `noOptionsText` default to empty so a missing translation can never
  // leak hard-coded English into a localized page.
  let { items = [], value = $bindable(''), display = {}, class: className = '', onValueChange }: Props = $props();

const placeholder = $derived(display.placeholder ?? '');
const label = $derived(display.label ?? '');
const ariaLabel = $derived(display.ariaLabel ?? '');
const groupLabel = $derived(display.groupLabel ?? '');
const disabled = $derived(display.disabled ?? false);
const clearable = $derived(display.clearable ?? false);
const clearLabel = $derived(display.clearLabel ?? '');
const noOptionsText = $derived(display.noOptionsText ?? '');
const ariaDescribedBy = $derived(display.ariaDescribedBy);
const ariaInvalid = $derived(display.ariaInvalid);

  // Native select replacement for the former Ark Select. The leading empty
  // row mirrors the old toInnerValue empty-string semantics: an existing item
  // with an empty value doubles as the placeholder/clear row, picking the
  // empty row clears the selection, and it also keeps the select valid when
  // the current value matches no item.
  const emptyItem = $derived(items.find((item) => item.value === ''));
  /* Only show a leading empty option when it has a real purpose (an explicit
     empty item, a placeholder, or clearing). Without one, native selects must
     start on the first real option instead of a blank row. */
  const hasEmptyOption = $derived(Boolean(emptyItem || placeholder || clearable));
  const emptyOptionLabel = $derived(
    emptyItem ? emptyItem.label : (placeholder || (clearable ? (clearLabel || noOptionsText || '—') : '—')),
  );

  function handleChange(event: Event & { currentTarget: EventTarget & HTMLSelectElement }): void {
    const next = event.currentTarget.value;
    // Read the event, not the reflected select state: a `bind:value` here
    // would update `value` before this handler runs and swallow the change.
    if (next !== value) { value = next; onValueChange?.(next); }
  }

  function clearSelection(): void {
    if (disabled) return;
    if (value !== '') { value = ''; onValueChange?.(''); }
  }
</script>

<div class="grid content-start gap-1.5">
  {#if label}<span class="text-xs font-semibold text-ink">{label}</span>{/if}
  <div class="relative flex w-full items-center">
    <select
      class={`min-h-[var(--control-height)] w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line bg-db-tint py-1.5 ps-3 pe-9 text-dash-body text-ink transition-[border-color,outline-color] duration-150 hover:border-text-dim! focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55 ${className}`}
      {disabled}
      aria-label={ariaLabel || label || undefined}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      value={value}
      onchange={handleChange}
    >
      {#if hasEmptyOption}<option value="">{emptyOptionLabel}</option>{/if}
      {#if groupLabel}
        <optgroup label={groupLabel}>
          {#each items as item (item.value)}
            {#if item !== emptyItem}<option value={item.value} disabled={item.disabled || undefined}>{item.label}</option>{/if}
          {/each}
        </optgroup>
      {:else}
        {#each items as item (item.value)}
          {#if item !== emptyItem}<option value={item.value} disabled={item.disabled || undefined}>{item.label}</option>{/if}
        {/each}
      {/if}
    </select>
    {#if !(clearable && value)}<ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />{/if}
    {#if clearable && value}
      <button
        type="button"
        class="grid shrink-0 cursor-pointer place-items-center border-0 bg-transparent p-1 text-text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"
        aria-label={clearLabel}
        {disabled}
        onclick={clearSelection}
      >
        <X size={14} />
      </button>
    {/if}
  </div>
</div>
