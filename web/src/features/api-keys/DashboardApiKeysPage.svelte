<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import { onDestroy, onMount } from 'svelte';
  import Input from '../../components/ui/Input.svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, type Translate } from '../../lib/format';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import type { Locale } from '../../lib/i18n';
  import ApiKeyScopeFields from './ApiKeyScopeFields.svelte';
  import ApiKeyInspector from './ApiKeyInspector.svelte';
  import ApiKeyBreakdown from './ApiKeyBreakdown.svelte';
  import ApiKeyDetailPage from './ApiKeyDetailPage.svelte';
  import { EMPTY_METRICS, KEY_RANGES, isStale } from './api-keys.data';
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
  <ApiKeyDetailPage
    apiKey={store.detailKey}
    keyId={store.detailRouteId}
    loading={store.loading}
    error={store.error}
    {tr}
    {locale}
    actions={{
      onBack: () => onNavigate('api-keys'),
      onEdit: store.openEdit,
      onToggle: store.toggleEnabled,
      onNavigate,
      onRetry: () => store.load(),
    }}
  />
{:else}
<div class="page-heading">
  <div class="heading-copy"><h1>{tr('API keys')}</h1><p>{tr('Client credentials for the gateway. Secrets are shown once at creation.')}</p></div>
  <div class="heading-actions">
    <Button class="action-button" type="button" onclick={store.exportKeys}><span class="button-icon"><svg class="icon"><use href="#i-download" /></svg></span><span class="button-label">{tr('Export')}</span></Button>
    <Button class="action-button primary" type="button" onclick={store.openCreate}><span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span><span class="button-label">{tr('New API key')}</span></Button>
  </div>
