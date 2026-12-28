import { createEffect, createSignal, For, onCleanup, onMount, Show, untrack } from 'solid-js';
import { Copy, Eye, FlaskConical, Pencil, Power, Trash2 } from 'lucide-solid';
import { formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation';
import type { GatewayCombo } from '../../lib/types';
import { currentSearch } from '../../lib/router';
import { createCombosStore, type ConnectionState } from './combos.store';
import ComboChainSolid from './ComboChainSolid';
import ComboEditorDialogSolid from './ComboEditorDialogSolid';
import { ComboDeleteDialogSolid, ComboDetailsDialogSolid, ComboPreviewDialogSolid } from './ComboDialogsSolid';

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
      <article class="grid min-w-0 content-start gap-3 rounded-[10px] border border-[var(--rule)] bg-surface p-3.5 shadow-none transition-[border-color,box-shadow,background-color] duration-200 hover:border-accent/50 hover:bg-surface-hover hover:shadow-[0_0_18px_color-mix(in_srgb,var(--accent)_12%,transparent)]" data-combo-card={combo.id} data-status={enabled() ? 'enabled' : 'disabled'}>
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div class="min-w-0"><h3 class="m-0 text-sm font-semibold"><span class="block truncate font-mono">{combo.name}</span></h3><div class="mt-1 text-[11px] text-muted">{combo.targets.length} {props.tr('targets')}{combo.updated_at ? ` · ${formatDate(combo.updated_at, props.locale)}` : ''}</div></div>
          <div class="flex flex-wrap items-center gap-1.5"><span class="chip chip--accent">{store.strategyLabel(combo.strategy)}</span><span class={`badge ${enabled() ? 'badge--ok' : ''}`}>{props.tr(enabled() ? 'Enabled' : 'Disabled')}</span></div>
        </div>
        <p class="m-0 min-h-[38px] whitespace-pre-wrap [overflow-wrap:anywhere] text-[12.5px] leading-relaxed text-ink-2">{combo.description || props.tr('No description')}</p>
        <ComboChainSolid combo={combo} store={store} tr={props.tr} />
        <div class="flex flex-wrap items-center gap-1.5 border-t border-[var(--rule)] pt-2.5">
          <button class="btn btn--sm btn--icon" type="button" aria-label={props.tr('Details')} title={props.tr('Details')} onClick={() => setDetailId(combo.id)}><Eye size={16} aria-hidden="true" /></button>
          <button class="btn btn--sm btn--icon" type="button" aria-label={props.tr('Edit combo {name}', { name: combo.name })} title={props.tr('Edit combo')} onClick={() => store.openComboDialog(combo)}><Pencil size={16} aria-hidden="true" /></button>
          <button class="btn btn--sm btn--icon" type="button" aria-label={props.tr('Test')} title={props.tr('Test')} onClick={() => setPreview(combo)}><FlaskConical size={16} aria-hidden="true" /></button>
          <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={props.tr(enabled() ? 'Disable' : 'Enable')} title={props.tr(enabled() ? 'Disable' : 'Enable')} disabled={store.togglingIds.includes(combo.id)} onClick={() => void store.toggleCombo(combo)}><Power size={16} aria-hidden="true" /></button>
          <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={props.tr('Duplicate combo {name}', { name: combo.name })} title={props.tr('Duplicate combo')} disabled={store.duplicateBusy} onClick={() => void store.duplicateCombo(combo)}><Copy size={16} aria-hidden="true" /></button>
          <button class="btn btn--sm btn--icon btn--ghost" type="button" aria-label={props.tr('Delete combo')} title={props.tr('Delete combo')} onClick={() => store.openDelete(combo)}><Trash2 size={16} aria-hidden="true" /></button>
        </div>
      </article>
    );
  }

  return (
    <>
      <div class="page-head">
        <div><h1>{props.tr('Combos')}</h1><p class="lede">{props.tr('Route models across providers with fallback chains and strategies.')}</p></div>
        <div class="actions"><button class="btn btn--solid" type="button" aria-label={props.tr('New combo')} onClick={() => store.openComboDialog(null)}>+ {props.tr('New combo')}</button></div>
      </div>

      <Show when={store.errorMessage}>
        <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{props.tr('Could not load combos')}</strong><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>
      </Show>
      <Show when={!store.errorMessage}>
        <dl class="metrics grid-cols-2!" aria-label={props.tr('Combos')}>
          <div class="metric"><dt>{props.tr('Total combos')}</dt><dd>{store.loading ? '—' : formatCount(store.combos.length, props.locale)}</dd><p class="sub">{store.enabledCombos} {props.tr('Enabled')} · {store.combos.length - store.enabledCombos} {props.tr('Disabled')}</p></div>
          <div class="metric"><dt>{props.tr('Enabled')}</dt><dd>{store.loading ? '—' : formatCount(store.enabledCombos, props.locale)}</dd><p class="sub">{props.tr('Ready to route')}</p></div>
        </dl>
        <section class="panel" aria-labelledby="combos-title">
          <div class="sec-head"><div><h2 id="combos-title">{props.tr('Combo list')}</h2><p>{store.loading ? props.tr('Loading') : isFiltered() ? `${store.filteredCombos.length} / ${store.combos.length} ${props.tr('combos')}` : `${store.combos.length} ${props.tr('combos')}`}</p></div></div>
          <div class="mb-3.5 flex flex-wrap gap-2.5">
            <label class="min-w-[220px] flex-[1_1_240px]"><span class="sr-only">{props.tr('Search combos')}</span><input class="input" type="search" aria-label={props.tr('Search combos')} placeholder={props.tr('Search by name, description or model…')} value={store.search} onInput={(event) => { store.search = event.currentTarget.value; }} /></label>
            <label class="min-w-[160px] flex-[0_1_180px]"><span class="sr-only">{props.tr('Strategy')}</span><select class="select" value={store.strategyFilter} aria-label={props.tr('Filter by strategy')} onChange={(event) => { store.strategyFilter = event.currentTarget.value; }}><option value="all">{props.tr('All strategies')}</option><For each={store.strategyItems}>{(strategy) => <option value={strategy.value}>{strategy.label}</option>}</For></select></label>
            <label class="min-w-[150px] flex-[0_1_170px]"><span class="sr-only">{props.tr('Status')}</span><select class="select" value={store.statusFilter} aria-label={props.tr('Filter by status')} onChange={(event) => { store.statusFilter = event.currentTarget.value; }}><option value="all">{props.tr('All statuses')}</option><option value="on">{props.tr('Enabled')}</option><option value="off">{props.tr('Disabled')}</option></select></label>
          </div>
          <div aria-live="polite">
            <Show when={!store.loading && store.filteredCombos.length > 0}>
              <div class="grid [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-4"><For each={store.filteredCombos}>{(combo) => comboCard(combo)}</For></div>
            </Show>
            <Show when={!store.loading && store.filteredCombos.length === 0}>
              <div class="grid justify-items-center gap-2 py-7 text-center" role="status">
                <strong>{props.tr(store.combos.length ? 'No combos match the current filters.' : 'No combos yet')}</strong>
                <p class="m-0 max-w-lg text-xs text-ink-2">{props.tr(store.combos.length ? 'Try a different search, or clear the filter.' : 'Route models across providers with fallback chains and strategies.')}</p>
                <Show when={store.combos.length > 0} fallback={<button class="btn btn--sm btn--solid" type="button" onClick={() => store.openComboDialog(null)}>+ {props.tr('New combo')}</button>}>
                  <button class="btn btn--sm" type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button>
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
