<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { AlertTriangle, LoaderCircle, KeyRound, RefreshCw, UserRound } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { Locale } from '../../lib/i18n';
  import { type Translate } from '../../lib/format';
  import type { Provider, ProviderKey } from '../../lib/types';
  import { onDestroy, onMount } from 'svelte';
  import ProviderKeyList from './ProviderKeyList.svelte';
  import { createProviderKeysStore } from './provider-keys.store.svelte';

  interface Props { provider: Provider; tr: Translate; locale: Locale; credentialType?: ProviderKey['credential_type']; refreshToken?: number; onProviderChanged: () => void; onAddKey?: () => void }
  let { provider, tr, locale, credentialType, refreshToken = 0, onProviderChanged, onAddKey = () => {} }: Props = $props();
  const store = createProviderKeysStore(() => tr, () => provider, () => refreshToken, () => onProviderChanged(), () => credentialType);
  const accounts = $derived(credentialType === 'oauth');
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });

  const actionButton = 'min-h-[30px] gap-1 transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';
  const iconButton = 'inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
</script>

<section class="grid min-w-0 gap-3">
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div class="min-w-0">
      <h3 class="text-sm font-semibold text-ink">{tr(accounts ? 'Connected accounts' : 'API keys')}</h3>
      {#if !accounts && !credentialType}<p class="mt-0.5 text-xs leading-normal text-muted">{tr(provider.key_strategy === 'round_robin'
        ? 'Each request starts at the next enabled key, then falls back to the following keys.'
        : 'Keys are tried in this order. The first enabled key serves requests and the following keys are fallbacks.')}</p>{/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if !accounts}<Button variant="secondary" class={actionButton} size="compact" type="button" onclick={onAddKey}><KeyRound size={14} />{tr('Add API key')}</Button>{/if}
      <Button variant="secondary" class={actionButton} size="compact" type="button" disabled={store.loading} onclick={store.load}><RefreshCw size={14} />{tr(accounts ? 'Refresh' : 'Refresh keys')}</Button>
    </div>
  </div>

  {#if store.isFreebuff}
    <div class="mb-2 flex items-start gap-2 rounded-lg border border-warn/35 bg-warn/10 p-2.5 text-xs leading-normal text-warn" role="alert">
      <AlertTriangle size={15} class="mt-px shrink-0" />
      <span>{tr('High ban risk: Codebuff accounts may be banned when used with Freebuff. Use a secondary account.')}</span>
    </div>
  {/if}

  {#if store.errorMessage}
    <div class="grid justify-items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 p-4 text-center text-xs text-fail" role="alert">
      <p>{store.errorMessage}</p>
      <Button class={actionButton} size="compact" onclick={store.load}><RefreshCw size={14} />{tr('Retry')}</Button>
    </div>
  {:else if store.loading}
    <div class="flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-surface-sunken p-4 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" />{tr(accounts ? 'Loading connected accounts…' : 'Loading provider keys…')}</div>
  {:else if store.keys.length}
    <ProviderKeyList
      keys={store.keys}
      showPositions={!provider.capabilities?.oauth_accounts || !provider.capabilities?.api_keys}
      {tr}
      {locale}
      paging={{
        busyId: store.busyId,
        deletingId: store.deletingId,
        positionOffset: (store.pageCursors.length - 1) * store.KEY_PAGE_SIZE,
      }}
      actions={{
        onRemove: store.remove,
        onRename: store.renameKey,
        onToggle: store.toggleKey,
        onMove: store.reorderKey,
      }}
    />
  {:else}
    <div class="grid justify-items-center gap-2 rounded-lg border border-dashed border-[var(--rule-strong)] bg-surface-sunken p-6 text-center text-xs text-muted">
      {#if accounts}<UserRound size={19} />{:else}<KeyRound size={19} />{/if}
      {#if store.nextCursor || store.pageCursors.length > 1}
        <p>{tr('No matching credentials on this page.')}</p>
      {:else if accounts}
        <p>{tr('No {provider} accounts connected yet.', { provider: provider.name })}</p>
      {:else}
        <p>{tr('Add a key to start sending requests')}</p>
        <Button variant="primary" size="compact" type="button" onclick={onAddKey}>+ {tr('Add API key')}</Button>
      {/if}
    </div>
  {/if}

  {#if store.pageCursors.length > 1 || store.nextCursor}
    <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] pt-3 text-xs text-muted">
      <Button size="compact" disabled={store.loading || store.pageCursors.length <= 1} onclick={store.previousPage}>{tr(accounts ? 'Previous' : 'Previous keys')}</Button>
      <span>{tr('Page {current}', { current: store.pageCursors.length })}</span>
      <Button size="compact" disabled={store.loading || !store.nextCursor} onclick={store.nextPage}>{tr(accounts ? 'Next' : 'Next keys')}</Button>
    </div>
  {/if}
</section>

<Dialog copy={{ title: tr('Are you absolutely sure?'), kicker: tr('EXOROUTE CONTROL PLANE'), closeLabel: tr('Close dialog') }}
  open={store.keyToRemove !== null}
  role="alertdialog"
  actions={{ onClose: () => { store.keyToRemove = null; } }}
>
  <div class="grid gap-3">
    <p class="text-[13px] leading-normal text-muted">
      {tr(accounts ? 'Disconnect account “{name}”?' : 'Remove provider key “{name}”?', { name: store.keyToRemove?.name ?? '' })}
    </p>
    <div class="flex flex-wrap justify-end gap-2">
      <Button type="button" disabled={Boolean(store.deletingId)} onclick={() => { store.keyToRemove = null; }}>
        {tr('Cancel')}
      </Button>
      <Button
        type="button"
        class="border-fail/35 bg-fail/10 text-fail hover:bg-fail/15"
        disabled={Boolean(store.deletingId)}
        onclick={store.confirmRemove}
      >
        {#if store.deletingId}<LoaderCircle size={14} class="animate-spin" />{tr('Removing…')}{:else}{tr(accounts ? 'Disconnect account' : 'Remove key')}{/if}
      </Button>
    </div>
  </div>
</Dialog>
