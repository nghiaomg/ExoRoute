<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { COMBO_STRATEGIES } from '../../lib/api';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCount } from '../../lib/format';
  import ComboEditorDialog from './ComboEditorDialog.svelte';
  import ComboDetailsDialog from './ComboDetailsDialog.svelte';
  import type { GatewayCombo } from '../../lib/types';
  import { createCombosStore, type ConnectionState } from './combos.store.svelte';

  interface Props { tr: Translate; locale: Locale; actionRequest?: { id: number; page: DashboardPage } | null; onNavigate?: (page: DashboardPage) => void; onConnectionChange?: (state: ConnectionState) => void }
  let { tr, locale, actionRequest, onNavigate = () => {}, onConnectionChange = () => {} }: Props = $props();
  const store = createCombosStore(() => tr, (next) => onConnectionChange(next));
  let detail = $state<GatewayCombo | null>(null);
  $effect(() => { if (actionRequest) void store.openComboDialog(null); });
  onMount(() => { void store.load(); });
  onDestroy(() => store.dispose());
</script>

<div class="page-head"><div><h1>{tr('Combos')}</h1><p class="lede">{tr('Route models across providers with fallback chains and strategies.')}</p></div><div class="actions"><button class="btn btn--solid" type="button" onclick={() => store.openComboDialog(null)}>{tr('New combo')}</button></div></div>

{#if store.errorMessage}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr('Could not load combos')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
{:else if store.loading}
  <dl class="metrics" aria-label={tr('Loading')}>{#each Array(4) as _, i (i)}<div class="metric"><dt>{tr('Loading')}</dt><dd>—</dd></div>{/each}</dl>
{:else}
  <dl class="metrics">
    <div class="metric"><dt>{tr('Combos')}</dt><dd>{store.combos.length}</dd><p class="sub">{store.enabledCombos} {tr('Enabled')}</p></div>
    <div class="metric"><dt>{tr('Targets')}</dt><dd>{store.totalTargets}</dd><p class="sub">{store.strategies} {tr('strategies')}</p></div>
    <div class="metric"><dt>{tr('Attempts routed')}</dt><dd>{store.routeBreakdownAvailable ? formatCount([...store.routeStats.values()].reduce((n, row) => n + row.requests, 0), locale) : '—'}</dd><p class="sub">{tr('Routes')}</p></div>
    <div class="metric"><dt>{tr('Failures')}</dt><dd>{store.routeBreakdownAvailable ? formatCount([...store.routeStats.values()].reduce((n, row) => n + row.failures, 0), locale) : '—'}</dd><p class="sub">{tr('Requests')}</p></div>
  </dl>
  <section class="panel">
    <div class="sec-head">
      <div><h2>{tr('Combos')}</h2><p>{store.combos.length} {tr('combos')} · {store.totalTargets} {tr('targets')} · {store.strategies} {tr('strategies')}</p></div>
      <button class="btn btn--sm btn--ghost" type="button" hidden={!store.search && store.strategyFilter === 'all' && store.statusFilter === 'all'} onclick={store.clearFilters}>{tr('Clear filters')}</button>
    </div>
    <div class="filters">
      <label class="field field--inline min-w-0 grow shrink basis-[240px]"><span class="sr-only">{tr('Search combos')}</span><input class="input" type="search" placeholder={tr('Search combos...')} bind:value={store.search} /></label>
      <label class="field field--inline min-w-0 grow-0 shrink basis-[180px]">
        <span class="sr-only">{tr('Strategy')}</span>
        <select class="select" bind:value={store.strategyFilter} aria-label={tr('Filter by strategy')}><option value="all">{tr('All strategies')}</option>{#each COMBO_STRATEGIES as strategy}<option value={strategy.value}>{tr(strategy.label)}</option>{/each}<option value="round_robin">{tr('Round robin')}</option></select>
      </label>
      <label class="field field--inline min-w-0 grow-0 shrink basis-[170px]">
        <span class="sr-only">{tr('Status')}</span>
        <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter by status')}><option value="all">{tr('All statuses')}</option><option value="on">{tr('Enabled')}</option><option value="off">{tr('Disabled')}</option></select>
      </label>
    </div>
    <div class="combo-grid grid grid-cols-4 gap-[16px] max-[1180px]:grid-cols-2 max-[720px]:grid-cols-1" aria-live="polite">
      {#each store.filteredCombos as combo (combo.id)}
        {@const usage = store.comboUsage(combo)}
        {@const pct = store.successPct(combo)}
        <article class="card" data-status={combo.enabled !== false ? 'enabled' : 'disabled'}>
          <div class="card-head">
            <div class="card-title"><span class="truncate">{combo.name}</span></div>
            <div class="row gap-6"><span class="badge">{store.strategyLabel(combo.strategy)}</span><label class="switch"><input type="checkbox" checked={combo.enabled !== false} onchange={() => store.toggleCombo(combo)} aria-label={tr('Enable combo')} /><span class="switch-track"><span class="switch-thumb"></span></span></label></div>
          </div>
          <p class="combo-desc">{#if usage}{formatCount(usage.requests, locale)} {tr('requests')}{pct !== null ? ` · ${tr('{count}% success', { count: pct })}` : ''}{:else}{combo.targets.length} {tr('targets')}{/if}</p>
          <div class="chain">
            {#each combo.targets as target, i (i)}
              <div class="chain-item"><span class="chain-index">{i + 1}</span><span class="chain-main"><span class="mono">{target.combo_id ?? store.targetLabel(target)}</span>{#if target.provider_id}<span class="chain-provider">{store.providerNameById.get(target.provider_id) ?? target.provider_id}</span>{/if}</span>{#if target.weight != null}<span class="badge weight-pill">{target.weight}</span>{/if}</div>
            {/each}
          </div>
          <div class="card-actions">
            <button class="btn btn--sm" type="button" onclick={() => (detail = combo)}>{tr('Details')}</button>
            <button class="btn btn--sm" type="button" aria-label={tr('Edit combo {name}', { name: combo.name })} onclick={() => store.openComboDialog(combo)}>{tr('Edit combo')}</button>
            <button class="btn btn--sm" type="button" aria-label={tr('Copy combo ID {name}', { name: combo.name })} onclick={() => store.copyComboId(combo)}>{tr('Copy combo ID')}</button>
            <button class="btn btn--sm" type="button" onclick={() => void store.duplicateCombo(combo)}>{tr('Duplicate combo {name}', { name: combo.name })}</button>
            <button class="btn btn--sm btn--danger" type="button" onclick={() => store.openDelete(combo)}>{tr('Delete combo')}</button>
          </div>
        </article>
      {:else}<div class="empty-state"><strong>{tr('No combos match the current filters.')}</strong><p>{tr('Try a different search, or clear the filter.')}</p><button class="btn btn--sm" type="button" onclick={store.clearFilters}>{tr('Clear filters')}</button></div>{/each}
    </div>
  </section>
{/if}

<ComboEditorDialog {store} {tr} />
<ComboDetailsDialog combo={detail} {store} {tr} {locale} onClose={() => (detail = null)} onEdit={(combo) => { detail = null; store.openComboDialog(combo); }} />

<dialog class="modal" open={store.deleteDialogOpen} onclose={() => (store.deleteDialogOpen = false)}><div class="modal-head"><div><h2>{tr('Delete combo?')}</h2><p>{tr('Requests routed through {name} will fail until a replacement exists.', { name: store.deleteTarget?.name ?? tr('this combo') })}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.deleteDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={store.confirmDelete} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete combo')}</button></div></dialog>