</div>
<div class="page-surface">
  {#if store.error}<div class="empty-state">{store.error} <Button class="mini-add" type="button" onclick={() => store.load()}>{tr('Retry')}</Button></div>
  {:else}
    <section class="key-guide" class:collapsed={!store.guideOpen} aria-label={tr('How to use API keys')}>
    <button type="button" class="guide-toggle" aria-expanded={store.guideOpen} onclick={() => (store.guideOpen = !store.guideOpen)}><strong>{tr('How to use API keys')}</strong><span>{store.guideOpen ? '−' : '+'}</span></button>
    {#if store.guideOpen}<div class="guide-body">
      <div><span>{tr('Step')} 1</span><p>{tr('Create a key')} — {tr('New API key')}</p></div>
      <div><span>{tr('Step')} 2</span><p>{tr('Set Base URL')}: <code>{store.gatewayBaseUrl}</code> <Button class="mini-add" type="button" onclick={() => store.copyValue(store.gatewayBaseUrl, tr('Copy base URL'))}>{tr('Copy base URL')}</Button></p></div>
      <div><span>{tr('Step')} 3</span><p>{tr('Pass the key as a Bearer token')}: <code>Authorization: Bearer &lt;key&gt;</code></p></div>
    </div>{/if}
  </section>

  <section class="stats-grid" aria-label={tr('API key overview')}>
      <StatsCard eyebrow={tr('Keys')} badge={{ tone: 'dot', text: String(store.activeCount) }} value={formatCount(store.keys.length, locale)} title={tr('Active Keys')} trend={`${store.activeCount} ${tr('Active')} · ${store.pausedCount} ${tr('Paused')} · ${store.failingCount} ${tr('keys with recent errors')}`} />
      <StatsCard eyebrow={tr('Traffic')} badge={{ text: KEY_RANGES.find((r) => r.key === store.range)?.label }} value={store.stats ? formatCount(store.stats.total_requests, locale) : '—'} title={tr('Requests')} trend={tr('Request volume in the selected time window')} />
      <StatsCard eyebrow={tr('Spend')} value={store.costValue} title={tr('Spend')} trend={store.stats ? `${tr('Input')} / ${tr('Output')} / ${tr('Cache')}: ${formatCompactTokenTotal(store.totalTokens, locale)}` : tr('Cost unavailable')} />
<button type="button" class="kpi-clickable" onclick={() => (store.statusFilter = store.statusFilter === 'erroring' ? 'all' : 'erroring')} title={tr('Keys with errors')}>
              <StatsCard eyebrow={tr('Reliability')} badge={{ tone: store.failingCount > 0 ? 'chip' : 'success', text: store.failingCount > 0 ? `${store.failingCount} ${tr('failed')}` : undefined }} value={store.stats ? formatCount(store.stats.failures, locale) : '—'} title={tr('Failures Today')} trend={store.stats ? `${store.stats.success_rate.toFixed(1)}% ${tr('success')}` : tr('24h window')} />
      </button>
    </section>
    <ApiKeyBreakdown tr={tr} {locale} keys={store.keys} range={store.range} onRangeChange={(r) => void store.changeRange(r)} onInspect={(key) => onNavigate(`api-key-detail:${key.id}`)} />
    <section class="course-card surface keys-board" aria-labelledby="keys-heading">
      <div class="card-title-row"><h2 id="keys-heading">{tr('Keys')}</h2><div class="view-switch"><button type="button" aria-pressed={store.view === 'table'} class:active={store.view === 'table'} onclick={() => (store.view = 'table')}>{tr('Table view')}</button><button type="button" aria-pressed={store.view === 'card'} class:active={store.view === 'card'} onclick={() => (store.view = 'card')}>{tr('Card view')}</button></div></div>
      <div class="page-toolbar items-center">
        <Input class="w-[min(280px,100%)] flex-[1_1_200px]" type="search" placeholder={tr('Search keys…')} aria-label={tr('Search API keys')} bind:value={store.searchQuery} />
        <SelectOptions class="prov-select" bind:value={store.statusFilter} items={[{ label: tr('All statuses'), value: 'all' }, { label: tr('Active'), value: 'active' }, { label: tr('Paused keys'), value: 'paused' }, { label: tr('Keys with errors'), value: 'erroring' }, { label: tr('Stale keys'), value: 'stale' }]} display={{ ariaLabel: tr('Filter keys') }} />
        <SelectOptions class="prov-select" bind:value={store.scopeFilter} items={[{ label: tr('All scopes'), value: 'all' }, { label: tr('Any model'), value: 'any' }, { label: tr('Restricted models'), value: 'restricted' }]} display={{ ariaLabel: tr('All scopes') }} />
        <SelectOptions class="prov-select" bind:value={store.sortBy} items={[{ label: tr('Most traffic'), value: 'traffic' }, { label: tr('Most failures'), value: 'failures' }, { label: tr('Last used recently'), value: 'lastUsed' }, { label: tr('Name A–Z'), value: 'name' }]} display={{ ariaLabel: tr('Sort by') }} />
      </div>
      {#if store.view === 'table'}
      <div class="key-table-wrap">
        <table class="key-table">
          <thead><tr><th>{tr('Key name & prefix')}</th><th>{tr('Operational status')}</th><th>{tr('Model scope')}</th><th>{tr('Traffic & tokens')}</th><th>{tr('Reliability')}</th><th>{tr('Last used')}</th><th>{tr('Actions')}</th></tr></thead>
          <tbody>
          {#each store.visibleKeys as key (key.id)}
            <tr class="key-row" onclick={() => onNavigate(`api-key-detail:${key.id}`)} tabindex="0" onkeydown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(`api-key-detail:${key.id}`); } }}>
              <td><button type="button" class="key-name" onclick={() => onNavigate(`api-key-detail:${key.id}`)}>{key.name}</button><div class="key-prefix"><code>{key.id.slice(0, 8)}…</code><button type="button" title={tr('Copy prefix')} onclick={() => store.copyValue(key.id, tr('Key prefix'))}><svg class="icon"><use href="#i-copy" /></svg></button></div>
                {#if key.max_cost_micro_usd != null || key.spent_cost_micro_usd != null}
                  <div class="muted tabular-nums">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, locale)}</div>
                {/if}
                {#if key.expires_at}
                  <div class="muted">{tr('Expires')} {formatUtcTimestamp(key.expires_at, locale) ?? key.expires_at}</div>
                {/if}
              </td>
              <td><span class="key-status-cell"><span class="status-badge {key.enabled ? 'complete' : 'pending'}" title={tr('Operational status')}><i></i>{store.statusLabel(key)}</span>{#if isStale(key)}<span class="badge-warn">{tr('Stale')}</span>{/if}</span></td>
              <td>
                {#if !key.scope_restricted}<span class="badge">{tr('Any model')}</span>
                {:else}<div class="scope-cell"><span class="badge">{key.allowed_models?.[0] ?? tr('Restricted models')}</span>{#if (key.allowed_models?.length ?? 0) > 1}<button type="button" class="badge more" onclick={() => (store.scopeOpen = store.scopeOpen === key.id ? null : key.id)}>+{(key.allowed_models?.length ?? 0) - 1}</button>{/if}</div>
                  {#if store.scopeOpen === key.id}<div class="scope-popover">{#each key.allowed_models ?? [] as model}<code>{model}</code>{/each}</div>{/if}{/if}
              </td>
              <td class="numeric tabular-nums">{store.metrics[key.id]?.loaded ? `${formatCount(store.metrics[key.id].requests, locale)} ${tr('requests')}` : '—'}<div class="muted">{store.metrics[key.id]?.loaded ? `${formatCompactTokenTotal(store.metrics[key.id].tokens, locale)} ${tr('Tokens')}` : ''}</div></td>
              <td class="numeric tabular-nums"><span class="reliability-pair"><span class="reliability-rate tabular-nums">{store.metrics[key.id]?.loaded ? (store.metrics[key.id].successRate?.toFixed(1) ?? '—') + '%' : '—'}</span>{#if (store.metrics[key.id]?.failures ?? 0) > 0}<button type="button" class="badge-warn error-badge tabular-nums {store.failureTone(store.metrics[key.id].failures, store.metrics[key.id].requests)}" title={tr('Failed requests using this key')} onclick={(e) => { e.stopPropagation(); onNavigate(`api-key-detail:${key.id}`); }}>{formatCount(store.metrics[key.id].failures, locale)} {tr('failed')}</button>{/if}</span></td>
              <td title={key.last_used_at ?? ''}>{store.idleText(key)}</td>
              <td class="row-actions">
                <button type="button" class="key-action-pill btn-xs-outline" aria-label={tr('Export CSV for {name}', { name: key.name })} title={tr('Export CSV')} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'csv'); }}>CSV</button>
                <button type="button" class="key-action-pill btn-xs-outline" aria-label={tr('Export JSON for {name}', { name: key.name })} title={tr('Export JSON')} onclick={(e) => { e.stopPropagation(); void store.exportKey(key, 'json'); }}>JSON</button>
                <button type="button" class="action-detail key-action-pill btn-xs-outline" title={tr('Details')} aria-label={tr('Details')} onclick={(e) => { e.stopPropagation(); onNavigate(`api-key-detail:${key.id}`); }}>{tr('Details')}</button>
                <button type="button" class="key-action-pill btn-xs-outline" title={tr('Rotate secret')} aria-label={tr('Rotate API key')} onclick={(e) => { e.stopPropagation(); store.openRotate(key); }}><svg class="icon"><use href="#i-refresh" /></svg></button>
                <button type="button" title={tr('Edit key')} aria-label={tr('Edit key')} onclick={(e) => { e.stopPropagation(); store.openEdit(key); }}><svg class="icon"><use href="#i-edit" /></svg></button><button type="button" title={key.enabled ? tr('Pause') : tr('Resume')} aria-label={key.enabled ? tr('Pause') : tr('Resume')} onclick={(e) => { e.stopPropagation(); key.enabled ? store.askConfirm(key, 'disable') : store.toggleEnabled(key); }}>{#if key.enabled}<span class="pause-mark">II</span>{:else}<svg class="icon"><use href="#i-play" /></svg>{/if}</button><button type="button" class="danger" title={tr('Delete permanently')} aria-label={tr('Delete permanently')} onclick={(e) => { e.stopPropagation(); store.askConfirm(key, 'delete'); }}><svg class="icon"><use href="#i-trash" /></svg></button>
              </td>
            </tr>
          {/each}
          </tbody>
        </table>
      </div>
      {:else}
      <div class="key-cards">
        {#each store.visibleKeys as key (key.id)}
          <article class="key-card">
            <button type="button" class="key-name" onclick={() => onNavigate(`api-key-detail:${key.id}`)}>{key.name}</button>
            <div class="key-prefix"><code>{key.id.slice(0, 8)}…</code><button type="button" title={tr('Copy prefix')} onclick={() => store.copyValue(key.id, tr('Key prefix'))}><svg class="icon"><use href="#i-copy" /></svg></button></div>
            {#if key.max_cost_micro_usd != null || key.spent_cost_micro_usd != null}
              <p class="muted tabular-nums">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, locale)}</p>
            {/if}
            {#if key.expires_at}<p class="muted">{tr('Expires')} {formatUtcTimestamp(key.expires_at, locale) ?? key.expires_at}</p>{/if}
            <p><span class="status {key.enabled ? 'complete' : 'pending'}">{store.statusLabel(key)}</span>{#if isStale(key)} <span class="badge-warn">{tr('Stale')}</span>{/if}</p>
            <p class="muted">{store.idleText(key)}</p>
            <div class="card-metrics tabular-nums"><span>{store.metrics[key.id]?.loaded ? formatCount(store.metrics[key.id].requests, locale) : '—'} {tr('Requests')}</span><span>{store.metrics[key.id]?.loaded ? formatCompactTokenTotal(store.metrics[key.id].tokens, locale) : '—'} {tr('Tokens')}</span></div>
            <div class="card-actions"><Button class="mini-add" type="button" onclick={() => store.openEdit(key)}>{tr('Edit key')}</Button><Button class="mini-add" type="button" aria-label={tr('Rotate API key')} title={tr('Rotate secret')} onclick={() => store.openRotate(key)}>{tr('Rotate')}</Button><Button class="mini-add" type="button" onclick={() => store.askConfirm(key, 'delete')}>{tr('Revoke')}</Button></div>
          </article>
        {/each}
      </div>
      {/if}
      {#if store.loading}<div class="empty-state">{tr('Loading…')}</div>{:else if store.visibleKeys.length === 0}<div class="empty-state">{store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')}</div>{/if}
    </section>
  {/if}
</div>
{/if}

<ApiKeyInspector tr={tr} {locale} apiKey={store.inspectorKey} metrics={store.inspectorKey ? store.metrics[store.inspectorKey.id] ?? EMPTY_METRICS : EMPTY_METRICS} onClose={() => (store.inspectorKeyId = null)} {onNavigate} />

<!-- New API key (preserved reauth + one-time secret reveal) -->
<Dialog copy={{ title: store.createdKey ? tr('Key created') : tr('New API key'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.keyDialogOpen}>
  <form class="modal-form key-created-form" onsubmit={store.submitCreate}>
    <p class="modal-description">{store.createdKey ? tr('Copy it now — it will not be shown again.') : tr('Create a client credential. The secret is shown once.')}</p>
    {#if store.createdKey}
      <div class="key-created-card mt-4 flex flex-col gap-1.5 rounded-[14px] border border-line bg-surface-sunken px-[18px] py-4"><strong>{store.createdKey.name}</strong><div class="key-created-row mt-1 flex w-full min-w-0 items-center gap-2"><code class="key-created-value min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-[10px] border border-text-dim bg-surface px-3.5 py-2.5 text-[13px] tracking-[0.02em] select-all">{store.createdKey.key}</code><Button class="key-created-copy page-action shrink-0 whitespace-nowrap" type="button" onclick={() => store.copyValue(store.createdKey!.key, tr('API key'))}><svg class="icon"><use href="#i-copy" /></svg> {tr('Copy')}</Button></div></div>
      <div class="modal-actions key-created-actions"><Button class="page-action primary" type="button" onclick={() => (store.keyDialogOpen = false)}>{tr('Done')}</Button></div>
    {:else}
      <div class="modal-fields"><label class="field provd-wide">{tr('Key name')}<Input type="text" required placeholder={tr('e.g. staging-app')} bind:value={store.newName} /></label><div class="field provd-wide api-key-create-scope"><ApiKeyScopeFields modelRulesId="new-api-key-model-rules" {tr} providers={store.providerOptions} bind:selectedProviderIds={store.newProviders} bind:modelRules={store.newModels} bind:budgetUsd={store.newBudget} bind:expiresAt={store.newExpiresAt} /></div></div>
      <div class="modal-actions"><Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button><Button class="page-action primary" type="submit" disabled={store.busy || !store.newName.trim()}>{tr('Create key')}</Button></div>
    {/if}
  </form>
</Dialog>

<!-- Edit key -->
<Dialog copy={{ title: tr('Edit API key'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.editDialogOpen} variant='wide' class="edit-key-dialog">
  <form class="edit-key-form modal-form" onsubmit={store.submitEdit}>
    <p class="modal-description">{store.editTarget ? tr('Adjust name, scope and state for "{name}".', { name: store.editTarget.name }) : ''}</p>
    <div class="edit-key-fields modal-fields grid-cols-[minmax(0,1fr)_minmax(0,1fr)]! gap-3.5! max-[640px]:grid-cols-1!">
      <label class="field col-span-full">{tr('Key name')}<Input type="text" required bind:value={store.editName} /></label>
      <div class="edit-key-scope col-span-full rounded-xl border border-line bg-surface-sunken p-3.5"><ApiKeyScopeFields {tr} providers={store.providerOptions} modelRulesId="edit-api-key-model-rules" bind:selectedProviderIds={store.editProviders} bind:modelRules={store.editModels} bind:budgetUsd={store.editBudget} bind:expiresAt={store.editExpiresAt} /></div>
      <label class="edit-key-enabled col-span-full cursor-pointer"><Input type="checkbox" bind:checked={store.editEnabled} /><span class="edit-key-enabled-text"><strong>{tr('Key enabled')}</strong></span></label>
    </div>
    <div class="modal-actions edit-key-footer pt-3 border-t border-line"><Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button><Button class="page-action primary" type="submit" disabled={store.busy}>{tr('Save')}</Button></div>
  </form>
</Dialog>

<!-- Rotate key confirm -->
<Dialog copy={{ title: tr('Rotate API key?'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.rotateDialogOpen}>
  <p class="modal-description">{tr('Rotate this key from the keys table to replace its secret without changing its id or scope.')}</p>
  <div class="modal-actions">
    <Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button>
    <Button class="page-action primary" type="button" onclick={() => void store.runRotate()} disabled={store.busy}>{tr('Rotate key')}</Button>
  </div>
</Dialog>

<!-- Disable / delete confirm -->
<Dialog copy={{ title: store.confirmMode === 'delete' ? tr('Delete API key?') : tr('Disable API key?'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.confirmDialogOpen}>
  <p class="modal-description">{store.confirmTarget ? (store.confirmMode === 'delete' ? tr('Permanently delete "{name}"? This cannot be undone.', { name: store.confirmTarget.name }) : tr('Requests using "{name}" will start failing immediately.', { name: store.confirmTarget.name })) : ''}</p>
  <div class="modal-actions"><Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button><Button class="page-action danger" type="button" onclick={store.runConfirm} disabled={store.busy}>{store.confirmMode === 'delete' ? tr('Delete permanently') : tr('Disable key')}</Button></div>
</Dialog>

<style>
  /* The shared `.row-actions button` rule forces every control into a 24px
     inline-grid cell, which truncates the "Details" label into the pencil
     icon. Give the label its intrinsic width and keep the icon buttons fixed. */
  .row-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
  }
  .row-actions > button {
    flex-shrink: 0;
  }
  .row-actions button.key-action-pill {
    width: auto;
    min-width: fit-content;
    height: 28px;
    padding: 0 8px;
    white-space: nowrap;
  }
  .row-actions .action-detail {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: auto;
    height: auto;
    flex-shrink: 0;
    white-space: nowrap;
    line-height: 1.25;
  }

  /* Status badges use different box models and font sizes globally, so their
     baselines drift. Normalize both onto one horizontal centerline. */
  .key-status-cell {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: nowrap;
  }
  .key-status-cell .status-badge,
  .key-status-cell .badge-warn {
    display: inline-flex;
    align-items: center;
    margin: 0;
    line-height: 1.25;
    white-space: nowrap;
  }

  /* A bare text node followed by the failed-count badge had no gap at all. */
  .reliability-pair {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
  }
  .reliability-rate,
  .reliability-pair .error-badge {
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
  }
  .reliability-pair .error-badge {
    margin: 0;
    flex-shrink: 0;
  }
  /* The shared `.modal-form label { display: grid }` rule outranks utility
     classes, which stacked the checkbox above its label. These scoped rules
     restore a compact inline row and bounded widths for the modal children. */
  .edit-key-form,
  .edit-key-fields,
  .edit-key-scope,
  .edit-key-enabled,
  .edit-key-enabled-text {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }

  /* Keep the one-time secret reveal inside the dialog: a long `exo_…` value
     must shrink and ellipsize instead of widening the modal and clipping its
     Copy/Done actions. */
  .key-created-form,
  .key-created-card,
  .key-created-row {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  .key-created-card > div {
    min-width: 0;
  }
  .key-created-value {
    display: block;
    flex: 1 1 0%;
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    white-space: nowrap;
  }
  .key-created-copy {
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .key-created-actions {
    display: flex;
    justify-content: flex-end;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  /* The card is the single scroll owner in this dialog (see the
     edit-key-dialog shell in modals-and-quota.css). Fields must not
     become a second padded scroll layer, or the scrollbar floats away
     from the card edge leaving a dead gap. */
  .edit-key-fields {
    overflow-x: hidden;
  }

  .edit-key-enabled {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    cursor: pointer;
  }

  .edit-key-enabled :global(input[type='checkbox']) {
    width: 16px;
    height: 16px;
    flex: 0 0 auto;
    margin: 0;
    padding: 0;
    border: 0;
    accent-color: var(--accent);
  }

  .edit-key-enabled-text {
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
