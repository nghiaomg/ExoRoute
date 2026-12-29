import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { copyText } from '../../lib/clipboard';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation';
import { modalLayer } from '../../lib/modal-layer';
import { statusGroups, topModelRows } from './overview.data';
import { createOverviewStore } from './overview.store';
import OverviewNoticeSolid from './OverviewNotice';
import OverviewTrafficChartSolid from './OverviewTrafficChart';
import OverviewRequestsSolid from './OverviewRequests';
import '../../styles/dialog.css';

export interface DashboardOverviewPageSolidProps {
  tr: Translate;
  locale: Locale;
  onNavigate: (page: DashboardPage) => void;
  onConnectionChange: (state: 'idle' | 'loading' | 'loaded' | 'error') => void;
  onProviderCountChange: (count: number) => void;
  onGatewayAddressChange: (host: unknown, port: unknown) => void;
}

export default function DashboardOverviewPageSolid(props: DashboardOverviewPageSolidProps) {
  const store = createOverviewStore(
    () => props.tr,
    () => props.locale,
    props.onConnectionChange,
    props.onProviderCountChange,
    props.onGatewayAddressChange,
  );
  const [from, setFrom] = createSignal('');
  const [to, setTo] = createSignal('');
  const [invalidRange, setInvalidRange] = createSignal(false);
  const [keyDialog, setKeyDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  const trafficRange = createMemo(() => store.range === 'CUSTOM' ? store.custom : { range: store.range });
  const statuses = createMemo(() => statusGroups(store.stats));
  const health = createMemo(() => store.health ?? { total: 0, active: 0, degraded: 0, disabled: 0, invalidKeys: 0 });
  const healthRows = () => [
    { key: 'active', dot: 'bg-ok', label: props.tr('Active'), value: health().active },
    { key: 'degraded', dot: 'bg-warn', label: props.tr('Degraded'), value: health().degraded },
    { key: 'disabled', dot: 'bg-muted', label: props.tr('Disabled'), value: health().disabled },
    { key: 'invalid', dot: 'bg-fail', label: props.tr('Invalid keys'), value: health().invalidKeys },
  ];
  const models = createMemo(() => store.stats ? topModelRows(store.stats, store.recent) : []);
  const modelTotals = createMemo(() => models().reduce(
    (sum, row) => ({ requests: sum.requests + row.requests, tokens: sum.tokens + row.tokens }),
    { requests: 0, tokens: 0 },
  ));

  onMount(() => {
    const unmount = store.mount();
    onCleanup(() => { unmount(); store.dispose(); });
  });
  createEffect(() => {
    const element = keyDialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: store.keyOpen, handleDismiss: false });
    else layer.update({ open: store.keyOpen, handleDismiss: false });
  });
  createEffect(() => {
    if (!store.keyOpen) return;
    noteDialogOpened();
    onCleanup(noteDialogClosed);
  });
  onCleanup(() => layer?.destroy());

  function applyCustom(event: SubmitEvent): void {
    event.preventDefault();
    const start = Date.parse(from()) / 1000;
    const end = Date.parse(to()) / 1000;
    const invalid = !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > Date.now() / 1000 || end - start < 60 || end - start > 7_776_000;
    setInvalidRange(invalid);
    if (!invalid) store.applyCustom(start, end);
  }

  async function copyEndpoint(): Promise<void> {
    try {
      if (!(await copyText(store.endpoint))) throw new Error('clipboard unavailable');
      showDashboardToast(props.tr('Endpoint copied'));
    } catch {
      showDashboardToast(props.tr('Clipboard unavailable'));
    }
  }

  return (
    <>
      <div class="page-head">
        <div>
          <h1>{props.tr('Overview')}</h1>
          <p class="lede">{props.tr('A clear view of your gateway, at a glance.')}</p>
        </div>
        <div class="actions">
          <button class="btn" type="button" onClick={() => props.onNavigate('requests')}>{props.tr('View requests')}</button>
          <button
            class="btn btn--solid"
            type="button"
            onClick={() => { store.keySecret = ''; store.keyName = ''; store.keyOpen = true; }}
          >
            {props.tr('New API key')}
          </button>
        </div>
      </div>

      <Show when={store.overview}>
        <div class="grid gap-3 lg:flex lg:items-center lg:justify-between lg:gap-5">
          <div class="flex min-w-0 flex-wrap items-center gap-2.5">
            <span class="text-body text-muted">{props.tr('Endpoint')}</span>
            <code class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md border border-rule bg-surface px-2.5 py-1.5 font-mono text-body">
              {store.endpoint}
            </code>
            <button class="btn btn--sm" type="button" onClick={() => void copyEndpoint()}>{props.tr('Copy')}</button>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="stamp">{props.tr('Updated at')} {store.updatedAt?.toLocaleTimeString(props.locale) ?? '—'}</span>
            <div class="seg" role="group" aria-label={props.tr('Time range')}>
              <For each={store.RANGES}>{({ key }) => (
                <button
                  type="button"
                  aria-pressed={store.range === key}
                  onClick={() => { setInvalidRange(false); store.changeRange(key); }}
                >
                  {key === 'CUSTOM' ? props.tr('Custom') : key}
                </button>
              )}</For>
            </div>
          </div>
        </div>
        <Show when={store.range === 'CUSTOM'}>
          <form class="flex flex-wrap items-end gap-2" onSubmit={applyCustom}>
            <label class="field">
              <span>{props.tr('Start date')}</span>
              <input class="input" type="datetime-local" value={from()} required onInput={(event) => setFrom(event.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{props.tr('End date')}</span>
              <input class="input" type="datetime-local" value={to()} required onInput={(event) => setTo(event.currentTarget.value)} />
            </label>
            <button class="btn btn--sm" type="submit">{props.tr('Apply')}</button>
          </form>
          <Show when={invalidRange()}>
            <p class="form-error" role="alert">{props.tr('Select a past range between one minute and 90 days.')}</p>
          </Show>
        </Show>
      </Show>

      <Show when={store.errorMessage}>
        <div class="banner banner--fail" role="alert">
          <div class="banner-body">
            <strong>{props.tr('Could not load overview')}</strong>
            <p>{store.errorMessage}</p>
          </div>
          <button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <Show when={!store.errorMessage}>
        <Show
          when={!store.loading && store.overview}
          fallback={
            <dl class="metrics" aria-label={props.tr('Loading')}>
              <For each={[0, 1, 2, 3]}>{() => (
                <div class="metric">
                  <dt>{props.tr('Loading')}</dt>
                  <dd>—</dd>
                </div>
              )}</For>
            </dl>
          }
        >
          <Show when={store.partial && !store.noticeDismissed}>
            <OverviewNoticeSolid
              tr={props.tr}
              message={store.noticeMessage}
              busy={store.refreshing}
              onRefresh={() => void store.load(true)}
              onDismiss={() => { store.noticeDismissed = true; }}
            />
          </Show>
          <Show when={store.stats}>
            {(stats) => (
              <dl class="metrics">
                <div class="metric">
                  <dt>{props.tr('Requests')}</dt>
                  <dd>{formatCount(stats().total_requests, props.locale)}</dd>
                  <p class="sub">{store.rangeSubtitle}</p>
                </div>
                <div class="metric">
                  <dt>{props.tr('Success Rate')}</dt>
                  <dd>{store.successRate === null ? '—' : `${store.successRate}%`}</dd>
                  <p class="sub">
                    {formatCount(stats().failures, props.locale)} {props.tr('Failed requests')} · {formatCount(statuses().client, props.locale)} 4xx · {formatCount(statuses().server, props.locale)} 5xx
                  </p>
                </div>
                <div class="metric">
                  <dt>{props.tr('Gateway latency')}</dt>
                  <dd>{formatCount(Math.round(stats().average_latency_ms), props.locale)}<small>ms</small></dd>
                  <p class="sub">{props.tr('{count} active providers', { count: store.overview?.provider_count ?? 0 })}</p>
                </div>
                <div class="metric">
                  <dt>{props.tr('Tokens')}</dt>
                  <dd>{formatCompactTokenTotal(stats().input_tokens + stats().output_tokens + stats().cached_tokens, props.locale)}</dd>
                  <p class="sub">
                    {props.tr('Input tokens')} {formatCompactTokenTotal(stats().input_tokens, props.locale)} · {props.tr('Output tokens')} {formatCompactTokenTotal(stats().output_tokens, props.locale)} · {props.tr('Cache')} {formatCompactTokenTotal(stats().cached_tokens, props.locale)}
                  </p>
                </div>
              </dl>
            )}
          </Show>
          <Show when={!store.stats}>
            <p class="small muted">{store.rangeSubtitle} · {props.tr('Unavailable')}</p>
          </Show>

          <div class="split">
            <OverviewTrafficChartSolid
              tr={props.tr}
              locale={props.locale}
              providers={store.providers}
              revision={store.updatedAt}
              selection={trafficRange()}
            />
            <div class="stack">
              <section class="panel">
                <div class="sec-head">
                  <div>
                    <h2>{props.tr('Providers')}</h2>
                    <p>{props.tr('{count} active providers', { count: store.overview?.provider_count ?? 0 })}</p>
                  </div>
                  <button class="text-link" type="button" onClick={() => props.onNavigate('providers')}>{props.tr('View all')}</button>
                </div>
                <div
                  class="flex h-2 overflow-hidden rounded-full bg-rule"
                  role="img"
                  aria-label={`${health().active} ${props.tr('Active')} · ${health().degraded} ${props.tr('Degraded')} · ${health().disabled} ${props.tr('Disabled')} · ${health().invalidKeys} ${props.tr('Invalid keys')}`}
                >
                  <span class="bg-ok" style={{ flex: `${health().active} 1 0%` }} />
                  <span class="bg-warn" style={{ flex: `${health().degraded} 1 0%` }} />
                  <span class="bg-muted" style={{ flex: `${health().disabled} 1 0%` }} />
                  <span class="bg-fail" style={{ flex: `${health().invalidKeys} 1 0%` }} />
                </div>
                <ul class="m-0 list-none p-0 text-body">
                  <For each={healthRows()}>{(row) => (
                    <li class="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-rule py-2 last:border-b-0">
                      <i class={`size-2.5 rounded-full ${row.dot}`} />
                      <span>{row.label}</span>
                      <strong class="font-semibold tabular-nums">{row.value}</strong>
                    </li>
                  )}</For>
                </ul>
              </section>
              <Show when={store.stats}>
                <section class="panel">
                  <div class="sec-head">
                    <div>
                      <h2>{props.tr('Combos')}</h2>
                      <p>{store.overview?.combo_count ?? 0} {props.tr('Combos')}</p>
                    </div>
                    <button class="text-link" type="button" onClick={() => props.onNavigate('combos')}>{props.tr('View all')}</button>
                  </div>
                  <ul class="m-0 list-none p-0 text-body">
                    <For each={store.combosRollup}>{(combo) => (
                      <li class="grid grid-cols-[minmax(0,1fr)_minmax(80px,1fr)_44px] items-center gap-3 border-b border-rule py-2 last:border-b-0">
                        <span class="min-w-0 truncate font-mono">{combo.label}</span>
                        <span class="h-1.5 overflow-hidden rounded-full bg-rule">
                          <i class="block h-full bg-accent" style={{ width: `${combo.share}%` }} />
                        </span>
                        <span class="text-right tabular-nums">{combo.share}%</span>
                      </li>
                    )}</For>
                  </ul>
                </section>
              </Show>
            </div>
          </div>

          <Show when={store.stats}>
            {(stats) => (
              <section class="panel">
                <div class="sec-head">
                  <div>
                    <h2>{props.tr('Top models')}</h2>
                    <p>{props.tr('Busiest models in the selected range.')}</p>
                  </div>
                </div>
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{props.tr('Model')}</th>
                        <th scope="col">{props.tr('Provider')}</th>
                        <th scope="col" class="num">{props.tr('Requests')}</th>
                        <th scope="col" class="num">{props.tr('Success Rate')}</th>
                        <th scope="col" class="num">{props.tr('Tokens')}</th>
                        <th scope="col" class="num">{props.tr('Average latency')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={models()}>{(model) => (
                        <tr>
                          <td class="mono">{model.model}</td>
                          <td>{model.provider}</td>
                          <td class="num">{formatCount(model.requests, props.locale)}</td>
                          <td class="num">{model.successRate}%</td>
                          <td class="num">{formatCompactTokenTotal(model.tokens, props.locale)}</td>
                          <td class="num">{model.latencyMs === null ? '—' : `${formatCount(model.latencyMs, props.locale)} ms`}</td>
                        </tr>
                      )}</For>
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{props.tr('Total Requests')}</th>
                        <td />
                        <td class="num">{formatCount(modelTotals().requests, props.locale)}</td>
                        <td />
                        <td class="num">{formatCompactTokenTotal(modelTotals().tokens, props.locale)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <span class="sr-only">{stats().total_requests}</span>
              </section>
            )}
          </Show>
          <Show when={store.stats}>
            {(stats) => (
              <OverviewRequestsSolid
                tr={props.tr}
                locale={props.locale}
                requests={store.recent}
                totalRequests={stats().total_requests}
                onNavigate={props.onNavigate}
              />
            )}
          </Show>
        </Show>
      </Show>

      <dialog
        ref={setKeyDialog}
        class="modal"
        aria-labelledby="overview-key-title"
        onCancel={(event) => { event.preventDefault(); store.keyOpen = false; }}
        onClose={() => { store.keyOpen = false; }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (store.keySecret) store.keyOpen = false;
            else void store.createKey();
          }}
        >
          <div class="modal-head">
            <div>
              <h2 id="overview-key-title">{props.tr('New API key')}</h2>
              <p>{props.tr('Create a client key for the gateway. The secret is shown once.')}</p>
            </div>
          </div>
          <div class="modal-body">
            <Show
              when={store.keySecret}
              fallback={
                <>
                  <label class="field">
                    <span>{props.tr('Key name')}</span>
                    <input
                      class="input"
                      type="text"
                      required
                      value={store.keyName}
                      onInput={(event) => { store.keyName = event.currentTarget.value; }}
                      placeholder={props.tr('e.g. mobile-app')}
                    />
                  </label>
                  <label class="field">
                    <span>{props.tr('Allowed model')}</span>
                    <select
                      class="select"
                      value={store.keyModels}
                      onChange={(event) => { store.keyModels = event.currentTarget.value; }}
                    >
                      <option value="all">{props.tr('All models')}</option>
                      <For each={store.keyModelOptions}>{(model) => <option value={model}>{model}</option>}</For>
                    </select>
                  </label>
                </>
              }
            >
              <div class="banner banner--ok">
                <div class="banner-body">
                  <strong>{props.tr('Your new key')}</strong>
                  <p class="break-all">{store.keySecret}</p>
                  <Show when={store.keyWarning}>
                    <small>{store.keyWarning}</small>
                  </Show>
                </div>
                <button class="btn btn--sm" type="button" onClick={() => void store.copyKey()}>{props.tr('Copy')}</button>
              </div>
            </Show>
          </div>
          <div class="modal-actions">
            <button class="btn" type="button" onClick={() => { store.keyOpen = false; }}>{props.tr('Cancel')}</button>
            <button
              class="btn btn--solid"
              type="submit"
              disabled={store.keyBusy || (!store.keySecret && !store.keyName.trim())}
            >
              {store.keySecret ? props.tr('Done') : props.tr('Create key')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
