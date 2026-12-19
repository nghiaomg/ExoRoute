<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import '../api-keys/feature-fixes.css';
  import { formatCount, formatCostMicroUsd, type Translate } from '../../lib/format';
  import { formatUtcTimestamp } from '../../lib/format-utc';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayApiKey } from '../../lib/types';
  import ApiKeyScopeFields from './ApiKeyScopeFields.svelte';
  import ApiKeyInspector from './ApiKeyInspector.svelte';
  import ApiKeyBreakdown from './ApiKeyBreakdown.svelte';
  import ApiKeyDetailPage from './ApiKeyDetailPage.svelte';
  import { EMPTY_METRICS, isStale } from './api-keys.data';
  import { createApiKeysStore } from './api-keys.store.svelte';

  interface Props { tr: Translate; locale: Locale; page?: DashboardPageRoute; onNavigate: (page: DashboardPageRoute) => void }
  let { tr, locale, page = 'api-keys', onNavigate }: Props = $props();
  const store = createApiKeysStore(() => tr, () => locale, () => page, (next) => onNavigate(next));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });

  function statusOf(key: GatewayApiKey): { label: string; badge: string } {
    if (store.isExpired(key)) return { label: tr('Expired'), badge: 'badge--fail' };
    if (!key.enabled) return { label: tr('Paused'), badge: '' };
    return { label: tr('Active'), badge: 'badge--ok' };
  }
  function budgetOf(key: GatewayApiKey): { pct: number | null; tone: string } {
    const limit = key.max_cost_micro_usd;
    if (limit == null) return { pct: null, tone: '' };
    const pct = limit > 0 ? ((key.spent_cost_micro_usd ?? 0) / limit) * 100 : 100;
    return { pct: Math.min(100, Math.max(0, pct)), tone: pct >= 95 ? 'is-fail' : pct >= 80 ? 'is-warn' : 'is-ok' };
  }
  function scopeChips(key: GatewayApiKey): string[] {
    const providers = key.allowed_provider_ids ?? [];
    const models = key.allowed_models ?? [];
    if (!providers.length && !models.length) return [tr('All')];
    return [
      providers.length ? `${providers.length} ${tr('Providers')}` : tr('All providers'),
      models.length ? `${models.length} ${tr('models')}` : tr('All models'),
    ];
  }
  function expiryText(key: GatewayApiKey): string {
    return key.expires_at ? formatUtcTimestamp(key.expires_at, locale) ?? key.expires_at : tr('Never used');
  }
</script>

