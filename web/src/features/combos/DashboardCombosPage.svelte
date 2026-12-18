<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import StatsCard from "../../components/ui/StatsCard.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { GripVertical, LoaderCircle, Zap } from '@lucide/svelte';
  import { COMBO_STRATEGIES, WEIGHT_MAX, WEIGHT_MIN, normalizeWeight } from '../../lib/api';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import Input from '../../components/ui/Input.svelte';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCount } from '../../lib/format';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import ComboTargetModelSelect from './ComboTargetModelSelect.svelte';
  import ComboEditorDialog from './ComboEditorDialog.svelte';
  import ComboTargetSelect from './ComboTargetSelect.svelte';
  import { createCombosStore, type ConnectionState } from './combos.store.svelte';
  import { flattenedTargetCount } from './references';

  interface Props {
    tr: Translate;
    locale: Locale;
    actionRequest?: { id: number; page: DashboardPage } | null;
    onNavigate: (page: DashboardPage) => void;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, locale, actionRequest, onNavigate, onConnectionChange }: Props = $props();

  const store = createCombosStore(() => tr, (next) => onConnectionChange(next));
  $effect(() => { if (actionRequest) void store.openComboDialog(null); });
  onMount(() => { void store.load(); });
  onDestroy(() => store.dispose());
</script>

<!-- A plain click on the handle disarms the row-drag gate. -->
<svelte:window onmouseup={() => (store.dragArmedKey = null)} />

<div class="page-heading">
  <div class="heading-copy">
    <h1>{tr('Combos')}</h1>
    <p>{tr('Route models across providers with fallback chains and strategies.')}</p>
  </div>
  <div class="heading-actions">
    <Button class="action-button" type="button" onclick={() => showDashboardToast(tr('Import is available in the legacy combo editor'))}>
      <span class="button-icon"><svg class="icon"><use href="#i-import" /></svg></span>
      <span class="button-label">{tr('Import')}</span>
    </Button>
    <Button class="action-button primary" type="button" onclick={() => store.openComboDialog(null)}>
      <span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span>
      <span class="button-label">{tr('New combo')}</span>
    </Button>
  </div>
</div>

