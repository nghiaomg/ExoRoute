import { For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { RefreshCw, Search } from 'lucide-solid';
import { buttonClass } from '../../components/ui/button-classes';
import { noteDialogClosed, noteDialogOpened } from '../../lib/ui/dashboard-ui';
import type { Locale } from '../../lib/i18n';
import { formatCount, type Translate } from '../../lib/format';
import { createQuotaStore, type ConnectionState } from './quota.store';
import { createQuotaOverviewStore } from './quota-overview.store';
import QuotaHistoryChart from './QuotaHistoryChart';
import QuotaResetTimeline from './QuotaResetTimeline';
import { upcomingResets } from './quota.history';
import QuotaOverviewPanelSolid from './QuotaOverviewPanel';
import QuotaProviderCardSolid from './QuotaProviderCard';
import QuotaMeterSolid from './QuotaMeter';
import ApiKeyBudgetsPanel from './ApiKeyBudgetsPanel';
import ProviderBudgetForm from './ProviderBudgetForm';
import { createQuotaBudgetsStore } from './quota-budgets.store';
import './quota.css';
import '../../styles/dialog.css';
import { focusElementById } from '../../lib/browser/browser';

export interface DashboardQuotaPageSolidProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
}

const PAGE_HEAD = 'flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-6 gap-y-4';
const PAGE_TITLE = 'text-[26px] font-semibold leading-[1.2] tracking-[-0.02em]';
const LEDE = 'mt-1.5 max-w-[72ch] text-[15px] text-muted';
const ACTIONS = 'flex min-w-0 max-w-full flex-wrap gap-2';
const BANNER = 'flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail';
const BANNER_TEXT = 'min-w-0';
const METRICS = 'grid min-w-0 max-w-full grid-cols-[repeat(auto-fit,minmax(min(160px,100%),1fr))] gap-px overflow-hidden rounded-[10px] border border-rule bg-rule [&>*]:min-w-0';
const METRIC = 'min-w-0 bg-surface px-5 py-[18px]';
const METRIC_LABEL = 'text-body text-muted';
const METRIC_VALUE = 'mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]';
const PANEL = 'grid min-w-0 max-w-full gap-3.5';
const TOOLBAR = 'flex flex-wrap items-end justify-between gap-x-4 gap-y-3';
const TOOLBAR_TITLE = 'm-0 text-[16px] font-semibold';
const TOOLBAR_SUB = 'mt-1 text-[12px] text-muted';
const TOOLBAR_ACTIONS = 'flex max-w-full flex-wrap items-center gap-2';
const SEARCH = 'relative min-w-0 flex-[1_1_220px]';
const SEARCH_ICON = 'pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted';
const INPUT = 'h-[34px] w-full rounded-[8px] border border-rule bg-surface py-0 text-ink outline-0 transition-[border-color] duration-[120ms] ease-[ease] focus:border-ink placeholder:text-ink-3';
const CARD_BASE = 'grid min-w-0 grid-cols-[minmax(0,1fr)] rounded-[var(--radius)] border border-rule bg-surface';
const EMPTY = 'col-span-full grid justify-items-center gap-2 rounded-[var(--radius)] border border-dashed border-rule px-4 py-7 text-center';
const EMPTY_TEXT = 'm-0 text-[12px] text-muted';
const DETAIL_ACCOUNT = 'flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere]';
const DETAIL_BADGE = 'inline-flex items-center gap-[5px] whitespace-nowrap rounded-[999px] border border-rule bg-surface-2 px-2 py-0.5 text-micro leading-[1.55] font-medium text-muted';
const DETAIL_SUMMARY = 'm-0 text-micro text-muted [overflow-wrap:anywhere]';
const FORM_NOTE = 'm-0 text-[12px] leading-[1.5] text-muted';

