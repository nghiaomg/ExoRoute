<script lang="ts">
  import { Eye, EyeOff } from '@lucide/svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';

  export interface PasswordInputAttrs {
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
    value?: string;
    /** Native input attributes grouped as one object so callers pass a single attrs bag. */
    input?: PasswordInputAttrs;
    visibilityToggleLabel?: string;
    class?: string;
    ariaLabel?: string;
    errorText?: string;
    helperText?: string;
  }

  let {
    label = '',
    value = $bindable(''),
    input = {},
    visibilityToggleLabel = '',
    class: className = '',
    ariaLabel,
    errorText = '',
    helperText = '',
  }: Props = $props();

  const placeholder = $derived(input.placeholder ?? '');
  const required = $derived(input.required ?? false);
  const disabled = $derived(input.disabled ?? false);
  const name = $derived(input.name);
  const autocomplete = $derived(input.autocomplete ?? 'current-password');
  const minlength = $derived(input.minlength);
  const maxlength = $derived(input.maxlength);

  const uid = Math.random().toString(36).slice(2, 10);
  // Derived so helper/error appearing later (validation on blur, server
  // errors) rewires aria-describedby instead of sticking to the mount-time
  // snapshot.
  const helperId = 'field-' + uid + '-hint';
  const errorId = 'field-' + uid + '-error';
  const describedBy = $derived([helperText ? helperId : undefined, errorText ? errorId : undefined].filter(Boolean).join(' ') || undefined);
  const hasError = $derived(Boolean(errorText));

  let visible = $state(false);
</script>

<label class="field block {className}">
  {#if label}
    <span class="text-xs font-semibold text-ink">{label}</span>{#if required}<span aria-hidden="true" class="text-db-danger"> *</span>{/if}
  {/if}
  <span class="relative block">
    <input
      type={visible ? 'text' : 'password'}
      class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-line bg-surface px-3.5 pr-10! text-sm text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2!"
      bind:value
      {placeholder}
      {name}
      {autocomplete}
      {minlength}
      {maxlength}
      {required}
      {disabled}
      aria-label={ariaLabel || label || undefined}
      aria-required={required || undefined}
      aria-invalid={hasError ? 'true' : undefined}
      aria-describedby={describedBy}
    />
    <button
      type="button"
      class="absolute right-2 top-1/2 -translate-y-1/2 grid place-items-center size-7 rounded-[var(--radius-control)] text-muted hover:text-ink {disabled ? 'cursor-not-allowed' : 'cursor-pointer'}"
      aria-label={visibilityToggleLabel}
      aria-pressed={visible}
      {disabled}
      onclick={() => (visible = !visible)}
    >
      {#if visible}
        <Eye size={15} />
      {:else}
        <EyeOff size={15} />
      {/if}
    </button>
  </span>
  {#if helperText}
    <small id={helperId} class="text-xs leading-normal text-muted">{helperText}</small>
  {/if}
  {#if errorText}
    <small id={errorId} role="alert" class="text-xs leading-normal text-db-danger">{errorText}</small>
  {/if}
</label>
