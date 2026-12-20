<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { AlertTriangle, LoaderCircle, KeyRound, RefreshCw } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { Locale } from '../../lib/i18n';
  import { type Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import { onDestroy, onMount } from 'svelte';
  import ProviderKeyList from './ProviderKeyList.svelte';
  import { createProviderKeysStore } from './provider-keys.store.svelte';

  interface Props { provider: Provider; tr: Translate; locale: Locale; refreshToken?: number; onProviderChanged: () => void; onAddKey?: () => void }
  let { provider, tr, locale, refreshToken = 0, onProviderChanged, onAddKey = () => {} }: Props = $props();
  const store = createProviderKeysStore(() => tr, () => provider, () => refreshToken, () => onProviderChanged());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });
</script>

<section class="provider-model-section provider-keys-section">
  <div class="provider-model-section-heading">
    <div>
      <h3>{tr('API keys')}</h3>
      <p>{tr(provider.key_strategy === 'round_robin'
        ? 'Each request starts at the next enabled key, then falls back to the following keys.'
        : 'Keys are tried in this order. The first enabled key serves requests and the following keys are fallbacks.')}</p>
    </div>
    <div class="key-header-actions"><Button class="secondary-button compact" size="compact" type="button" onclick={onAddKey}><KeyRound size={14} />{tr('Add API key')}</Button><Button class="secondary-button compact" size="compact" type="button" disabled={store.loading} onclick={store.load}><RefreshCw size={14} />{tr('Refresh keys')}</Button></div>
  </div>

  {#if store.isFreebuff}
    <div class="provider-key-ban-notice" role="alert" style="margin-bottom: 8px;">
      <AlertTriangle size={15} />
      <span>{tr('High ban risk: Codebuff accounts may be banned when used with Freebuff. Use a secondary account.')}</span>
    </div>
  {/if}

  {#if store.errorMessage}
    <div class="provider-model-empty" role="alert"><p>{store.errorMessage}</p><Button class="secondary-button compact" onclick={store.load}><RefreshCw size={14} />{tr('Retry')}</Button></div>
  {:else if store.loading}
    <div class="provider-keys-loading"><LoaderCircle size={15} class="spin" />{tr('Loading provider keys…')}</div>
  {:else if store.keys.length}
    <ProviderKeyList
      keys={store.keys}
      {tr}
      {locale}
      paging={{
        busyId: store.busyId,
        deletingId: store.deletingId,
        positionOffset: (store.pageCursors.length - 1) * store.KEY_PAGE_SIZE,
        hasPreviousPage: store.pageCursors.length > 1,
        hasNextPage: store.nextCursor !== null,
      }}
      actions={{
        onRemove: store.remove,
        onRename: store.renameKey,
        onToggle: store.toggleKey,
        onMove: store.reorderKey,
      }}
    />
  {:else}
    <div class="provider-model-empty"><KeyRound size={19} /><p>{tr('Add a key to start sending requests')}</p><Button class="primary-button compact" type="button" onclick={onAddKey}>+ {tr('Add API key')}</Button></div>
  {/if}

  {#if store.pageCursors.length > 1 || store.nextCursor}
    <div class="provider-key-pagination">
      <Button class="secondary-button compact" disabled={store.loading || store.pageCursors.length <= 1} onclick={store.previousPage}>{tr('Previous keys')}</Button>
      <span>{tr('Page {current}', { current: store.pageCursors.length })}</span>
      <Button class="secondary-button compact" disabled={store.loading || !store.nextCursor} onclick={store.nextPage}>{tr('Next keys')}</Button>
    </div>
  {/if}
</section>

<Dialog copy={{ title: tr('Are you absolutely sure?'), kicker: tr('EXOROUTE CONTROL PLANE'), closeLabel: tr('Close dialog') }} 
  open={store.keyToRemove !== null}
  role="alertdialog"
 
 
 
  actions={{ onClose: () => { store.keyToRemove = null; } }}
>
  <div class="modal-form">
    <p class="modal-description">
      {tr('Remove provider key “{name}”?', { name: store.keyToRemove?.name ?? '' })}
    </p>
    <div class="modal-actions">
      <Button type="button" class="secondary-button" disabled={Boolean(store.deletingId)} onclick={() => { store.keyToRemove = null; }}>
        {tr('Cancel')}
      </Button>
      <Button
        type="button"
        class="primary-button danger"
        disabled={Boolean(store.deletingId)}
        onclick={store.confirmRemove}
      >
        {#if store.deletingId}<LoaderCircle size={14} class="spin" />{tr('Removing…')}{:else}{tr('Remove key')}{/if}
      </Button>
    </div>
  </div>
</Dialog>

<style>
  .key-header-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .key-header-actions :global(button) { min-height: 30px; transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease; }
  .key-header-actions :global(button:hover:not(:disabled)) { background: var(--hover); color: var(--accent); border-color: var(--rule-strong); }
  .key-header-actions :global(button:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>

