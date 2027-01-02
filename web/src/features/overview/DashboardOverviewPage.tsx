import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { copyText } from '../../lib/browser/clipboard';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import { getIntlLocale, type Locale } from '../../lib/i18n';
import { errorRate } from '../../lib/format/failure-rate';
import { requestFailuresView } from '../../lib/requests/request-intent';
import type { DashboardPage } from '../../lib/navigation/navigation';
import { CARD, FIELD, FIELD_LABEL, FORM_ERROR, INPUT, MONO, SEC_HEAD, SEC_SUB, SEC_TITLE, SUB_TEXT, TABLE_WRAP } from './overview.classes';
import { overviewStatus, statusGroups, topModelRows, type ProviderHealth } from './overview.data';
import { createOverviewStore } from './overview.store';
import OverviewHealthSolid from './OverviewHealth';
import OverviewKeyDialogSolid from './OverviewKeyDialog';
import OverviewMetricsSolid from './OverviewMetrics';
import OverviewNoticeSolid from './OverviewNotice';
import OverviewRequestsSolid from './OverviewRequests';
import OverviewStartSolid from './OverviewStart';
import OverviewStatusBarSolid from './OverviewStatusBar';
import OverviewStorageWarningSolid from './OverviewStorageWarning';
import OverviewToolbarSolid from './OverviewToolbar';
import OverviewTrafficChartSolid from './OverviewTrafficChart';
import './overview.css';

const EMPTY_HEALTH: ProviderHealth = { total: 0, active: 0, degraded: 0, disabled: 0, invalidKeys: 0 };

export interface DashboardOverviewPageSolidProps {
  tr: Translate;
  locale: Locale;
  onNavigate: (page: DashboardPage) => void;
  onConnectionChange: (state: 'idle' | 'loading' | 'loaded' | 'error') => void;
  onProviderCountChange: (count: number) => void;
}

