<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { LoaderCircle, RefreshCw } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { Locale } from '../../lib/i18n';
  import { type Translate } from '../../lib/format';
  import { onDestroy, onMount } from 'svelte';
  import ProviderKeyList from './ProviderKeyList.svelte';
  import { createCodexAccountsStore } from './codex-accounts.store.svelte';

  interface Props { providerId: string; providerName?: string; tr: Translate; locale: Locale; refreshToken?: number; onChanged: () => void }
  let { providerId, providerName = 'OpenAI Codex', tr, locale, refreshToken = 0, onChanged }: Props = $props();
  const store = createCodexAccountsStore(() => tr, () => providerId, () => refreshToken, () => onChanged());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });
</script>

<section class="provider-model-section codex-accounts-section">
  {#if store.errorMessage}<div class="provider-model-empty" role="alert"><p>{store.errorMessage}</p><Button class="secondary-button compact" onclick={store.load}><RefreshCw size={13} />{tr('Retry')}</Button></div>
  {:else if store.loading}<div class="provider-keys-loading"><LoaderCircle size={15} class="spin" />{tr('Loading connected accounts…')}</div>
  {:else if store.keys.length}<ProviderKeyList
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
        onToggle: store.toggleKey,
        onMove: store.reorderKey,
      }}
    />
  {:else}<div class="provider-keys-empty">{tr('No {provider} accounts connected yet.', { provider: providerName })}</div>{/if}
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
