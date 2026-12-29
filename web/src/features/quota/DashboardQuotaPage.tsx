import { For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { RefreshCw, Search } from 'lucide-solid';
import { noteDialogClosed, noteDialogOpened } from '../../lib/dashboard-ui';
import type { Locale } from '../../lib/i18n';
import { formatCount, type Translate } from '../../lib/format';
import { createQuotaStore, type ConnectionState } from './quota.store';
import QuotaProviderCardSolid from './QuotaProviderCard';
import QuotaMeterSolid from './QuotaMeter';
import './quota-v2.css';
import '../../styles/dialog.css';

export interface DashboardQuotaPageSolidProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
}

export default function DashboardQuotaPageSolid(props: DashboardQuotaPageSolidProps) {
  const store = createQuotaStore(() => props.tr, () => props.locale, props.onConnectionChange);
  const [searchInput, setSearchInput] = createSignal<HTMLInputElement>();
  const [detailDialog, setDetailDialog] = createSignal<HTMLDialogElement>();
  const searching = () => Boolean(store.searchQuery.trim());
  const allExpanded = () => store.visibleViews.filter((view) => view.accounts.length > 1).every((view) => view.expanded);
  const hasExpandable = () => store.visibleViews.some((view) => view.accounts.length > 1);
  const detailTitle = () => props.tr('{name} quota', { name: store.detailView?.provider.name ?? props.tr('Provider') });
  const detailKicker = () => store.detailView?.plan ? props.tr('{plan} plan', { plan: store.detailView.plan }) : '';
  const detailQuotas = () => store.detailAccount ? store.detailAccount.quotas : store.detailView?.quotas ?? [];

  onMount(() => {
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
      <div class="page-head">
        <div>
          <h1>{props.tr('Quota')}</h1>
          <p class="lede">{props.tr('Monitor provider quota and local usage from one place.')}</p>
        </div>
        <div class="actions">
          <button
            class="btn btn--solid"
            type="button"
            onClick={() => void store.refresh()}
            disabled={store.loading || store.refreshing}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {store.refreshing ? props.tr('Refreshing…') : props.tr('Refresh')}
          </button>
        </div>
      </div>

      <Show when={store.errorMessage}>
        <div class="banner banner--fail" role="alert">
          <div class="banner-body">
            <strong>{props.tr('Could not load quota')}</strong>
            <p>{store.errorMessage}</p>
          </div>
          <button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <Show when={!store.errorMessage}>
        <div class="quota-board" aria-busy={store.loading}>
          <Show when={store.loading}>
            <span class="sr-only" role="status">{props.tr('Loading quota providers…')}</span>
          </Show>
          <dl class="metrics">
            <div class="metric">
              <dt>{props.tr('Providers Monitored')}</dt>
              <dd>{store.loading ? '—' : formatCount(store.views.length, props.locale)}</dd>
            </div>
            <div class="metric">
              <dt>{props.tr('Avg Utilization')}</dt>
              <dd>{store.loading || store.avgUtil === null ? '—' : `${store.avgUtil}%`}</dd>
            </div>
            <div class={`metric ${!store.loading && store.attentionAccounts.length > 0 ? 'quota-metric-alert' : ''}`}>
              <dt>{props.tr('Needs Attention')}</dt>
              <dd>{store.loading ? '—' : formatCount(store.attentionAccounts.length, props.locale)}</dd>
            </div>
            <div class="metric">
              <dt>{props.tr('Accounts')}</dt>
              <dd>{store.loading ? '—' : formatCount(store.totalAccounts, props.locale)}</dd>
            </div>
          </dl>

          <section class="panel quota-section" aria-labelledby="quota-board-title">
            <div class="quota-toolbar">
              <div>
                <h2 id="quota-board-title">{props.tr('Quota by provider')}</h2>
                <p>{props.tr('Quota by account and key. Upstream quotas are informational — they never change provider routing.')}</p>
              </div>
              <Show when={!store.loading && store.boardViews.length > 0}>
                <div class="quota-toolbar-actions">
                  <label class="quota-search">
                    <span class="sr-only">{props.tr('Search accounts or keys')}</span>
                    <Search size={16} aria-hidden="true" />
                    <input
                      ref={setSearchInput}
                      class="input"
                      type="search"
                      value={store.searchQuery}
                      onInput={(event) => { store.searchQuery = event.currentTarget.value; }}
                      placeholder={props.tr('Search providers...')}
                    />
                  </label>
                  <Show when={hasExpandable() && !searching()}>
                    <button class="btn" type="button" onClick={() => store.setAllExpanded(!allExpanded())}>
                      {allExpanded() ? props.tr('Collapse') : props.tr('Expand')}
                    </button>
                  </Show>
                </div>
              </Show>
            </div>

            <div class="quota-grid">
              <Show when={store.loading}>
                <For each={[0, 1, 2, 3]}>{() => (
                  <div class="card quota-card quota-skeleton" aria-hidden="true">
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
                  <div class="quota-empty" role="status">
                    <Show
                      when={searching()}
                      fallback={
                        <>
                          <strong>{store.views.length ? props.tr('No quota data reported') : props.tr('No providers configured.')}</strong>
                          <p>{props.tr('No configured provider reports usage data.')}</p>
                        </>
                      }
                    >
                      <strong>{props.tr('No matching providers')}</strong>
                      <button class="btn btn--sm" type="button" onClick={clearSearch}>{props.tr('Clear search')}</button>
                    </Show>
                  </div>
                </Show>
              </Show>
            </div>
          </section>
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
            <div class="quota-detail-content">
              <Show when={store.detailAccount}>
                {(detailAccount) => (
                  <>
                    <div class="quota-detail-account">
                      <strong>{detailAccount().account.name || props.tr('key')}</strong>
                      <span class="badge">{store.accountStatusLabel(detailAccount().account.status)}</span>
                    </div>
                    <Show when={store.checkedLabel(detailAccount().account)}>
                      {(label) => <p class="quota-account-summary">{label()}</p>}
                    </Show>
                  </>
                )}
              </Show>
              <For each={detailQuotas()}>{(quota) => <QuotaMeterSolid quota={quota} store={store} tr={props.tr} />}</For>
              <Show when={!detailQuotas().length}>
                <p class="quota-account-summary">
                  {store.detailAccount ? store.accountSummary(store.detailAccount) : props.tr('No quota data reported for this provider.')}
                </p>
              </Show>
              <p class="form-note">{props.tr('Quota values are informational and never change provider routing.')}</p>
            </div>
            <div class="modal-actions">
              <button class="btn" type="button" onClick={requestClose}>{props.tr('Close')}</button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
