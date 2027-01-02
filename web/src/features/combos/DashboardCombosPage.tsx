import SelectOptions from '../../components/ui/SelectOptions';
import { createEffect, createSignal, For, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Copy, Eye, FlaskConical, Pencil, Power, Trash2 } from 'lucide-solid';
import { formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation/navigation';
import type { GatewayCombo } from '../../lib/types';
import { currentSearch } from '../../lib/navigation/router';
import { buttonClass } from '../../components/ui/button-classes';
import { createCombosStore, type ConnectionState } from './combos.store';
import ComboChainSolid, { badgeBase, badgeNeutral, badgeOk, chipAccent, chipBase } from './ComboChain';
import ComboEditorDialogSolid from './ComboEditorDialog';
import { ComboDeleteDialogSolid, ComboDetailsDialogSolid, ComboPreviewDialogSolid } from './ComboDialogs';
import { comboInputClass } from './ComboSelect';

export interface DashboardCombosPageSolidProps {
  tr: Translate;
  locale: Locale;
  actionRequest?: { id: number; page: DashboardPage } | null;
  onConnectionChange: (state: ConnectionState) => void;
  onNavigate?: (page: DashboardPage) => void;
}

export default function DashboardCombosPageSolid(props: DashboardCombosPageSolidProps) {
  const store = createCombosStore(() => props.tr, (next) => props.onConnectionChange(next));
  const [detailId, setDetailId] = createSignal<string | null>(null);
  const [preview, setPreview] = createSignal<GatewayCombo | null>(null);
  const detail = () => store.combos.find(({ id }) => id === detailId());
  const isFiltered = () => store.filteredCombos.length !== store.combos.length;

  createEffect(() => {
    if (props.actionRequest) untrack(() => store.openComboDialog(null));
  });
  onMount(() => {
    setDetailId(new URLSearchParams(currentSearch()).get('open'));
    void store.load();
  });
  onCleanup(() => store.dispose());

  function comboCard(combo: GatewayCombo) {
    const enabled = () => combo.enabled !== false;
    return (
      <article class="grid min-w-0 content-start gap-3 rounded-[10px] border border-rule bg-surface p-3.5 shadow-none transition-[border-color,box-shadow,background-color] duration-200 hover:border-accent/50 hover:shadow-[0_0_18px_color-mix(in_srgb,var(--accent)_12%,transparent)]" data-combo-card={combo.id} data-status={enabled() ? 'enabled' : 'disabled'}>
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div class="min-w-0"><h3 class="m-0 text-sm font-semibold"><span class="block truncate font-mono">{combo.name}</span></h3><div class="mt-1 text-micro text-muted">{combo.targets.length} {props.tr('targets')}{combo.updated_at ? ` · ${formatDate(combo.updated_at, props.locale)}` : ''}</div></div>
          <div class="flex flex-wrap items-center gap-1.5"><span class={`${chipBase} ${chipAccent}`}>{store.strategyLabel(combo.strategy)}</span><span class={`${badgeBase} ${enabled() ? badgeOk : badgeNeutral}`}>{props.tr(enabled() ? 'Enabled' : 'Disabled')}</span></div>
        </div>
        <p class="m-0 min-h-9.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-[12.5px] leading-relaxed text-muted">{combo.description || props.tr('No description')}</p>
        <ComboChainSolid combo={combo} store={store} tr={props.tr} />
        <div class="flex flex-wrap items-center gap-1.5 border-t border-rule pt-2.5">
          <button class={buttonClass('default', 'icon')} type="button" aria-label={props.tr('Details')} title={props.tr('Details')} onClick={() => setDetailId(combo.id)}><Eye size={16} aria-hidden="true" /></button>
          <button class={buttonClass('default', 'icon')} type="button" aria-label={props.tr('Edit combo {name}', { name: combo.name })} title={props.tr('Edit combo')} onClick={() => store.openComboDialog(combo)}><Pencil size={16} aria-hidden="true" /></button>
          <button class={buttonClass('default', 'icon')} type="button" aria-label={props.tr('Test')} title={props.tr('Test')} onClick={() => setPreview(combo)}><FlaskConical size={16} aria-hidden="true" /></button>
          <button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr(enabled() ? 'Disable' : 'Enable')} title={props.tr(enabled() ? 'Disable' : 'Enable')} disabled={store.togglingIds.includes(combo.id)} onClick={() => void store.toggleCombo(combo)}><Power size={16} aria-hidden="true" /></button>
          <button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr('Duplicate combo {name}', { name: combo.name })} title={props.tr('Duplicate combo')} disabled={store.duplicateBusy} onClick={() => void store.duplicateCombo(combo)}><Copy size={16} aria-hidden="true" /></button>
          <button class={buttonClass('ghost', 'icon')} type="button" aria-label={props.tr('Delete combo')} title={props.tr('Delete combo')} onClick={() => store.openDelete(combo)}><Trash2 size={16} aria-hidden="true" /></button>
        </div>
      </article>
    );
  }

  return (
    <>
      <div class="flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div><h1 class="text-[26px] font-semibold tracking-[-0.02em] leading-[1.2]">{props.tr('Combos')}</h1><p class="mt-1.5 max-w-[72ch] text-[15px] text-muted">{props.tr('Route models across providers with fallback chains and strategies.')}</p></div>
        <Show when={store.loading || store.combos.length > 0}><div class="flex min-w-0 max-w-full flex-wrap gap-2"><button class={buttonClass('solid')} type="button" aria-label={props.tr('New combo')} onClick={() => store.openComboDialog(null)}>+ {props.tr('New combo')}</button></div></Show>
      </div>

      <Show when={store.errorMessage}>
        <div class="flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail" role="alert"><div class="min-w-0"><strong class="font-semibold">{props.tr('Could not load combos')}</strong><p class="[color:inherit] opacity-90">{store.errorMessage}</p></div><button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>
      </Show>
      <Show when={!store.errorMessage}>
        <Show when={store.loading || store.combos.length > 0}><dl class="metrics grid-cols-2!" aria-label={props.tr('Combos')}>
          <div class="metric"><dt>{props.tr('Total combos')}</dt><dd>{store.loading ? '—' : formatCount(store.combos.length, props.locale)}</dd><p class="mt-1.5 text-[13px] text-muted [overflow-wrap:anywhere]">{store.enabledCombos} {props.tr('Enabled')} · {store.combos.length - store.enabledCombos} {props.tr('Disabled')}</p></div>
          <div class="metric"><dt>{props.tr('Enabled')}</dt><dd>{store.loading ? '—' : formatCount(store.enabledCombos, props.locale)}</dd><p class="mt-1.5 text-[13px] text-muted [overflow-wrap:anywhere]">{props.tr('Ready to route')}</p></div>
        </dl></Show>
        <section class="min-w-0 max-w-full" aria-labelledby="combos-title">
          <div class="mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2"><div><h2 class="text-[16px] font-semibold" id="combos-title">{props.tr('Combo list')}</h2><p class="mt-0.5 text-[13px] text-muted">{store.loading ? props.tr('Loading') : isFiltered() ? `${store.filteredCombos.length} / ${store.combos.length} ${props.tr('combos')}` : `${store.combos.length} ${props.tr('combos')}`}</p></div></div>
          <div class="mb-3.5 flex flex-wrap gap-2.5">
            <label class="min-w-55 flex-1 basis-60"><span class="sr-only">{props.tr('Search combos')}</span><input class={comboInputClass} type="search" aria-label={props.tr('Search combos')} placeholder={props.tr('Search by name, description or model…')} value={store.search} onInput={(event) => { store.search = event.currentTarget.value; }} /></label>
            <label class="min-w-40 grow-0 basis-45"><span class="sr-only">{props.tr('Strategy')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by strategy') }} value={store.strategyFilter} items={[{ value: 'all', label: props.tr('All strategies') }, ...store.strategyItems]} onValueChange={(next) => { store.strategyFilter = next; }} /></label>
            <label class="min-w-37.5 grow-0 basis-42.5"><span class="sr-only">{props.tr('Status')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by status') }} value={store.statusFilter} items={[{ value: 'all', label: props.tr('All statuses') }, { value: 'on', label: props.tr('Enabled') }, { value: 'off', label: props.tr('Disabled') }]} onValueChange={(next) => { store.statusFilter = next; }} /></label>
          </div>
          <div aria-live="polite">
            <Show when={!store.loading && store.filteredCombos.length > 0}>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-4"><For each={store.filteredCombos}>{(combo) => comboCard(combo)}</For></div>
            </Show>
            <Show when={!store.loading && store.filteredCombos.length === 0}>
              <div class="grid justify-items-center gap-2 py-7 text-center" role="status">
                <strong>{props.tr(store.combos.length ? 'No combos match the current filters.' : 'No combos yet')}</strong>
                <p class="m-0 max-w-lg text-xs text-muted">{props.tr(store.combos.length ? 'Try a different search, or clear the filter.' : 'Route models across providers with fallback chains and strategies.')}</p>
                <Show when={store.combos.length > 0} fallback={<button class={buttonClass('solid', 'sm')} type="button" onClick={() => store.openComboDialog(null)}>+ {props.tr('New combo')}</button>}>
                  <button class={buttonClass('default', 'sm')} type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button>
                </Show>
              </div>
            </Show>
          </div>
        </section>
      </Show>

      <ComboEditorDialogSolid store={store} tr={props.tr} />
      <Show when={detail()}>{(combo) => <ComboDetailsDialogSolid combo={combo()} store={store} tr={props.tr} locale={props.locale} onClose={() => setDetailId(null)} onEdit={() => { store.openComboDialog(detail() ?? null); setDetailId(null); }} onTest={() => { setPreview(detail() ?? null); setDetailId(null); }} />}</Show>
      <Show when={preview()}>{(combo) => <ComboPreviewDialogSolid combo={combo()} store={store} tr={props.tr} onClose={() => setPreview(null)} />}</Show>
      <ComboDeleteDialogSolid store={store} tr={props.tr} />
    </>
  );
}
