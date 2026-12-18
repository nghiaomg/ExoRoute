<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { Check, Command, Copy, ExternalLink, LoaderCircle, X } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import Toast from '../../components/ui/Toast.svelte';
  import { type Translate } from '../../lib/format';
  import { safeHttpsUrl } from '../../lib/safe-url';
  import { createCodexOAuthStore } from './codex-oauth.store.svelte';

  interface Props { providerId: string; providerAdapterId?: string; providerName?: string; open?: boolean; tr: Translate; onConnected: () => void }
  let { providerId, providerAdapterId = '', providerName = 'OpenAI Codex', open = false, tr, onConnected }: Props = $props();
  const store = createCodexOAuthStore(() => tr, () => providerId, () => providerAdapterId, () => providerName, () => open, () => onConnected());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncOpen(); });
</script>

<section class="provider-model-section">
  <div class="provider-model-section-heading">
    <div>
      <h3>{tr('{provider} account', { provider: providerName })}</h3>
    </div>
    <div class="codex-oauth-actions">
      <Button class="primary-button compact" disabled={store.panelState === 'pending'} onclick={store.connect}>
        {#if store.panelState === 'pending'}
          <LoaderCircle size={13} class="spin" />
          {tr('Waiting for authorization…')}
        {:else}
          <Command size={14} />
          {tr('Connect account')}
        {/if}
      </Button>
      {#if store.panelState === 'pending' && store.flowId}
        <Button type="button" class="secondary-button compact" onclick={store.openCallbackDialog}>
          {tr('Paste callback URL or authorization code')}
        </Button>
        {#if safeHttpsUrl(store.authorizationUrl)}
          <a class="codex-auth-link" href={safeHttpsUrl(store.authorizationUrl)} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} />
            {tr('Open authorization page')}
          </a>
        {/if}
      {/if}
    </div>
  </div>

  {#if store.notice && store.noticeTone !== 'success'}
    <div class="codex-oauth-notice" class:error={store.noticeTone === 'error'} role={store.noticeTone === 'error' ? 'alert' : 'status'}>
      notice={store.notice}
    </div>
  {/if}

  {#if providerAdapterId === 'antigravity'}
    <div class="agy-cli-import">
      <Button type="button" class="secondary-button compact" aria-expanded={store.cliImportOpen} onclick={() => (store.cliImportOpen = !store.cliImportOpen)}>
        {tr('Import Antigravity CLI login')}
      </Button>
      {#if store.cliImportOpen}
        <p class="agy-cli-hint">{tr('Paste the agy token file JSON, or auto-detect a local CLI login on this machine.')}</p>
        <textarea
          class="oauth-callback-textarea agy-cli-textarea"
          bind:value={store.cliImportContent}
          rows="4"
          maxlength="262144"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          disabled={store.cliImportBusy}
          placeholder={'{"token":{"access_token":"…","refresh_token":"…","expiry":"…"}}'}
        ></textarea>
        <div class="agy-cli-actions">
          <Button type="button" class="secondary-button compact" disabled={store.cliImportBusy || !store.cliImportContent.trim()} onclick={() => void store.importCliLogin(false)}>
            {#if store.cliImportBusy}<LoaderCircle size={13} class="spin" />{/if}
            {tr('Import CLI login')}
          </Button>
          <Button type="button" class="secondary-button compact" disabled={store.cliImportBusy} onclick={() => void store.importCliLogin(true)}>
            {tr('Auto-detect local login')}
          </Button>
        </div>
        {#if store.cliImportError}<div class="form-error" role="alert">{store.cliImportError}</div>{/if}
      {/if}
    </div>
  {/if}
</section>

{#if store.toast}
  <Toast toast={store.toast} {tr} onDismiss={store.dismissToast} />
{/if}

<Dialog copy={{ title: tr('Connect account'), kicker: tr('{provider} sign-in', { provider: providerName }), closeLabel: tr('Close dialog') }} 
  bind:open={store.callbackDialogOpen}
 
 
 
  preventClose={store.callbackSubmitting}
  actions={{ onClose: store.closeCallbackDialog }}
>
  <form class="modal-form" onsubmit={store.submitCallback}>
    <div class="oauth-manual-steps" aria-label={tr('OAuth steps')}>
      <div class="oauth-manual-step">
        <strong>{tr('Step 1: Open this URL in your browser')}</strong>
        {#if safeHttpsUrl(store.authorizationUrl)}
          <div class="oauth-step-actions">
            <a class="primary-button compact" href={safeHttpsUrl(store.authorizationUrl)} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={13} />
              <span>{tr('Open authorization page')}</span>
            </a>
            <Button
              type="button"
              class="secondary-button compact"
              onclick={store.copyAuthUrl}
            >
              {#if store.authUrlCopied}
                <Check size={13} />
                <span>{tr('Copied!')}</span>
              {:else}
                <Copy size={13} />
                <span>{tr('Copy URL')}</span>
              {/if}
            </Button>
          </div>
        {:else}
          <div class="inline-loading">
            <LoaderCircle size={14} class="spin" />
            <span>{tr('Waiting for authorization…')}</span>
          </div>
        {/if}
      </div>
      <div class="oauth-manual-step">
        <label class="oauth-callback-field" for="provider-oauth-callback-url">
          <strong>{tr('Step 2: Paste callback URL or authorization code here')}</strong>
          <div class="oauth-format-guide">
            <span class="oauth-format-label">{tr('OAuth callback URL')}:</span>
            <code>http://localhost:1455/auth/callback?code=...</code>
          </div>
          <textarea
            id="provider-oauth-callback-url"
            class="oauth-callback-textarea"
            bind:value={store.callbackInput}
            rows="3"
            maxlength="16384"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            required
            disabled={store.callbackSubmitting}
            placeholder={tr('Paste the callback URL or authorization code')}
          ></textarea>
        </label>
      </div>
    </div>
    {#if store.callbackError}<div class="form-error" role="alert">{store.callbackError}</div>{/if}
    <div class="modal-actions">
      <Button type="button" class="secondary-button" disabled={store.callbackSubmitting} onclick={store.closeCallbackDialog}>{tr('Cancel')}</Button>
      <Button type="submit" class="primary-button" disabled={store.callbackSubmitting || !store.callbackInput.trim()}>
        {#if store.callbackSubmitting}
          <LoaderCircle size={14} class="spin" />
          {tr('Completing sign-in…')}
        {:else}
          {tr('Complete sign-in')}
        {/if}
      </Button>
    </div>
  </form>
</Dialog>