{#if store.errorMessage}
  <section class="course-card surface" aria-label={tr('Load error')}>
    <div class="card-title-row"><h2>{tr('Could not load combos')}</h2></div>
    <p class="card-subtitle">{store.errorMessage}</p>
    <div class="modal-actions">
      <Button class="page-action primary" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  </section>
{:else if store.loading}
  <section class="stats-grid" aria-label={tr('Loading')}>
    {#each [0, 1, 2, 3] as i (i)}<StatsCard skeleton />{/each}
  </section>
{:else}
  <div class="page-surface">
    <section class="stats-grid" aria-label={tr('Combo overview')}>
      <StatsCard eyebrow={tr('Routing')} badge={{ tone: 'chip', text: String(store.enabledCombos) }} value={store.combos.length} title={tr('Combos')} trend={`${store.enabledCombos} ${tr('enabled')}, ${store.combos.length - store.enabledCombos} ${tr('disabled')}`} />
      <StatsCard eyebrow={tr('Routing')} value={store.totalTargets} title={tr('Targets')} trend={tr('Across {count} providers', { count: store.providerOptions.length })} />
      <StatsCard eyebrow={tr('Traffic')} value={store.routeBreakdownAvailable ? formatCount([...store.routeStats.values()].reduce((n, row) => n + row.requests, 0), locale) : '—'} title={tr('Attempts routed')} trend={store.routeWindowTrend} />
      <StatsCard eyebrow={tr('Reliability')} value={store.routeBreakdownAvailable ? formatCount([...store.routeStats.values()].reduce((n, row) => n + row.failures, 0), locale) : '—'} title={tr('Failures')} trend={store.routeWindowTrend} />
    </section>

    <section class="course-card surface flex flex-col" aria-labelledby="combos-heading">
      <div class="card-title-row">
        <h2 id="combos-heading">{tr('Combos')}</h2>
      </div>
      <p class="card-subtitle">{store.combos.length} {tr('combos')} · totalTargets={store.totalTargets} {tr('targets')} · strategies={store.strategies} {tr('strategies')}</p>
      <div class="page-toolbar mt-3 items-center">
        <Input class="w-[min(280px,100%)] flex-[1_1_200px]" type="search" placeholder={tr('Search combos...')} aria-label={tr('Search combos')} bind:value={store.search} />
        <SelectOptions
          class="combo-select"
         
          bind:value={store.strategyFilter}
          items={[{ label: tr('All strategies'), value: 'all' }, ...COMBO_STRATEGIES.map((strategy) => ({ label: tr(strategy.label), value: strategy.value as string })), { label: tr('Round robin'), value: 'round_robin' }]}
        display={{ ariaLabel: tr('Filter by strategy') }} />
      </div>
      <div class="mt-3.5 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2.5 max-[1100px]:grid-cols-2 max-nav:grid-cols-1 [&>.empty-state]:col-span-full [&>.empty-state]:w-full" aria-live="polite">
        {#each store.filteredCombos as combo (combo.id)}
          {@const usage = store.comboUsage(combo)}
          {@const pct = store.successPct(combo)}
          {@const flatCount = flattenedTargetCount(combo, store.combos)}
          <article class="flex min-w-0 flex-col rounded-[14px] border border-line bg-surface p-4 transition-colors duration-200 hover:border-text-dim/50 data-[status=disabled]:opacity-62" data-status={combo.enabled !== false ? 'enabled' : 'disabled'} data-strategy={combo.strategy}>
            <div class="flex min-w-0 items-center gap-[11px]">
              <span class="course-icon shrink-0"><svg class="icon"><use href={combo.strategy === 'round_robin' ? '#i-layers' : '#i-code'} /></svg></span>
              <div class="min-w-0 flex-1">
                <div class="flex min-w-0 items-center gap-2">
                  <strong class="truncate text-sm font-semibold text-ink">{combo.name}</strong>
                  <span class="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-medium leading-none text-muted">{store.strategyLabel(combo.strategy)}</span>
                </div>
                <span class="mt-0.5 block truncate text-xs text-muted tabular-nums">
                  {#if usage}
                    {formatCount(usage.requests, locale)} {tr('requests')}{pct !== null ? ` · ${tr('{count}% success', { count: pct })}` : ''}
                  {:else}
                    {store.routeBreakdownAvailable && !store.routeBreakdownTruncated && !store.routeStatisticsUnavailable ? `${tr('no traffic yet')} · ${flatCount} ${tr('targets')}` : `${flatCount} ${tr('targets')}`}
                  {/if}
                </span>
              </div>
              <label class="switch shrink-0" title={tr('Enable combo')}>
                <Input type="checkbox" class="combo-toggle" ariaLabel={tr('Enable combo')} checked={combo.enabled !== false} onchange={() => store.toggleCombo(combo)} />
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
            </div>
            <ul class="mt-3 flex flex-col gap-1" aria-label={tr('Targets')}>
              {#each combo.targets.slice(0, 4) as target, i (i)}
                <li class="flex min-w-0 items-center gap-1.5 text-xs">
                  {#if target.combo_id}
                    <span class="shrink-0 rounded-[5px] bg-db-accent-tint px-1.5 py-px text-[10px] font-medium leading-[1.4] text-accent-strong">{tr('combo')}</span>
                    <span class="truncate font-medium text-ink">{target.combo_id}</span>
                  {:else}
                    <span class="truncate text-muted">{store.targetLabel(target)}</span>
                  {/if}
                </li>
              {/each}
              {#if combo.targets.length > 4}
                <li>
                  <span
                    class="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[11px] font-medium leading-none text-muted"
                    title={combo.targets.slice(4).map((target) => store.targetLabel(target)).join(' · ')}
                  >{tr('+{count} more', { count: combo.targets.length - 4 })}</span>
                </li>
              {/if}
            </ul>
            <div class="mt-auto flex items-center justify-between gap-2.5 border-t border-line pt-[11px]">
              <div class="course-actions">
                <Button class="icon-action" type="button" title={tr('Edit combo')} aria-label={tr('Edit combo {name}', { name: combo.name })} onclick={() => store.openComboDialog(combo)}><svg class="icon"><use href="#i-edit" /></svg></Button>
                <Button class="icon-action" type="button" title={tr('Copy combo ID')} aria-label={tr('Copy combo ID {name}', { name: combo.name })} onclick={() => store.copyComboId(combo)}><svg class="icon"><use href="#i-copy" /></svg></Button>
                <Button class="icon-action" type="button" title={tr('Duplicate combo')} aria-label={tr('Duplicate combo {name}', { name: combo.name })} onclick={() => store.duplicateCombo(combo)}><svg class="icon combo-duplicate-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h9a2 2 0 0 1 2 2v9" /><rect x="3" y="7" width="12" height="14" rx="2" /><path d="M18 13v6M15 16h6" /></svg></Button>
                <Button class="icon-action danger" type="button" title={tr('Delete combo')} aria-label={tr('Delete combo')} onclick={() => store.openDelete(combo)}><svg class="icon"><use href="#i-trash" /></svg></Button>
              </div>
            </div>
          </article>
        {:else}
          <div class="empty-state">{tr('No combos match the current filters.')}</div>
        {/each}
      </div>
    </section>
  </div>
{/if}

<ComboEditorDialog {store} {tr} />

<!-- Delete confirm -->
<Dialog copy={{ title: tr('Delete combo?'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.deleteDialogOpen}>
  <p class="modal-description">{tr('Requests routed through {name} will fail until a replacement exists.', { name: store.deleteTarget?.name ?? tr('this combo') })}</p>
  <div class="modal-actions">
    <Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button>
    <Button class="page-action danger border-db-accent-line! text-db-danger! hover:bg-db-accent-tint!" type="button" onclick={store.confirmDelete} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete combo')}</Button>
  </div>
</Dialog>

<style>
  /* Stacked-sheet clone glyph with a `+` badge so it never reads as "copy". */
  .combo-duplicate-icon path,
  .combo-duplicate-icon rect {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
