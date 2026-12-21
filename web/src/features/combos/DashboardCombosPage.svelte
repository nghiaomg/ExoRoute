<script lang="ts">
  import { Eye, Pencil, FlaskConical, Power, Copy, Trash2 } from '@lucide/svelte';
  import { onDestroy, onMount, untrack } from 'svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import { currentSearch } from '../../lib/router';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import { formatCount, formatDate, formatPercent, type Translate } from '../../lib/format';
  import type { GatewayCombo } from '../../lib/types';
  import ComboChain from './ComboChain.svelte';
  import ComboDetailsDialog from './ComboDetailsDialog.svelte';
  import ComboEditorDialog from './ComboEditorDialog.svelte';
  import ComboPreviewDialog from './ComboPreviewDialog.svelte';
  import ComboStats from './ComboStats.svelte';
  import { createCombosStore, type ConnectionState } from './combos.store.svelte';
  import './combos-v2.css';

  interface Props { tr: Translate; locale: Locale; actionRequest?: { id: number; page: DashboardPage } | null; onConnectionChange?: (state: ConnectionState) => void; onNavigate?: (page: DashboardPage) => void }
  let { tr, locale, actionRequest, onConnectionChange = () => {} }: Props = $props();
  const store = createCombosStore(() => tr, (next) => onConnectionChange(next));
  let detailId = $state<string | null>(null);
  let preview = $state<GatewayCombo | null>(null);
  const detail = $derived(store.combos.find(({ id }) => id === detailId));
  const isFiltered = $derived(store.filteredCombos.length !== store.combos.length);
  $effect(() => { if (actionRequest) untrack(() => store.openComboDialog(null)); });
  onMount(() => {
    detailId = new URLSearchParams(currentSearch()).get('open');
    void store.load();
  });
  onDestroy(() => store.dispose());
</script>

<div class="page-head">
  <div><h1>{tr('Combos')}</h1><p class="lede">{tr('Route models across providers with fallback chains and strategies.')}</p></div>
  <div class="actions"><button class="btn btn--solid" type="button" aria-label={tr('New combo')} onclick={() => store.openComboDialog(null)}>+ {tr('New combo')}</button></div>
