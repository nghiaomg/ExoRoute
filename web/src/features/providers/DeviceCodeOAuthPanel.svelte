<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { Check, Copy, ExternalLink, LoaderCircle, Link } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import { safeHttpsUrl } from '../../lib/safe-url';
  import { createDeviceCodeStore } from './device-code.store.svelte';

  interface Props { providerId: string; providerAdapterId?: string; providerName?: string; open?: boolean; tr: Translate; onConnected: () => void }
  let { providerId, providerAdapterId = '', providerName = 'Kilo Code', open = false, tr, onConnected }: Props = $props();
  const store = createDeviceCodeStore(() => tr, () => providerId, () => providerName, () => open, () => onConnected());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncOpen(); });
</script>

<section class="provider-model-section" data-adapter={providerAdapterId}>
  <div class="provider-model-section-heading">
    <div>
      <h3>{tr('{provider} account', { provider: providerName })}</h3>
    </div>
    <div class="codex-oauth-actions">
      {#if store.panelState === 'idle' || store.panelState === 'connected'}
        <Button class="primary-button compact" disabled={!providerId} onclick={() => void store.connect()}>
          <Link size={14} />
          {tr('Connect account')}
        </Button>
      {:else if store.panelState === 'pending'}
        <Button class="secondary-button compact" disabled>
          <LoaderCircle size={13} class="spin" />
          {tr('Waiting for authorization…')}
        </Button>
      {:else}
        <Button class="primary-button compact" disabled={!providerId} onclick={() => void store.connect()}>
          <Link size={14} />
          {tr('Start again')}
        </Button>
      {/if}
    </div>
  </div>

  <div class="codex-oauth-panel">
    {#if store.userCode}
      <p class="device-code-hint">
        {tr('Enter this code on the {provider} page to finish sign-in.', { provider: providerName })}
      </p>
      <div class="device-code-value">
        <code>{store.userCode}</code>
        <Button class="secondary-button compact" type="button" onclick={() => void store.copyCode()}>
          {#if store.codeCopied}
            <Check size={13} />
            {tr('Code copied')}
          {:else}
            <Copy size={13} />
            {tr('Copy code')}
          {/if}
        </Button>
      </div>
    {/if}
    {#if safeHttpsUrl(store.verificationUrl)}
      <a class="codex-auth-link" href={safeHttpsUrl(store.verificationUrl)} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={13} />
        {tr('Open authorization page')}
      </a>
    {/if}
    {#if providerAdapterId === 'kiro'}
      <div class="agy-cli-import">
        <p class="agy-cli-hint">
          {tr('Paste a Kiro IDE or social refresh token to connect without the device flow.')}
        </p>
        <textarea
          class="agy-cli-textarea"
          bind:value={store.kiroToken}
          rows="3"
          placeholder={tr('Kiro refresh token')}
        ></textarea>
        <div class="agy-cli-actions">
          <Button
            class="secondary-button compact"
            type="button"
            disabled={!store.kiroToken.trim() || store.kiroImporting || !providerId}
            onclick={() => void store.importKiroToken()}
          >
            {#if store.kiroImporting}
              <LoaderCircle size={13} class="spin" />
            {/if}
            {tr('Import token')}
          </Button>
        </div>
      </div>
    {/if}
    {#if store.notice}
      <div
        class="codex-oauth-notice"
        class:error={store.noticeTone === 'error'}
        class:success={store.noticeTone === 'success'}
        role={store.noticeTone === 'error' ? 'alert' : 'status'}
      >
        {store.notice}
      </div>
    {/if}
  </div>
</section>
