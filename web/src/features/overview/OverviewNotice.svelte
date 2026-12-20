<script lang="ts">
  import { onDestroy } from 'svelte';
  import { fly } from 'svelte/transition';
  import { AlertTriangle, LoaderCircle } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';
  import './overview-notice.css';

  interface Props {
    tr: Translate;
    message?: string;
    busy?: boolean;
    onRefresh: () => void;
    onDismiss: () => void;
  }
  let { tr, message = '', busy = false, onRefresh, onDismiss }: Props = $props();

  const DISMISS_SECONDS = 30;
  const EXIT_MS = 180;
  let remaining = $state(DISMISS_SECONDS);
  let visible = $state(true);
  let countdown: ReturnType<typeof setInterval> | undefined;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (busy) return;
    remaining = DISMISS_SECONDS;
    if (countdown) clearInterval(countdown);
    countdown = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) dismiss();
    }, 1000);
    return () => { if (countdown) clearInterval(countdown); };
  });

  function dismiss(): void {
    if (!visible) return;
    visible = false;
    if (countdown) clearInterval(countdown);
    exitTimer = setTimeout(onDismiss, EXIT_MS);
  }

  onDestroy(() => {
    if (countdown) clearInterval(countdown);
    if (exitTimer) clearTimeout(exitTimer);
  });
</script>

{#if visible}
  <div
    class="overview-notice"
    role="alert"
    aria-live="polite"
    aria-atomic="true"
    in:fly={{ y: -5, duration: 180 }}
    out:fly={{ y: -5, duration: EXIT_MS }}
  >
    <AlertTriangle class="notice-icon" size={18} aria-hidden="true" />
    <div class="overview-notice-copy">
      <strong>{tr('Telemetry partially available')}</strong>
      <p>{message || tr('Live telemetry is warming up or some events were dropped, so totals may be incomplete.')}</p>
    </div>
    <div class="overview-notice-actions">
      <span class="notice-countdown">{tr('Auto-dismiss in {seconds}s', { seconds: remaining })}</span>
      <button class="notice-retry" type="button" disabled={busy} onclick={onRefresh}>
        {#if busy}<LoaderCircle class="spin" size={14} aria-hidden="true" />{/if}
        {busy ? tr('Retrying…') : tr('Retry now')}
      </button>
      <button
        class="notice-dismiss"
        type="button"
        aria-label={tr('Dismiss warning')}
        title={tr('Dismiss')}
        onclick={dismiss}
      >×</button>
    </div>
    <div class="notice-progress" aria-hidden="true"><i style={`width:${(remaining / DISMISS_SECONDS) * 100}%`}></i></div>
  </div>
{/if}