{#if store.detailRouteId}
  <ApiKeyDetailPage apiKey={store.detailKey} keyId={store.detailRouteId} loading={store.loading} error={store.error} {tr} {locale} actions={{ onBack: () => onNavigate('api-keys'), onEdit: store.openEdit, onToggle: store.toggleEnabled, onNavigate, onRetry: () => store.load() }} />
{:else}
  <div class="page-head"><div><h1>{tr('API keys')}</h1><p class="lede">{tr('Client credentials for the gateway. Secrets are shown once at creation.')}</p></div><div class="actions"><button class="btn" type="button" onclick={store.exportKeys}>{tr('Export')}</button><button class="btn btn--solid" type="button" onclick={store.openCreate}>{tr('New API key')}</button></div></div>
  {#if store.error}
    <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => store.load()}>{tr('Retry')}</button></div>
  {:else}
    <dl class="metrics">
      <div class="metric"><dt>{tr('API keys')}</dt><dd>{formatCount(store.keys.length, locale)}</dd><p class="sub">{store.activeCount} {tr('Active')} · {store.pausedCount} {tr('Paused')} · {store.expiredCount} {tr('Expired')}</p></div>
      <div class="metric"><dt>{tr('Requests')}</dt><dd>{formatCount(store.recordedRequests, locale)}</dd><p class="sub">{tr('All keys')}</p></div>
      <div class="metric"><dt>{tr('Spend')}</dt><dd>{formatCostMicroUsd(store.monthlySpend, locale)}</dd><p class="sub">{store.limitedBudget ? `${tr('Cost')} ${formatCostMicroUsd(store.limitedBudget, locale)}` : tr('No limit')}</p></div>
      <div class="metric"><dt>{tr('Unlimited')}</dt><dd>{store.unlimitedKeys}</dd><p class="sub">{store.keys.length - store.unlimitedKeys} {tr('Keys')}</p></div>
    </dl>
    <ApiKeyBreakdown tr={tr} {locale} keys={store.keys} range={store.range} onRangeChange={(r) => void store.changeRange(r)} onInspect={(key) => onNavigate(`api-key-detail:${key.id}`)} />
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('API keys')}</h2><p>{store.visibleKeys.length} {tr('API keys')}</p></div></div>
      <div class="filters">
        <label class="field field--inline" style="flex:1 1 260px"><span class="sr-only">{tr('Search API keys')}</span><input class="input" type="search" placeholder={tr('Search keys…')} bind:value={store.searchQuery} /></label>
        <label class="field field--inline" style="flex:0 1 180px">
          <span class="sr-only">{tr('Filter keys')}</span>
          <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter keys')}>
            <option value="all">{tr('All statuses')}</option><option value="active">{tr('Active')}</option><option value="paused">{tr('Paused keys')}</option><option value="expired">{tr('Expired')}</option><option value="erroring">{tr('Keys with errors')}</option><option value="stale">{tr('Stale keys')}</option>
          </select>
        </label>
        <button class="btn btn--sm btn--ghost" type="button" style="align-self:flex-end" hidden={!store.searchQuery.trim() && store.statusFilter === 'all' && store.scopeFilter === 'all'} onclick={store.clearFilters}>{tr('Clear filters')}</button>
        <div class="seg view-seg" role="group" aria-label={tr('Table view')}>
          <button type="button" aria-pressed={store.view === 'table'} onclick={() => (store.view = 'table')}>{tr('Table view')}</button>
          <button type="button" aria-pressed={store.view === 'card'} onclick={() => (store.view = 'card')}>{tr('Card view')}</button>
        </div>
      </div>
      {#if store.view === 'table'}
      <div class="table-wrap" aria-live="polite">
        <table class="key-table"><thead><tr>
          <th scope="col">{tr('Key name')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Access scope')}</th><th scope="col">{tr('Cost')}</th><th scope="col">{tr('Expires')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col">{tr('Last used')}</th><th scope="col" class="num">{tr('Actions')}</th>
        </tr></thead><tbody>
          {#each store.visibleKeys as key (key.id)}
            {@const status = statusOf(key)}
            {@const budget = budgetOf(key)}
            {@const metrics = store.metrics[key.id]}
            <tr data-clickable onclick={() => onNavigate(`api-key-detail:${key.id}`)} tabindex="0" onkeydown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(`api-key-detail:${key.id}`); } }}>
              <td><div class="key-name-cell"><strong><button type="button" class="text-link" onclick={() => store.openEdit(key)}>{key.name}</button></strong><span class="mono">{key.id.slice(0, 8)}…</span></div></td>
              <td><span class="badge {status.badge}">{status.label}</span>{#if isStale(key)} <span class="badge badge--warn">{tr('Stale')}</span>{/if}</td>
              <td><div class="pill-row">{#each scopeChips(key) as chip (chip)}<span class="chip">{chip}</span>{/each}</div></td>
              <td>
                <div class="budget-cell">
                  {#if budget.pct === null}
                    <div class="budget-top"><span>{tr('No limit')}</span></div><span class="small muted mono">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)}</span>
                  {:else}
                    <div class="budget-top"><strong>{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, locale)}</strong><span class:text-fail={budget.pct >= 95} class:text-warn={budget.pct >= 80 && budget.pct < 95}>{Math.round(budget.pct)}%</span></div>
                    <div class="progress"><i class={budget.tone} style="width:{budget.pct}%"></i></div>
                  {/if}
                </div>
              </td>
              <td class="small nowrap" class:text-fail={store.isExpired(key)}>{expiryText(key)}</td>
              <td class="num">{metrics?.loaded ? formatCount(metrics.requests, locale) : '—'}{#if metrics?.loaded && metrics.failures > 0}<div class="small muted">{formatCount(metrics.failures, locale)} {tr('Failed requests')}</div>{/if}</td>
              <td class="small muted nowrap">{store.idleText(key)}</td>
              <td><div class="row-actions">
                <button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Export CSV for {name}', { name: key.name })} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'csv'); }}>CSV</button>
                <button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Export JSON for {name}', { name: key.name })} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'json'); }}>JSON</button>
                <button class="btn btn--sm key-action-pill btn-xs-outline" type="button" aria-label={tr('Details')} onclick={(e) => { e.stopPropagation(); onNavigate(`api-key-detail:${key.id}`); }}>{tr('Details')}</button>
                <button class="btn btn--sm" type="button" aria-label={tr('Edit')} onclick={(e) => { e.stopPropagation(); store.openEdit(key); }}>{tr('Edit')}</button>
                <button class="btn btn--sm" type="button" aria-label={tr('Rotate API key')} title={tr('Rotate secret')} onclick={(e) => { e.stopPropagation(); store.openRotate(key); }}>{tr('Rotate')}</button>
                <button class="btn btn--sm btn--danger" type="button" onclick={(e) => { e.stopPropagation(); store.askConfirm(key, 'delete'); }}>{tr('Delete')}</button>
              </div></td>
            </tr>
          {:else}<tr><td colspan="8" class="empty">{store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')}</td></tr>{/each}
        </tbody></table>
      </div>
      {:else}
        <div class="prov-grid">
          {#each store.visibleKeys as key (key.id)}
            {@const status = statusOf(key)}
            <article class="card">
              <div class="card-head"><div class="card-title">{key.name}</div><span class="badge {status.badge}">{status.label}</span></div>
              <p class="card-sub"><span class="mono">{key.id.slice(0, 8)}…</span> · {store.idleText(key)}</p>
              {#if isStale(key)}<span class="badge badge--warn">{tr('Stale')}</span>{/if}
              <div class="card-actions">
                <button class="btn btn--sm" type="button" aria-label={tr('Details')} onclick={() => onNavigate(`api-key-detail:${key.id}`)}>{tr('Details')}</button>
                <button class="btn btn--sm" type="button" aria-label={tr('Rotate API key')} title={tr('Rotate secret')} onclick={() => store.openRotate(key)}>{tr('Rotate')}</button>
                <button class="btn btn--sm" type="button" onclick={() => store.askConfirm(key, 'delete')}>{tr('Delete')}</button>
              </div>
            </article>
          {:else}<p class="empty">{store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')}</p>{/each}
        </div>
      {/if}
    </section>
  {/if}
{/if}

<ApiKeyInspector tr={tr} {locale} apiKey={store.inspectorKey} metrics={store.inspectorKey ? store.metrics[store.inspectorKey.id] ?? EMPTY_METRICS : EMPTY_METRICS} onClose={() => (store.inspectorKeyId = null)} {onNavigate} />

<dialog class="modal modal--drawer" open={store.keyDialogOpen} onclose={() => (store.keyDialogOpen = false)}>
  <form onsubmit={store.submitCreate}>
    <div class="modal-head"><div><h2>{store.createdKey ? tr('Key created') : tr('New API key')}</h2><p>{store.createdKey ? tr('Copy it now — it will not be shown again.') : tr('Create a client credential. The secret is shown once.')}</p></div></div>
    <div class="modal-body">
      {#if store.createdKey}
        <div class="otp-warn"><span aria-hidden="true">⚠</span><div><strong>{tr('Copy it now — it will not be shown again.')}</strong></div></div>
        <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" value={store.createdKey.name} readonly /></label>
        <div class="field"><span class="field-label">{tr('API key')}</span><div class="secret-box"><code>{store.createdKey.key}</code><button class="btn btn--sm btn--solid" type="button" onclick={() => store.copyValue(store.createdKey!.key, tr('API key'))}>{tr('Copy')}</button></div></div>
        <p class="form-note">{tr('Set Base URL')}: <code class="code-inline">{store.gatewayBaseUrl}</code> · {tr('Pass the key as a Bearer token')}: <code class="code-inline">Authorization: Bearer &lt;key&gt;</code></p>
      {:else}
        <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required placeholder={tr('e.g. staging-app')} bind:value={store.newName} /></label>
        <ApiKeyScopeFields modelRulesId="new-api-keys" {tr} providers={store.providerOptions} bind:selectedProviderIds={store.newProviders} bind:modelRules={store.newModels} bind:budgetUsd={store.newBudget} bind:expiresAt={store.newExpiresAt} />
      {/if}
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.keyDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.busy || !store.newName.trim()}>{store.createdKey ? tr('Done') : tr('Create key')}</button></div>
  </form>
</dialog>

<dialog class="modal modal--drawer" open={store.editDialogOpen} onclose={() => (store.editDialogOpen = false)}>
  <form onsubmit={store.submitEdit}>
    <div class="modal-head"><div><h2>{tr('Edit API key')}</h2><p>{store.editTarget ? tr('Adjust name, scope and state for "{name}".', { name: store.editTarget.name }) : ''}</p></div></div>
    <div class="modal-body"><label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required bind:value={store.editName} /></label><ApiKeyScopeFields {tr} providers={store.providerOptions} modelRulesId="edit-api-keys" bind:selectedProviderIds={store.editProviders} bind:modelRules={store.editModels} bind:budgetUsd={store.editBudget} bind:expiresAt={store.editExpiresAt} /><label class="check"><input type="checkbox" bind:checked={store.editEnabled} /><span>{tr('Key enabled')}</span></label></div>
    <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.editDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit" disabled={store.busy}>{tr('Save')}</button></div>
  </form>
</dialog>

<dialog class="modal" open={store.rotateDialogOpen} onclose={() => (store.rotateDialogOpen = false)}><div class="modal-head"><div><h2>{tr('Rotate API key?')}</h2><p>{tr('Rotate this key from the keys table to replace its secret without changing its id or scope.')}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.rotateDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="button" onclick={() => void store.runRotate()} disabled={store.busy}>{tr('Rotate key')}</button></div></dialog>

<dialog class="modal" open={store.confirmDialogOpen} onclose={() => (store.confirmDialogOpen = false)}><div class="modal-head"><div><h2>{store.confirmMode === 'delete' ? tr('Delete API key?') : tr('Disable API key?')}</h2><p>{store.confirmTarget ? (store.confirmMode === 'delete' ? tr('Permanently delete "{name}"? This cannot be undone.', { name: store.confirmTarget.name }) : tr('Requests using "{name}" will start failing immediately.', { name: store.confirmTarget.name })) : ''}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.confirmDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={store.runConfirm} disabled={store.busy}>{store.confirmMode === 'delete' ? tr('Delete permanently') : tr('Disable key')}</button></div></dialog>
