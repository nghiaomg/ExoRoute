<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { ArrowUpRight, LoaderCircle, ShieldCheck } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import { createCommandCodeStore } from './command-code.store.svelte';

  interface Props { providerId: string; tr: Translate; onConnected: () => void }
  let { providerId, tr, onConnected }: Props = $props();
  const store = createCommandCodeStore(() => tr, () => providerId, () => onConnected());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="command-code-auth-panel">
  <div class="command-code-auth-copy">
    <span class="command-code-auth-icon"><ShieldCheck size={16} /></span>
    <div>
      <h3>{tr('Command Code Studio')}</h3>
      <p>{tr('Sign in to Command Code Studio to securely add a provider API key. The key is sent directly to this local ExoRoute instance.')}</p>
    </div>
  </div>
  {#if store.notice}<div class="command-code-auth-store.notice" role="status">{store.notice}</div>{/if}
  {#if store.errorMessage}<div class="command-code-auth-store.notice error" role="alert">{store.errorMessage}</div>{/if}
  <div class="command-code-auth-actions">
    {#if store.panelState === 'received'}
      <Button class="primary-button" disabled onclick={() => void store.saveReceivedKey()}><LoaderCircle size={14} class="spin" />{tr('Saving provider key…')}</Button>
      {#if store.errorMessage}<Button class="secondary-button compact" onclick={() => void store.saveReceivedKey()}>{tr('Retry saving key')}</Button>{/if}
    {:else if store.panelState === 'pending'}
      <Button class="secondary-button compact" disabled><LoaderCircle size={14} class="spin" />{tr('Waiting for Command Code Studio…')}</Button>
      <Button class="row-icon" aria-label={tr('Start again')} title={tr('Start again')} onclick={store.startAgain}><ArrowUpRight size={14} /></Button>
    {:else}
      <Button class="secondary-button compact" disabled={store.panelState === 'starting'} onclick={() => void store.connect()}>
        {#if store.panelState === 'starting'}<LoaderCircle size={14} class="spin" />{tr('Starting Studio sign-in…')}
        {:else}<ArrowUpRight size={14} />{tr('Connect with Command Code Studio')}{/if}
      </Button>
    {/if}
  </div>
</section>