export default function DashboardQuotaPageSolid(props: DashboardQuotaPageSolidProps) {
  const store = createQuotaStore(() => props.tr, () => props.locale, props.onConnectionChange);
  const overview = createQuotaOverviewStore(() => props.tr);
  const budgets = createQuotaBudgetsStore(() => props.tr);
  const [searchInput, setSearchInput] = createSignal<HTMLInputElement>();
  const [detailDialog, setDetailDialog] = createSignal<HTMLDialogElement>();
  const searching = () => Boolean(store.searchQuery.trim());
  const allExpanded = () => store.visibleViews.filter((view) => view.accounts.length > 1).every((view) => view.expanded);
  const hasExpandable = () => store.visibleViews.some((view) => view.accounts.length > 1);
  const detailTitle = () => props.tr('{name} quota', { name: store.detailView?.provider.name ?? props.tr('Provider') });
  const detailKicker = () => store.detailView?.plan ? props.tr('{plan} plan', { plan: store.detailView.plan }) : '';
  const detailQuotas = () => store.detailAccount ? store.detailAccount.quotas : store.detailView?.quotas ?? [];
  const attention = () => !store.loading && store.attentionAccounts.length > 0;
  const [tab, setTab] = createSignal<'across' | 'by-provider' | 'budgets'>('across');
  const tabClass = (active: boolean) => `h-9 cursor-pointer border-0 border-b-2 bg-transparent px-3 text-body transition-colors ${active ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`;
  const TAB_IDS = ['across', 'by-provider', 'budgets'] as const;
  const tabElementId = (id: (typeof TAB_IDS)[number]) => `quota-tab-${id}`;

  function showTab(id: (typeof TAB_IDS)[number]): void {
    setTab(id);
    if (id === 'budgets' && !budgets.state.loaded) void budgets.load();
  }

  function selectTab(id: (typeof TAB_IDS)[number]): void {
    showTab(id);
    focusElementById(tabElementId(id));
  }

  function handleTabKeys(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = TAB_IDS.length - 1;
    const current = TAB_IDS.indexOf(tab());
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : event.key === 'ArrowRight' ? (current + 1) % TAB_IDS.length
      : (current - 1 + TAB_IDS.length) % TAB_IDS.length;
    selectTab(TAB_IDS[next]);
  }

  async function refreshAll(): Promise<void> {
    await store.refresh();
    await overview.load();
  }

  onMount(() => {
    void overview.load();
    const unmount = store.mount();
    onCleanup(() => {
      unmount();
      store.dispose();
    });
  });

  createEffect(() => {
    const dialog = detailDialog();
    if (!dialog) return;
    if (store.detailOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!store.detailOpen && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  });

  createEffect(() => {
    if (!store.detailOpen) return;
    noteDialogOpened();
    onCleanup(() => noteDialogClosed());
  });

  function clearSearch(): void {
    store.searchQuery = '';
    searchInput()?.focus();
  }

  function requestClose(): void {
    store.detailOpen = false;
  }

  function handleDialogClick(event: MouseEvent): void {
    const dialog = detailDialog();
    if (event.target === dialog) {
      event.stopPropagation();
      requestClose();
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-close-modal]')) {
      event.stopPropagation();
      requestClose();
    }
  }

  return (
    <>
      <div class={PAGE_HEAD}>
        <div>
          <h1 class={PAGE_TITLE}>{props.tr('Quota')}</h1>
          <p class={LEDE}>{props.tr('Monitor provider quota and local usage from one place.')}</p>
        </div>
        <div class={ACTIONS}>
          <button
            class={buttonClass('default')}
            type="button"
            onClick={() => void refreshAll()}
            disabled={store.loading || store.refreshing}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {store.refreshing ? props.tr('Refreshing…') : props.tr('Refresh')}
          </button>
        </div>
      </div>

      <Show when={store.errorMessage}>
        <div class={BANNER} role="alert">
          <div class={BANNER_TEXT}>
            <strong class="font-semibold">{props.tr('Could not load quota')}</strong>
            <p class="opacity-90">{store.errorMessage}</p>
          </div>
          <button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <div class="flex flex-wrap gap-1 border-b border-rule" role="tablist" aria-label={props.tr('Quota views')} onKeyDown={handleTabKeys}>
        <button class={tabClass(tab() === 'across')} type="button" role="tab" id={tabElementId('across')} aria-selected={tab() === 'across'} aria-controls="quota-panel-across" tabIndex={tab() === 'across' ? 0 : -1} onClick={() => setTab('across')}>{props.tr('Across providers')}</button>
        <button class={tabClass(tab() === 'by-provider')} type="button" role="tab" id={tabElementId('by-provider')} aria-selected={tab() === 'by-provider'} aria-controls="quota-panel-by-provider" tabIndex={tab() === 'by-provider' ? 0 : -1} onClick={() => setTab('by-provider')}>{props.tr('By provider')}</button>
        <button class={tabClass(tab() === 'budgets')} type="button" role="tab" id={tabElementId('budgets')} aria-selected={tab() === 'budgets'} aria-controls="quota-panel-budgets" tabIndex={tab() === 'budgets' ? 0 : -1} onClick={() => showTab('budgets')}>{props.tr('Budgets')}</button>
      </div>
      <Show when={tab() === 'across'}>
        <div role="tabpanel" id="quota-panel-across" aria-labelledby={tabElementId('across')}>
          <QuotaOverviewPanelSolid tr={props.tr} locale={props.locale} rows={overview.state.rows} loading={overview.state.loading} errorMessage={overview.state.errorMessage} hasMore={overview.state.nextCursor !== null} onLoadMore={() => void overview.loadMore()} onRetry={() => void overview.load()} />
        </div>
      </Show>
      <Show when={tab() === 'budgets'}>
        <div role="tabpanel" id="quota-panel-budgets" aria-labelledby={tabElementId('budgets')}>
          <ApiKeyBudgetsPanel keys={budgets.state.keys} loading={budgets.state.loading} loaded={budgets.state.loaded} errorMessage={budgets.state.errorMessage} hasMore={budgets.state.nextCursor !== null} saving={budgets.state.saving} tr={props.tr} locale={props.locale} toUsd={budgets.microsToUsd} onSave={(id, value) => void budgets.saveKeyBudget(id, value)} onLoadMore={() => void budgets.load(budgets.state.nextCursor)} onRetry={() => void budgets.load()} />
        </div>
      </Show>
      <Show when={!store.errorMessage && tab() === 'by-provider'}>
        <div role="tabpanel" id="quota-panel-by-provider" aria-labelledby={tabElementId('by-provider')} class="grid min-w-0 gap-6">
        <div class="@container/quota-board grid min-w-0 gap-6" aria-busy={store.loading}>
          <Show when={store.loading}>
            <span class="sr-only" role="status">{props.tr('Loading quota providers…')}</span>
          </Show>
          <dl class={METRICS}>
            <div class={METRIC}>
              <dt class={METRIC_LABEL}>{props.tr('Providers reporting')}</dt>
              <dd class={METRIC_VALUE}>{store.loading ? '—' : `${formatCount(store.reporting.length, props.locale)} / ${formatCount(store.boardViews.length, props.locale)}`}</dd>
            </div>
            <div class={METRIC}>
              <dt class={METRIC_LABEL}>{props.tr('Avg remaining')}</dt>
              <dd class={METRIC_VALUE}>{store.loading || store.avgUtil === null ? '—' : `${100 - store.avgUtil}%`}</dd>
            </div>
            <div class={METRIC}>
              <dt class={METRIC_LABEL}>{props.tr('Needs Attention')}</dt>
              <dd class={`${METRIC_VALUE} ${attention() ? 'text-warn' : ''}`}>{store.loading ? '—' : formatCount(store.attentionAccounts.length, props.locale)}</dd>
            </div>
            <div class={METRIC}>
              <dt class={METRIC_LABEL}>{props.tr('Accounts')}</dt>
              <dd class={METRIC_VALUE}>{store.loading ? '—' : formatCount(store.totalAccounts, props.locale)}</dd>
            </div>
          </dl>

          <QuotaResetTimeline resets={upcomingResets(store.views, Date.now() / 1000)} tr={props.tr} locale={props.locale} />

          <section class={PANEL} aria-labelledby="quota-board-title">
            <div class={TOOLBAR}>
              <div>
                <h2 id="quota-board-title" class={TOOLBAR_TITLE}>{props.tr('Quota by provider')}</h2>
                <p class={TOOLBAR_SUB}>{props.tr('Quota by account and key. Upstream quotas are informational, except for providers a Highest Quota combo routes to.')}</p>
              </div>
              <Show when={!store.loading && store.boardViews.length > 0}>
                <div class={TOOLBAR_ACTIONS}>
                  <label class={SEARCH}>
                    <span class="sr-only">{props.tr('Search accounts or keys')}</span>
                    <Search class={SEARCH_ICON} size={16} aria-hidden="true" />
                    <input
                      ref={setSearchInput}
                      class={`${INPUT} min-w-0 ps-[34px] pe-2.5`}
                      type="search"
                      value={store.searchQuery}
                      onInput={(event) => { store.searchQuery = event.currentTarget.value; }}
                      placeholder={props.tr('Search providers...')}
                    />
                  </label>
                  <Show when={hasExpandable() && !searching()}>
                    <button class={buttonClass()} type="button" onClick={() => store.setAllExpanded(!allExpanded())}>
                      {allExpanded() ? props.tr('Collapse') : props.tr('Expand')}
                    </button>
                  </Show>
                </div>
              </Show>
            </div>

            <div class="quota-grid">
              <Show when={store.loading}>
                <For each={[0, 1, 2, 3]}>{() => (
                  <div class={`${CARD_BASE} quota-skeleton`} aria-hidden="true">
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                )}</For>
              </Show>
              <Show when={!store.loading}>
                <For each={store.visibleViews}>{(view) => (
                  <QuotaProviderCardSolid view={view} store={store} tr={props.tr} locale={props.locale} />
                )}</For>
                <Show when={!store.visibleViews.length}>
                  <div class={EMPTY} role="status">
                    <Show
                      when={searching()}
                      fallback={
                        <>
                          <strong>{store.views.length ? props.tr('No quota data reported yet') : props.tr('No providers configured.')}</strong>
                          <p class={EMPTY_TEXT}>{store.views.length ? props.tr('Quota appears after an upstream reports usage for one of these providers.') : props.tr('Add a provider to start tracking quota.')}</p>
                        </>
                      }
                    >
                      <strong>{props.tr('No matching providers')}</strong>
                      <button class={buttonClass('default', 'sm')} type="button" onClick={clearSearch}>{props.tr('Clear search')}</button>
                    </Show>
                  </div>
                </Show>
              </Show>
            </div>
          </section>
        </div>
        </div>
      </Show>

      <dialog
        ref={setDetailDialog}
        class="modal modal--drawer modal--drawer-overlay"
        aria-labelledby="quota-detail-title"
        onClick={handleDialogClick}
        onCancel={(event) => { event.preventDefault(); requestClose(); }}
        onClose={() => { store.detailOpen = false; }}
      >
        <div class="modal-card drawer-card">
          <div class="modal-heading drawer-header">
            <div>
              <Show when={detailKicker()}>
                <span class="modal-kicker">{detailKicker()}</span>
              </Show>
              <h2 class="modal-title" id="quota-detail-title">{detailTitle()}</h2>
            </div>
            <button class="modal-close" type="button" data-close-modal aria-label={props.tr('Close dialog')}>×</button>
          </div>
          <div class="drawer-body">
            <div class="quota-detail-content grid min-w-0 gap-3.5">
              <Show when={store.detailAccount}>
                {(detailAccount) => (
                  <>
                    <div class={DETAIL_ACCOUNT}>
                      <strong>{detailAccount().account.name || props.tr('key')}</strong>
                      <span class={DETAIL_BADGE}>{store.accountStatusLabel(detailAccount().account.status)}</span>
                    </div>
                    <Show when={store.checkedLabel(detailAccount().account)}>
                      {(label) => <p class={DETAIL_SUMMARY}>{label()}</p>}
                    </Show>
                  </>
                )}
              </Show>
              <For each={detailQuotas()}>{(quota) => <QuotaMeterSolid quota={quota} store={store} tr={props.tr} />}</For>
              <Show when={!detailQuotas().length}>
                <p class={DETAIL_SUMMARY}>
                  {store.detailAccount ? store.accountSummary(store.detailAccount) : props.tr('No quota data reported for this provider.')}
                </p>
              </Show>
              <Show when={store.detailAccount?.account.key_id}>
                <h3 class="field-label m-0">{props.tr('Last 7 days')}</h3>
                <Show when={store.history.length} fallback={<p class={DETAIL_SUMMARY}>{store.historyStatus === 'loading' ? props.tr('Loading…') : store.historyStatus === 'error' ? props.tr('Could not load quota history.') : props.tr('No history yet. Readings are saved every 15 minutes.')}</p>}>
                  <QuotaHistoryChart series={store.history} tr={props.tr} locale={props.locale} />
                </Show>
              </Show>
              <Show when={store.detailAccount?.account.local_meter}>
                {(meter) => (
                  <ProviderBudgetForm
                    meter={meter()}
                    saving={budgets.state.saving}
                    tr={props.tr}
                    locale={props.locale}
                    onSave={(values) => void budgets.saveProviderBudget(store.detailView!.provider.id, store.detailAccount!.account, values)}
                  />
                )}
              </Show>
              <p class={FORM_NOTE}>{props.tr('Quota values are informational unless a Highest Quota combo routes to the provider.')}</p>
            </div>
            <div class="modal-actions">
              <button class={buttonClass()} type="button" onClick={requestClose}>{props.tr('Close')}</button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