export default function DashboardOverviewPageSolid(props: DashboardOverviewPageSolidProps) {
  const store = createOverviewStore(
    () => props.tr,
    () => props.locale,
    props.onConnectionChange,
    props.onProviderCountChange,
  );
  const [from, setFrom] = createSignal('');
  const [to, setTo] = createSignal('');
  const [invalidRange, setInvalidRange] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());
  const trafficRange = createMemo(() => store.range === 'CUSTOM' ? store.custom : { range: store.range });
  const statuses = createMemo(() => statusGroups(store.stats));
  const health = createMemo(() => store.health ?? EMPTY_HEALTH);
  const models = createMemo(() => store.stats ? topModelRows(store.stats) : []);
  const modelTotals = createMemo(() => models().reduce(
    (sum, row) => ({ requests: sum.requests + row.requests, tokens: sum.tokens + row.tokens }),
    { requests: 0, tokens: 0 },
  ));
  const status = createMemo(() => overviewStatus({
    total: store.stats?.total_requests ?? 0,
    failures: store.stats?.failures ?? 0,
    health: health(),
  }));
  const detail = createMemo(() => {
    const parts: string[] = [];
    const stats = store.stats;
    if (stats && stats.failures > 0) {
      parts.push(props.tr('{failures} of {total} requests failed ({rate})', {
        failures: formatCount(stats.failures, props.locale),
        total: formatCount(stats.total_requests, props.locale),
        rate: new Intl.NumberFormat(getIntlLocale(props.locale), { style: 'percent', maximumFractionDigits: 1 })
          .format(errorRate(stats.failures, stats.total_requests)),
      }));
      const codes = stats.statuses.rows
        .filter((row) => row.status >= 400)
        .sort((x, y) => y.requests - x.requests)
        .slice(0, 3)
        .map((row) => `HTTP ${row.status} × ${formatCount(row.requests, props.locale)}`);
      parts.push(...codes);
    }
    parts.push(props.tr('{active} of {total} providers healthy', { active: health().active, total: health().total }));
    return parts.join(' · ');
  });
  function viewFailures(): void {
    requestFailuresView();
    props.onNavigate('requests');
  }
  const relativeUpdated = createMemo(() => {
    const at = store.updatedAt;
    if (!at) return '—';
    const seconds = Math.round((at.getTime() - now()) / 1000);
    const format = new Intl.RelativeTimeFormat(props.locale, { numeric: 'auto' });
    const absolute = Math.abs(seconds);
    if (absolute < 60) return format.format(seconds, 'second');
    if (absolute < 3600) return format.format(Math.round(seconds / 60), 'minute');
    return format.format(Math.round(seconds / 3600), 'hour');
  });

  onMount(() => {
    const unmount = store.mount();
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    onCleanup(() => { clearInterval(clock); unmount(); store.dispose(); });
  });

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
      <div data-overview class="flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 class="text-[26px] font-semibold leading-[1.2] tracking-[-0.02em]">{props.tr('Overview')}</h1>
          <p class="mt-1.5 max-w-[72ch] text-[15px] text-muted max-[900px]:hidden">{props.tr('A clear view of your gateway, at a glance.')}</p>
        </div>
        <div class="flex min-w-0 max-w-full flex-wrap items-center gap-3">
          <button
            class={buttonClass()}
            type="button"
            onClick={() => { store.keySecret = ''; store.keyName = ''; store.keyOpen = true; }}
          >
            {props.tr('New API key')}
          </button>
        </div>
      </div>

      <Show when={store.overview}>
        <div class="grid gap-3">
          <OverviewToolbarSolid
            tr={props.tr}
            ranges={store.RANGES}
            range={store.range}
            onRange={(key) => { setInvalidRange(false); store.changeRange(key); }}
            updatedLabel={relativeUpdated()}
            updatedTitle={store.updatedAt?.toLocaleString(props.locale) ?? ''}
            refreshing={store.refreshing}
            onRefresh={() => void store.load(true)}
          />
          <Show when={store.range === 'CUSTOM'}>
            <form class="flex flex-wrap items-end gap-2" onSubmit={applyCustom}>
              <label class={FIELD}>
                <span class={FIELD_LABEL}>{props.tr('Start date')}</span>
                <input class={INPUT} type="datetime-local" value={from()} required onInput={(event) => setFrom(event.currentTarget.value)} />
              </label>
              <label class={FIELD}>
                <span class={FIELD_LABEL}>{props.tr('End date')}</span>
                <input class={INPUT} type="datetime-local" value={to()} required onInput={(event) => setTo(event.currentTarget.value)} />
              </label>
              <button class={buttonClass('default', 'sm')} type="submit">{props.tr('Apply')}</button>
            </form>
            <Show when={invalidRange()}>
              <p class={FORM_ERROR} role="alert">{props.tr('Select a past range between one minute and 90 days.')}</p>
            </Show>
          </Show>
          <OverviewStatusBarSolid
            tr={props.tr}
            tone={status().tone}
            message={status().message}
            detail={detail()}
            failures={store.stats?.failures ?? 0}
            onViewFailures={viewFailures}
            endpoint={store.endpoint}
            onCopy={() => void copyEndpoint()}
          />
        </div>
      </Show>

      <Show when={store.errorMessage}>
        <div class="app-alert app-alert--fail" role="alert">
          <div class="min-w-0 flex-1">
            <strong class="app-alert__title">{props.tr('Could not load overview')}</strong>
            <p class="app-alert__body">{store.errorMessage}</p>
          </div>
          <button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
        </div>
      </Show>

      <Show when={!store.errorMessage}>
        <div class="grid gap-5">
          <Show when={store.overview?.storage_healthy === false}>
            <OverviewStorageWarningSolid tr={props.tr} />
          </Show>
          <Show when={store.partial && !store.noticeDismissed}>
            <OverviewNoticeSolid
              tr={props.tr}
              message={store.noticeMessage}
              busy={store.refreshing}
              onRefresh={() => void store.load(true)}
              onDismiss={() => { store.noticeDismissed = true; }}
            />
          </Show>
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
            <Show when={store.stats} fallback={<p class={SUB_TEXT}>{store.rangeSubtitle} · {props.tr('Unavailable')}</p>}>
              {(stats) => (
                <OverviewMetricsSolid
                  tr={props.tr}
                  locale={props.locale}
                  stats={stats()}
                  successRate={store.successRate}
                  statuses={statuses()}
                  providerCount={health().active}
                  rangeSubtitle={store.rangeSubtitle}
                />
              )}
            </Show>
            <Show when={store.stats && store.stats.total_requests === 0}>
              <OverviewStartSolid tr={props.tr} />
            </Show>

            <div class="grid items-start gap-5 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
              <div class="grid min-w-0 gap-5">
                <section class={CARD}>
                  <OverviewTrafficChartSolid
                    tr={props.tr}
                    locale={props.locale}
                    providers={store.providers}
                    revision={store.updatedAt}
                    selection={trafficRange()}
                  />
                </section>
              </div>
              <OverviewHealthSolid
                tr={props.tr}
                health={health()}
                combos={store.combosRollup}
                comboCount={store.overview?.combo_count ?? 0}
                loaded={store.stats !== null}
                onNavigate={props.onNavigate}
              />
            </div>

                <Show when={store.stats}>
                <section class={CARD}>
                  <div class={SEC_HEAD}>
                    <div>
                      <h2 class={SEC_TITLE}>{props.tr('Top models')}</h2>
                      <p class={SEC_SUB}>{props.tr('Busiest models in the selected range.')}</p>
                    </div>
                  </div>
                  <div class={`${TABLE_WRAP} stack-table`}>
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">{props.tr('Model')}</th>
                          <th scope="col">{props.tr('Provider')}</th>
                          <th scope="col" class="text-right tabular-nums">{props.tr('Requests')}</th>
                          <th scope="col" class="text-right tabular-nums">{props.tr('Success Rate')}</th>
                          <th scope="col" class="text-right tabular-nums">{props.tr('Tokens')}</th>
                          <th scope="col" class="text-right tabular-nums">{props.tr('Average latency')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <Show when={models().length} fallback={<tr><td colSpan={6} class="text-muted">{props.tr('No models used in this range.')}</td></tr>}>
                          <For each={models()}>{(model) => (
                            <tr>
                              <td class={`${MONO} stack-wide`}>{model.model}</td>
                              <td data-label={props.tr('Provider')}>{model.provider}</td>
                              <td data-label={props.tr('Requests')} class="text-right tabular-nums">{formatCount(model.requests, props.locale)}</td>
                              <td data-label={props.tr('Success Rate')} class="text-right tabular-nums">{model.successRate}%</td>
                              <td data-label={props.tr('Tokens')} class="text-right tabular-nums">{formatCompactTokenTotal(model.tokens, props.locale)}</td>
                              <td data-label={props.tr('Average latency')} class="text-right tabular-nums">{model.latencyMs === null ? '—' : `${formatCount(model.latencyMs, props.locale)} ms`}</td>
                            </tr>
                          )}</For>
                        </Show>
                      </tbody>
                      <tfoot>
                        <tr>
                          <th scope="row">{props.tr('Total Requests')}</th>
                          <td />
                          <td class="text-right tabular-nums">{formatCount(modelTotals().requests, props.locale)}</td>
                          <td />
                          <td class="text-right tabular-nums">{formatCompactTokenTotal(modelTotals().tokens, props.locale)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </section>
                </Show>

            <Show when={store.stats}>
              <section class={CARD}>
                <OverviewRequestsSolid
                  tr={props.tr}
                  locale={props.locale}
                  requests={store.recent}
                  providers={store.providers}
                  totalRequests={store.stats?.total_requests}
                  onNavigate={props.onNavigate}
                />
              </section>
            </Show>
          </Show>
        </div>
      </Show>

      <OverviewKeyDialogSolid tr={props.tr} store={store} />
    </>
  );
}