</div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load combos')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
{:else}
  <dl class="metrics" aria-label={tr('Combos')}>
    <div class="metric"><dt>{tr('Total combos')}</dt><dd>{store.loading ? '—' : formatCount(store.combos.length, locale)}</dd><p class="sub">{store.enabledCombos} {tr('Enabled')} · {store.combos.length - store.enabledCombos} {tr('Disabled')}</p></div>
    <div class="metric"><dt>{tr('Enabled')}</dt><dd>{store.loading ? '—' : formatCount(store.enabledCombos, locale)}</dd><p class="sub">{tr('Ready to route')}</p></div>
    <div class="metric"><dt>{tr('Attempts routed')}</dt><dd>{store.usageComplete ? formatCount(store.totals.requests, locale) : '—'}</dd><p class="sub">{tr('Last 24 hours')}</p></div>
    <div class="metric"><dt>{tr('Success rate')}</dt><dd>{formatPercent(store.usageComplete && store.totals.requests ? 100 * store.totals.successes / store.totals.requests : null, locale)}</dd><p class="sub">{tr('Last 24 hours')}</p></div>
  </dl>
  <section class="panel" aria-labelledby="combos-title">
    <div class="sec-head">
      <div>
        <h2 id="combos-title">{tr('Combo list')}</h2>
        <p>{store.loading ? tr('Loading') : isFiltered ? `${store.filteredCombos.length} / ${store.combos.length} ${tr('combos')}` : `${store.combos.length} ${tr('combos')}`}</p>
      </div>
    </div>
    <div class="filters combo-filters">
      <label class="field field--inline combo-search"><span class="sr-only">{tr('Search combos')}</span><input class="input" type="search" placeholder={tr('Search by name, description or model…')} bind:value={store.search} /></label>
      <label class="field field--inline combo-strategy-filter">
        <span class="sr-only">{tr('Strategy')}</span>
        <select class="select" bind:value={store.strategyFilter} aria-label={tr('Filter by strategy')}><option value="all">{tr('All strategies')}</option>{#each store.strategyItems as strategy (strategy.value)}<option value={strategy.value}>{strategy.label}</option>{/each}</select>
      </label>
      <label class="field field--inline combo-status-filter">
        <span class="sr-only">{tr('Status')}</span>
        <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="on">{tr('Enabled')}</option><option value="off">{tr('Disabled')}</option></select>
      </label>
    </div>
    <div aria-live="polite">
      {#if !store.loading && store.filteredCombos.length}
        <div class="combo-grid">
          {#each store.filteredCombos as combo (combo.id)}
            {@const enabled = combo.enabled !== false}
            <article class="card" data-combo-card={combo.id} data-status={enabled ? 'enabled' : 'disabled'}>
              <div class="card-head">
                <div class="min-w-0">
                  <h3 class="card-title"><span class="mono truncate">{combo.name}</span></h3>
                  <div class="card-sub">{combo.targets.length} {tr('targets')}{#if combo.updated_at} · {formatDate(combo.updated_at, locale)}{/if}</div>
                </div>
                <div class="row gap-4">
                  <span class="chip chip--accent">{store.strategyLabel(combo.strategy)}</span>
                  <span class="badge" class:badge--ok={enabled}>{tr(enabled ? 'Enabled' : 'Disabled')}</span>
                </div>
              </div>
              <p class="combo-desc">{combo.description || tr('No description')}</p>
              <ComboChain {combo} {store} {tr} />
              <ComboStats usage={store.comboUsage(combo)} complete={store.usageComplete} total={store.totals.requests} {tr} {locale} />
              <div class="card-actions">
                <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Details')} title={tr('Details')} onclick={() => (detailId = combo.id)}><Eye size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Edit combo {name}', { name: combo.name })} title={tr('Edit combo')} onclick={() => store.openComboDialog(combo)}><Pencil size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon" type="button" aria-label={tr('Test')} title={tr('Test')} onclick={() => (preview = combo)}><FlaskConical size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr(enabled ? 'Disable' : 'Enable')} title={tr(enabled ? 'Disable' : 'Enable')} disabled={store.togglingIds.includes(combo.id)} onclick={() => void store.toggleCombo(combo)}><Power size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr('Duplicate combo {name}', { name: combo.name })} title={tr('Duplicate combo')} disabled={store.duplicateBusy} onclick={() => void store.duplicateCombo(combo)}><Copy size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={tr('Delete combo')} title={tr('Delete combo')} onclick={() => store.openDelete(combo)}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            </article>
          {/each}
        </div>
      {:else if !store.loading}
        <div class="empty-state">
          <strong>{tr(store.combos.length ? 'No combos match the current filters.' : 'No combos yet')}</strong>
          <p>{tr(store.combos.length ? 'Try a different search, or clear the filter.' : 'Route models across providers with fallback chains and strategies.')}</p>
          {#if store.combos.length}<button class="btn btn--sm" type="button" onclick={store.clearFilters}>{tr('Clear filters')}</button>
          {:else}<button class="btn btn--sm btn--solid" type="button" onclick={() => store.openComboDialog(null)}>+ {tr('New combo')}</button>{/if}
        </div>
      {/if}
    </div>
  </section>
{/if}

<ComboEditorDialog {store} {tr} />
{#if detail}
  <ComboDetailsDialog combo={detail} {store} {tr} {locale} onClose={() => (detailId = null)}
    onEdit={() => { store.openComboDialog(detail ?? null); detailId = null; }} onTest={() => (preview = detail ?? null)} />
{/if}
{#if preview}
  <ComboPreviewDialog combo={preview} {store} {tr} onClose={() => (preview = null)} />
{/if}

<Dialog bind:open={store.deleteDialogOpen} copy={{ title: tr('Delete combo?'), closeLabel: tr('Close dialog') }} ariaLabelledBy="combo-delete-title" preventClose={store.deleteBusy} role="alertdialog">
  <div class="modal-body"><p>{tr('Requests routed through {name} will fail until a replacement exists.', { name: store.deleteTarget?.name ?? tr('this combo') })}</p></div>
  <div class="modal-actions combo-dialog-actions">
    <button class="btn" type="button" disabled={store.deleteBusy} onclick={() => (store.deleteDialogOpen = false)}>{tr('Cancel')}</button>
    <button class="btn btn--danger" type="button" onclick={store.confirmDelete} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete combo')}</button>
  </div>
</Dialog>
