<script lang="ts">
  import Button from "./Button.svelte";
  import { Check, X } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';

  let {
    toast = null,
    tr,
    onDismiss = () => {},
  }: {
    toast?: { tone: 'success' | 'error'; title: string; message?: string } | null;
    tr: Translate;
    onDismiss?: () => void;
  } = $props();
</script>

{#if toast}
  <div
    class="app-toast"
    class:success={toast.tone === 'success'}
    class:error={toast.tone === 'error'}
    class:compact={!toast.message}
    role={toast.tone === 'error' ? 'alert' : 'status'} aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
  >
    <span class="app-toast-mark">
      {#if toast.tone === 'success'}
        <Check size={15} />
      {:else}
        <X size={15} />
      {/if}
    </span>
    <div class="app-toast-copy">
      <strong>{toast.title}</strong>
      {#if toast.message}<small>{toast.message}</small>{/if}
    </div>
    <Button class="app-toast-dismiss" aria-label={tr('Dismiss notification')} onclick={onDismiss}>
      <X size={14} />
    </Button>
  </div>
{/if}
