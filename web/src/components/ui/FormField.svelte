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
    /** Native input attributes grouped as one object so callers pass a single attrs bag. */
    input?: FormFieldInputAttrs;
    helperText?: string;
    errorText?: string;
    class?: string;
    ariaLabel?: string;
    /** Change callback for callers that own the value outside the component. */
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

  /* Same control language as Input.svelte: control radius, standard
     36px height, unified focus outline. */
  const controlClass =
    'h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-line bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2!';

  // Stable ids so helper/error text can be wired to the input for screen
  // readers. Derived from the label/name so repeated mounts stay unique enough
  // for dialog forms; callers needing hard uniqueness can rely on the native
  // label association as well.
  const uid = Math.random().toString(36).slice(2, 10);
  // Derived so helper/error appearing later (validation on blur, server
  // errors) rewires aria-describedby instead of sticking to the mount-time
  // snapshot.
  const helperId = 'field-' + uid + '-hint';
  const errorId = 'field-' + uid + '-error';
  const describedBy = $derived([helperText ? helperId : undefined, errorText ? errorId : undefined].filter(Boolean).join(' ') || undefined);
  const hasError = $derived(Boolean(errorText));
</script>

<label class="field block {className}">
  {#if label}
    <span class="text-xs font-semibold text-ink">{label}</span>{#if required}<span aria-hidden="true" class="text-db-danger"> *</span>{/if}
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
    <small id={errorId} role="alert" class="text-xs leading-normal text-db-danger">{errorText}</small>
  {/if}
</label>
