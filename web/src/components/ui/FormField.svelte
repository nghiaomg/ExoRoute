<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  export interface FormFieldInputAttrs {
    type?: HTMLInputAttributes['type'];
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    name?: string;
    autocomplete?: HTMLInputAttributes['autocomplete'];
    minlength?: number;
    maxlength?: number;
  }

  interface Props {
    label?: string;
    value?: string | number;
    
    input?: FormFieldInputAttrs;
    helperText?: string;
    errorText?: string;
    class?: string;
    ariaLabel?: string;
    
    onValueChange?: (value: string) => void;
  }

  let {
    label = '',
    value = $bindable(''),
    input = {},
    helperText = '',
    errorText = '',
    class: className = '',
    ariaLabel,
    onValueChange,
  }: Props = $props();

  const type = $derived(input.type ?? 'text');
  const placeholder = $derived(input.placeholder ?? '');
  const required = $derived(input.required ?? false);
  const disabled = $derived(input.disabled ?? false);
  const name = $derived(input.name);
  const autocomplete = $derived(input.autocomplete);
  const minlength = $derived(input.minlength);
  const maxlength = $derived(input.maxlength);

  
  const controlClass =
    'h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2!';

  const uid = Math.random().toString(36).slice(2, 10);

  const helperId = 'field-' + uid + '-hint';
  const errorId = 'field-' + uid + '-error';
  const describedBy = $derived([helperText ? helperId : undefined, errorText ? errorId : undefined].filter(Boolean).join(' ') || undefined);
  const hasError = $derived(Boolean(errorText));
</script>

<label class="field block {className}">
  {#if label}
    <span class="text-xs font-semibold text-ink">{label}</span>{#if required}<span aria-hidden="true" class="text-[var(--fail)]"> *</span>{/if}
  {/if}
  <input
    class={controlClass}
    bind:value
    {type}
    {placeholder}
    {required}
    {disabled}
    {name}
    {autocomplete}
    {minlength}
    {maxlength}
    aria-label={ariaLabel || label || undefined}
    aria-required={required || undefined}
    aria-invalid={hasError ? 'true' : undefined}
    aria-describedby={describedBy}
    oninput={(event) => { value = (event.currentTarget as HTMLInputElement).value; onValueChange?.(value); }}
  />
  {#if helperText}
    <small id={helperId} class="text-xs leading-normal text-muted">{helperText}</small>
  {/if}
  {#if errorText}
    <small id={errorId} role="alert" class="text-xs leading-normal text-[var(--fail)]">{errorText}</small>
  {/if}
</label>
