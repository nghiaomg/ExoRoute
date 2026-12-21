<script lang="ts">
  import { onDestroy } from 'svelte';
  import Button from './Button.svelte';
  import { AlertTriangle, CheckCircle2, X } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';

  const AUTO_DISMISS_MS = 7000;
  const MESSAGE_LIMIT = 160;

  let {
    toast = null,
    tr,
    onDismiss = () => {},
  }: {
    toast?: { tone: 'success' | 'error'; title: string; message?: string } | null;
    tr: Translate;
    onDismiss?: () => void;
  } = $props();

  let expanded = $state(false);
  let paused = $state(false);
  let remaining = $state(AUTO_DISMISS_MS);
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    const current = toast;
    expanded = false;
    remaining = AUTO_DISMISS_MS;
    paused = false;
    if (!current) return;
    deadline = Date.now() + AUTO_DISMISS_MS;
    clearDismissTimer();
    timer = setTimeout(() => {
      timer = undefined;
      onDismiss();
    }, AUTO_DISMISS_MS);
  });

  onDestroy(() => clearDismissTimer());

  function clearDismissTimer(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
  }

  function scheduleDismiss(): void {
    clearDismissTimer();
    if (!toast || paused) return;
    remaining = Math.max(0, deadline - Date.now());
    timer = setTimeout(() => {
      timer = undefined;
      onDismiss();
    }, remaining);
  }

  function pauseDismiss(): void {
    if (paused || !toast) return;
    paused = true;
    clearDismissTimer();
    remaining = Math.max(0, deadline - Date.now());
  }

  function resumeDismiss(): void {
    if (!paused || !toast) return;
    paused = false;
    deadline = Date.now() + remaining;
    scheduleDismiss();
  }
</script>

{#if toast}
  <div
    class="app-toast"
    class:success={toast.tone === 'success'}
    class:error={toast.tone === 'error'}
    class:compact={!toast.message}
    role={toast.tone === 'error' ? 'alert' : 'status'}
    aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
    aria-atomic="true"
    onmouseenter={pauseDismiss}
    onmouseleave={resumeDismiss}
    onfocusin={pauseDismiss}
    onfocusout={resumeDismiss}
  >
    <span class="app-toast-mark" aria-hidden="true">
      {#if toast.tone === 'success'}
        <CheckCircle2 size={17} />
      {:else}
        <AlertTriangle size={17} />
      {/if}
    </span>
    <div class="app-toast-copy">
      <strong>{toast.title}</strong>
      {#if toast.message}
        <small class:clamped={!expanded && toast.message.length > MESSAGE_LIMIT} title={toast.message}>
          {expanded || toast.message.length <= MESSAGE_LIMIT
            ? toast.message
            : toast.message.slice(0, MESSAGE_LIMIT) + '…'}
        </small>
        {#if toast.message.length > MESSAGE_LIMIT}
          <button type="button" class="app-toast-expand" onclick={() => (expanded = !expanded)}>
            {tr(expanded ? 'Show less' : 'Show all')}
          </button>
        {/if}
      {/if}
    </div>
    <Button class="app-toast-dismiss" aria-label={tr('Dismiss notification')} title={tr('Dismiss notification')} onclick={() => { clearDismissTimer(); onDismiss(); }}>
      <X size={14} />
    </Button>
  </div>
{/if}

<style>
  .app-toast {
    position: fixed;
    top: 20px;
    right: 20px;
    z-index: 9999;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: min(400px, calc(100vw - 32px));
    box-sizing: border-box;
    padding: 12px 16px;
    border: 1px solid var(--rule);
    border-left: 4px solid var(--fail);
    border-radius: 6px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
    color: var(--ink);
    font: inherit;
    font-size: 14px;
    line-height: 1.45;
    animation: app-toast-in 180ms ease both;
  }
  .app-toast.success { border-left-color: var(--ok); }
  .app-toast.error { border-left-color: #dc3545; }
  .app-toast-mark { display: inline-flex; flex: none; margin-top: 1px; color: #dc3545; }
  .app-toast.success .app-toast-mark { color: var(--ok); }
  .app-toast-copy { display: grid; gap: 4px; min-width: 0; flex: 1; }
  .app-toast-copy strong { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
  .app-toast-copy small { color: var(--ink-2); font-size: 13px; overflow-wrap: anywhere; }
  .app-toast-copy small.clamped {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .app-toast-expand {
    justify-self: start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
  }
  .app-toast-expand:hover { text-decoration: underline; }
  .app-toast-expand:focus-visible,
  .app-toast :global(.app-toast-dismiss:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .app-toast :global(.app-toast-dismiss) {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    min-height: 26px;
    padding: 0;
    border: 1px solid var(--rule);
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--ink-2);
  }
  .app-toast :global(.app-toast-dismiss:hover) { background: var(--hover); color: var(--ink); }
  @keyframes app-toast-in {
    from { opacity: 0; transform: translateY(-10px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @media (max-width: 560px) {
    .app-toast { top: 12px; right: 12px; left: 12px; width: auto; padding: 10px 12px; font-size: 13px; }
    .app-toast-copy small { font-size: 12.5px; }
  }
</style>
