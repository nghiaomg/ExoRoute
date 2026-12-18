<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, type Translate } from '../../lib/format';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import ApiKeyScopeFields from './ApiKeyScopeFields.svelte';
  import ApiKeyInspector from './ApiKeyInspector.svelte';
  import ApiKeyBreakdown from './ApiKeyBreakdown.svelte';
  import ApiKeyDetailPage from './ApiKeyDetailPage.svelte';
  import { EMPTY_METRICS, isStale } from './api-keys.data';
  import { formatUtcTimestamp } from '../../lib/format-utc';
  import { createApiKeysStore } from './api-keys.store.svelte';

  interface Props { tr: Translate; locale: Locale; page?: DashboardPageRoute; onNavigate: (page: DashboardPageRoute) => void }
  let { tr, locale, page = 'api-keys', onNavigate }: Props = $props();
  const store = createApiKeysStore(() => tr, () => locale, () => page, (next) => onNavigate(next));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

{#if store.detailRouteId}
  <ApiKeyDetailPage apiKey={store.detailKey} keyId={store.detailRouteId} loading={store.loading} error={store.error} {tr} {locale} actions={{ onBack: () => onNavigate('api-keys'), onEdit: store.openEdit, onToggle: store.toggleEnabled, onNavigate, onRetry: () => store.load() }} />
{:else}
  <div class="page-head"><div><h1>{tr('API keys')}</h1><p class="lede">{tr('Client credentials for the gateway. Secrets are shown once at creation.')}</p></div><div class="actions"><button class="btn" type="button" onclick={store.exportKeys}>{tr('Export')}</button><button class="btn btn--solid" type="button" onclick={store.openCreate}>{tr('New API key')}</button></div></div>
  {#if store.error}
    <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => store.load()}>{tr('Retry')}</button></div>
  {:else}
    <section class="panel">
      <div class="sec-head"><button class="btn btn--sm" type="button" aria-expanded={store.guideOpen} onclick={() => (store.guideOpen = !store.guideOpen)}>{tr('How to use API keys')}</button></div>
      {#if store.guideOpen}<div class="card"><p class="card-sub">{tr('Create a key')} · {tr('Set Base URL')}: <code class="mono-chip">{store.gatewayBaseUrl}</code> · {tr('Pass the key as a Bearer token')}: <code class="mono-chip">Authorization: Bearer &lt;key&gt;</code></p></div>{/if}
    </section>
    <dl class="metrics">
      <div class="metric"><dt>{tr('Active Keys')}</dt><dd>{formatCount(store.keys.length, locale)}</dd><p class="sub">{store.activeCount} {tr('Active')}</p></div>
      <div class="metric"><dt>{tr('Requests')}</dt><dd>{store.stats ? formatCount(store.stats.total_requests, locale) : '—'}</dd></div>
      <div class="metric"><dt>{tr('Spend')}</dt><dd>{store.costValue}</dd></div>
      <div class="metric"><dt>{tr('Failures Today')}</dt><dd>{store.stats ? formatCount(store.stats.failures, locale) : '—'}</dd></div>
    </dl>
    <ApiKeyBreakdown tr={tr} {locale} keys={store.keys} range={store.range} onRangeChange={(r) => void store.changeRange(r)} onInspect={(key) => onNavigate(`api-key-detail:${key.id}`)} />
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('Keys')}</h2></div><div class="seg" role="group"><button type="button" aria-pressed={store.view === 'table'} onclick={() => (store.view = 'table')}>{tr('Table view')}</button><button type="button" aria-pressed={store.view === 'card'} onclick={() => (store.view = 'card')}>{tr('Card view')}</button></div></div>
      <div class="filters">
        <input class="input field--inline" type="search" placeholder={tr('Search keys…')} aria-label={tr('Search API keys')} bind:value={store.searchQuery} />
        <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter keys')}><option value="all">{tr('All statuses')}</option><option value="active">{tr('Active')}</option><option value="paused">{tr('Paused keys')}</option><option value="erroring">{tr('Keys with errors')}</option><option value="stale">{tr('Stale keys')}</option></select>
        <select class="select" bind:value={store.sortBy} aria-label={tr('Sort by')}><option value="traffic">{tr('Most traffic')}</option><option value="failures">{tr('Most failures')}</option><option value="lastUsed">{tr('Last used recently')}</option><option value="name">{tr('Name A–Z')}</option></select>
      </div>
      {#if store.view === 'table'}
        <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Key name & prefix')}</th><th scope="col">{tr('Operational status')}</th><th scope="col">{tr('Traffic & tokens')}</th><th scope="col">{tr('Reliability')}</th><th scope="col">{tr('Last used')}</th><th scope="col">{tr('Actions')}</th></tr></thead><tbody>
          {#each store.visibleKeys as key (key.id)}
            <tr data-clickable onclick={() => onNavigate(`api-key-detail:${key.id}`)} tabindex="0" onkeydown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(`api-key-detail:${key.id}`); } }}>
              <td><button type="button" class="text-link" onclick={() => store.openEdit(key)}>{key.name}</button><div class="mono-chip">{key.id.slice(0, 8)}…</div>{#if key.max_cost_micro_usd != null}<p class="form-note">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, locale)}</p>{/if}{#if key.expires_at}<p class="form-note">{tr('Expires')} {formatUtcTimestamp(key.expires_at, locale) ?? key.expires_at}</p>{/if}</td>
              <td><span class="badge {key.enabled ? 'badge--ok' : 'badge--off'}">{store.statusLabel(key)}</span>{#if isStale(key)} <span class="badge badge--warn">{tr('Stale')}</span>{/if}</td>
              <td class="num">{store.metrics[key.id]?.loaded ? formatCount(store.metrics[key.id].requests, locale) : '—'}<div class="form-note">{store.metrics[key.id]?.loaded ? formatCompactTokenTotal(store.metrics[key.id].tokens, locale) : ''}</div></td>
              <td class="num">{store.metrics[key.id]?.loaded ? (store.metrics[key.id].successRate?.toFixed(1) ?? '—') + '%' : '—'}</td>
              <td>{store.idleText(key)}</td>
              <td><div class="toolbar"><button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Export CSV for {name}', { name: key.name })} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'csv'); }}>CSV</button><button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Export JSON for {name}', { name: key.name })} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'json'); }}>JSON</button><button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Details')} onclick={(e) => { e.stopPropagation(); onNavigate(`api-key-detail:${key.id}`); }}>{tr('Details')}</button><button class="btn btn--sm" type="button" aria-label={tr('Rotate API key')} title={tr('Rotate secret')} onclick={(e) => { e.stopPropagation(); store.openRotate(key); }}>{tr('Rotate API key')}</button><button class="btn btn--sm btn--danger" type="button" onclick={(e) => { e.stopPropagation(); store.askConfirm(key, 'delete'); }}>{tr('Delete permanently')}</button></div></td>
            </tr>
          {/each}
        </tbody></table></div>
      {:else}
        <div class="grid-3">{#each store.visibleKeys as key (key.id)}<article class="card"><div class="card-head"><div class="card-title">{key.name}</div><span class="badge {key.enabled ? 'badge--ok' : 'badge--off'}">{store.statusLabel(key)}</span></div><p class="card-sub">{key.id.slice(0, 8)}… · {store.idleText(key)}</p><div class="card-actions"><button class="btn btn--sm" type="button" aria-label={tr('Details')} onclick={() => onNavigate(`api-key-detail:${key.id}`)}>{tr('Details')}</button><button class="btn btn--sm" type="button" aria-label={tr('Rotate API key')} onclick={() => store.openRotate(key)}>{tr('Rotate API key')}</button><button class="btn btn--sm" type="button" onclick={() => store.askConfirm(key, 'delete')}>{tr('Revoke')}</button></div></article>{/each}</div>
      {/if}
      {#if store.loading}<p class="empty">{tr('Loading…')}</p>{:else if store.visibleKeys.length === 0}<p class="empty">{store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')}</p>{/if}
    </section>
  {/if}
{/if}

<ApiKeyInspector tr={tr} {locale} apiKey={store.inspectorKey} metrics={store.inspectorKey ? store.metrics[store.inspectorKey.id] ?? EMPTY_METRICS : EMPTY_METRICS} onClose={() => (store.inspectorKeyId = null)} {onNavigate} />

<dialog class="modal modal--drawer" open={store.keyDialogOpen} onclose={() => (store.keyDialogOpen = false)}>
  <form onsubmit={store.submitCreate}>
    <div class="modal-head"><div><h2>{store.createdKey ? tr('Key created') : tr('New API key')}</h2><p>{store.createdKey ? tr('Copy it now — it will not be shown again.') : tr('Create a client credential. The secret is shown once.')}</p></div></div>
    <div class="modal-body">
      {#if store.createdKey}<div class="banner banner--ok"><div class="banner-body"><strong>{store.createdKey.name}</strong><p class="mono-chip">{store.createdKey.key}</p></div><button class="btn btn--sm" type="button" onclick={() => store.copyValue(store.createdKey!.key, tr('API key'))}>{tr('Copy')}</button></div>
      {:else}<label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required placeholder={tr('e.g. staging-app')} bind:value={store.newName} /></label><ApiKeyScopeFields modelRulesId="new-api-key-model-rules" {tr} providers={store.providerOptions} bind:selectedProviderIds={store.newProviders} bind:modelRules={store.newModels} bind:budgetUsd={store.newBudget} bind:expiresAt={store.newExpiresAt} />{/if}
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.keyDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.busy || !store.newName.trim()}>{store.createdKey ? tr('Done') : tr('Create key')}</button></div>
  </form>
</dialog>

<dialog class="modal modal--drawer" open={store.editDialogOpen} onclose={() => (store.editDialogOpen = false)}>
  <form onsubmit={store.submitEdit}>
    <div class="modal-head"><div><h2>{tr('Edit API key')}</h2><p>{store.editTarget ? tr('Adjust name, scope and state for "{name}".', { name: store.editTarget.name }) : ''}</p></div></div>
    <div class="modal-body"><label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required bind:value={store.editName} /></label><ApiKeyScopeFields {tr} providers={store.providerOptions} modelRulesId="edit-api-key-model-rules" bind:selectedProviderIds={store.editProviders} bind:modelRules={store.editModels} bind:budgetUsd={store.editBudget} bind:expiresAt={store.editExpiresAt} /><label class="check"><input type="checkbox" bind:checked={store.editEnabled} /><span>{tr('Key enabled')}</span></label></div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.editDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.busy}>{tr('Save')}</button></div>
  </form>
</dialog>

<dialog class="modal" open={store.rotateDialogOpen} onclose={() => (store.rotateDialogOpen = false)}><div class="modal-head"><div><h2>{tr('Rotate API key?')}</h2><p>{tr('Rotate this key from the keys table to replace its secret without changing its id or scope.')}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.rotateDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="button" onclick={() => void store.runRotate()} disabled={store.busy}>{tr('Rotate key')}</button></div></dialog>

<dialog class="modal" open={store.confirmDialogOpen} onclose={() => (store.confirmDialogOpen = false)}><div class="modal-head"><div><h2>{store.confirmMode === 'delete' ? tr('Delete API key?') : tr('Disable API key?')}</h2><p>{store.confirmTarget ? (store.confirmMode === 'delete' ? tr('Permanently delete "{name}"? This cannot be undone.', { name: store.confirmTarget.name }) : tr('Requests using "{name}" will start failing immediately.', { name: store.confirmTarget.name })) : ''}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.confirmDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={store.runConfirm} disabled={store.busy}>{store.confirmMode === 'delete' ? tr('Delete permanently') : tr('Disable key')}</button></div></dialog>
