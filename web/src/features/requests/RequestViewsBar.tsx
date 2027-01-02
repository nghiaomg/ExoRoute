import { createSignal, Show } from 'solid-js';
import SelectOptions from '../../components/ui/SelectOptions';
import { buttonClass } from '../../components/ui/button-classes';
import { copyText } from '../../lib/browser/clipboard';
import type { Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import { currentPageUrl } from '../../lib/navigation/router';
import { loadSavedViews, storeSavedViews, viewFromQuery, viewToQuery, withSavedView, type SavedRequestView } from './request.views';
import type { RequestsStore } from './requests.store';

const INPUT = 'h-[34px] min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 text-[12px] text-ink';

export default function RequestViewsBar(props: { store: RequestsStore; tr: Translate }) {
  const [views, setViews] = createSignal<SavedRequestView[]>(loadSavedViews());
  const [name, setName] = createSignal('');
  const [selected, setSelected] = createSignal('');

  function persist(next: SavedRequestView[]): void {
    setViews(next);
    storeSavedViews(next);
  }

  function apply(chosen: string): void {
    setSelected(chosen);
    const saved = views().find((view) => view.name === chosen);
    if (!saved) return;
    const view = viewFromQuery(saved.query);
    if (view) props.store.applyView(view);
    else props.store.clearFilters();
  }

  function save(event: Event): void {
    event.preventDefault();
    const label = name().trim();
    if (!label) return;
    persist(withSavedView(views(), label, viewToQuery(props.store.currentView())));
    setSelected(label);
    setName('');
  }

  function remove(): void {
    persist(views().filter((view) => view.name !== selected()));
    setSelected('');
  }

  async function copyLink(): Promise<void> {
    const query = viewToQuery(props.store.currentView());
    const copied = await copyText(currentPageUrl(query)).catch(() => false);
    showDashboardToast(props.tr(copied ? 'Copied to clipboard' : 'Copy failed'));
  }

  return (
    <div class="request-views mb-3 flex min-w-0 flex-wrap items-center gap-2">
      <label class="flex items-center gap-1.5 text-[12px] text-muted"><span>{props.tr('Min duration (ms)')}</span><input class={`${INPUT} w-24`} type="number" min="0" value={props.store.minDuration()} onChange={(event) => props.store.setMinDuration(event.currentTarget.value)} /></label>
      <label class="flex items-center gap-1.5 text-[12px] text-muted"><span>{props.tr('Min cost (USD)')}</span><input class={`${INPUT} w-24`} type="number" min="0" step="any" value={props.store.minCost()} onChange={(event) => props.store.setMinCost(event.currentTarget.value)} /></label>
      <label class="flex items-center gap-1.5 text-[12px] text-muted"><input type="checkbox" checked={props.store.failoverOnly()} onChange={(event) => props.store.setFailoverOnly(event.currentTarget.checked)} />{props.tr('With failover')}</label>
      <span class="flex-1" />
      <Show when={views().length}>
        <SelectOptions display={{ ariaLabel: props.tr('Saved views') }} value={selected()} items={[{ value: '', label: props.tr('Saved views') }, ...views().map((view) => ({ value: view.name, label: view.name }))]} onValueChange={apply} />
        <Show when={selected()}><button class={buttonClass('ghost', 'sm')} type="button" onClick={remove}>{props.tr('Delete view')}</button></Show>
      </Show>
      <form class="flex items-center gap-1.5" onSubmit={save}>
        <input class={`${INPUT} w-36`} type="text" maxlength="60" aria-label={props.tr('View name')} placeholder={props.tr('View name')} value={name()} onInput={(event) => setName(event.currentTarget.value)} />
        <button class={buttonClass('default', 'sm')} type="submit" disabled={!name().trim()}>{props.tr('Save view')}</button>
      </form>
      <button class={buttonClass('ghost', 'sm')} type="button" onClick={() => void copyLink()}>{props.tr('Copy link')}</button>
    </div>
  );
}
