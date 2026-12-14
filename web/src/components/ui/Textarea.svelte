<script lang="ts">
  import type { HTMLTextareaAttributes } from 'svelte/elements';
  import { Eye, EyeOff } from '@lucide/svelte';

  interface Props extends Omit<HTMLTextareaAttributes, 'value' | 'class' | 'oninput'> {
    value?: string;
    class?: string;
    element?: HTMLTextAreaElement | null;
    /** Mask the content as a secret (password-style) with a show/hide toggle. */
    secret?: boolean;
    visibilityToggleLabel?: string;
    oninput?: (event: Event & { currentTarget: HTMLTextAreaElement }) => void;
  }

  let {
    value = $bindable(''),
    class: className = '',
    element = $bindable<HTMLInputElement | null>(null) as unknown as HTMLTextAreaElement | null,
    secret = false,
    visibilityToggleLabel = '',
    oninput,
    ...attributes
  }: Props = $props();

  let visible = $state(false);

  function handleInput(event: Event & { currentTarget: EventTarget & HTMLTextAreaElement }): void {
    value = event.currentTarget.value;
    oninput?.(event);
  }
</script>

<span class="shared-textarea-wrap">
  <textarea
    bind:this={element}
    bind:value
    class="shared-textarea {className}"
    style={secret && !visible ? '-webkit-text-security: disc; text-security: disc;' : undefined}
    {...attributes}
    oninput={handleInput}
  ></textarea>
  {#if secret}
    <button
      type="button"
      class="shared-textarea-toggle"
      aria-label={visibilityToggleLabel}
      aria-pressed={visible}
      disabled={attributes.disabled}
      onclick={() => (visible = !visible)}
    >
      {#if visible}<Eye size={15} />{:else}<EyeOff size={15} />{/if}
    </button>
  {/if}
</span>

<style>
  .shared-textarea-wrap { position: relative; display: block; }
  .shared-textarea {
    width: 100%;
    min-height: 88px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: var(--radius-card);
    color: var(--ink);
    background: var(--surface);
    font-weight: var(--font-medium); font-size: var(--text-xs); line-height: 1.5; font-family: var(--font-mono, ui-monospace, monospace);
    resize: vertical;
    box-sizing: border-box;
    transition: border-color var(--motion-duration) ease, outline-color var(--motion-duration) ease;
  }
  .shared-textarea-wrap:has(.shared-textarea-toggle) .shared-textarea { padding-inline-end: 40px; }
  .shared-textarea:focus-visible { border-color: var(--accent-text); outline: 2px solid var(--focus-ring); outline-offset: 2px; }
  .shared-textarea:disabled { opacity: 0.6; cursor: not-allowed; }
  .shared-textarea-toggle {
    position: absolute;
    inset-inline-end: 8px;
    top: 8px;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 0;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .shared-textarea-toggle:hover:not(:disabled) { color: var(--ink); }
  .shared-textarea-toggle:disabled { cursor: not-allowed; opacity: 0.6; }
</style>
