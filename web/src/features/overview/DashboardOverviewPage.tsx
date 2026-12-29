import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { ArrowRight } from 'lucide-solid';
import { copyText } from '../../lib/clipboard';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation';
import { modalLayer } from '../../lib/modal-layer';
import { buttonClass } from '../../components/ui/button-classes';
import { statusGroups, topModelRows } from './overview.data';
import { createOverviewStore } from './overview.store';
import OverviewNoticeSolid from './OverviewNotice';
import OverviewTrafficChartSolid from './OverviewTrafficChart';
import OverviewRequestsSolid from './OverviewRequests';
import OverviewMetricsSolid from './OverviewMetrics';
import OverviewStartSolid from './OverviewStart';
import '../../styles/dialog.css';

const INPUT = 'h-[34px] w-full min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 py-0 text-ink outline-0 transition-[border-color] duration-[120ms] ease-[ease] focus:border-ink placeholder:text-ink-3';
const FIELD = 'grid min-w-0 gap-1.5';
const FIELD_LABEL = 'text-[12px] text-muted';
const SEG = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-[8px] border border-rule bg-surface';
const SEG_BUTTON = 'h-[30px] border-0 bg-transparent px-3 text-body text-muted hover:text-ink [&+button]:border-l [&+button]:border-rule aria-pressed:bg-solid aria-pressed:text-[var(--solid-ink)]';
const SUB_TEXT = 'text-[12px] text-muted';
const BANNER = 'flex items-start gap-2.5 rounded-[9px] border px-[13px] py-[11px] text-[12.5px] leading-[1.5]';
const FORM_ERROR = 'm-0 rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[11px] py-[9px] text-[12px] leading-[1.45] text-fail';
const PANEL = 'min-w-0 max-w-full';
const SEC_TITLE = 'text-[16px] font-semibold';
const SEC_SUB = 'mt-0.5 text-body text-muted';
const SEC_HEAD = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';
const TEXT_LINK = 'border-0 bg-transparent p-0 text-body text-ink underline-offset-[3px] hover:underline';
const TABLE_WRAP = 'w-full min-w-0 max-w-full overflow-x-auto';
const MONO = 'font-[family-name:var(--mono)] text-[13px]';
const TEXT_LINK_ICON = 'inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-body text-ink underline-offset-[3px] hover:underline';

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
      <div class="flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 class="text-[26px] font-semibold leading-[1.2] tracking-[-0.02em]">{props.tr('Overview')}</h1>
          <p class="mt-1.5 max-w-[72ch] text-[15px] text-muted">{props.tr('A clear view of your gateway, at a glance.')}</p>
        </div>
        <div class="flex min-w-0 max-w-full flex-wrap gap-2">
          <button class={TEXT_LINK_ICON} type="button" onClick={() => props.onNavigate('requests')}>{props.tr('View requests')}<ArrowRight size={14} /></button>
          <button
            class={buttonClass('solid')}
            type="button"
            onClick={() => { store.keySecret = ''; store.keyName = ''; store.keyOpen = true; }}
          >
            {props.tr('New API key')}
          </button>
        </div>
      </div>

      <Show when={store.overview}>
        <div class="grid gap-3 lg:flex lg:items-center lg:justify-between lg:gap-5">
          <div class="grid min-w-0 gap-1.5">
            <div class="flex min-w-0 flex-wrap items-center gap-2.5">
              <span class="text-body text-muted">{props.tr('Endpoint')}</span>
              <code class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-md border border-rule bg-surface px-2.5 py-1.5 font-mono text-body">
                {store.endpoint}
              </code>
              <button class={buttonClass('default', 'sm')} type="button" onClick={() => void copyEndpoint()}>{props.tr('Copy')}</button>
            </div>
            <p class={SUB_TEXT}>{props.tr('Point your SDK base URL here.')}</p>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2.5">
              <time class="text-body text-muted tabular-nums" dateTime={store.updatedAt?.toISOString()} title={store.updatedAt?.toLocaleString(props.locale)}>{relativeUpdated()}</time>
              <button class={buttonClass('default', 'sm')} type="button" disabled={store.refreshing} onClick={() => void store.load(true)}>{props.tr('Refresh')}</button>
            </div>
            <div class={SEG} role="group" aria-label={props.tr('Time range')}>
              <For each={store.RANGES}>{({ key }) => (
                <button
                  class={SEG_BUTTON}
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
      </Show>

      <Show when={store.errorMessage}>
        <div class={`${BANNER} border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg text-fail`} role="alert">
          <div class="min-w-0">
            <strong class="font-semibold">{props.tr('Could not load overview')}</strong>
            <p class="opacity-90">{store.errorMessage}</p>
          </div>
          <button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button>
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
              <OverviewMetricsSolid
                tr={props.tr}
                locale={props.locale}
                stats={stats()}
                successRate={store.successRate}
                statuses={statuses()}
                providerCount={store.overview?.provider_count ?? 0}
                rangeSubtitle={store.rangeSubtitle}
              />
            )}
          </Show>
          <Show when={!store.stats}>
            <p class={SUB_TEXT}>{store.rangeSubtitle} · {props.tr('Unavailable')}</p>
          </Show>

          <Show when={store.stats && store.stats.total_requests === 0}>
            <OverviewStartSolid tr={props.tr} />
          </Show>
          <div class="grid items-stretch gap-10 min-[960px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <OverviewTrafficChartSolid
              tr={props.tr}
              locale={props.locale}
              providers={store.providers}
              revision={store.updatedAt}
              selection={trafficRange()}
            />
            <div class="grid gap-9">
              <section class={PANEL}>
                <div class={SEC_HEAD}>
                  <div>
                    <h2 class={SEC_TITLE}>{props.tr('Providers')}</h2>
                    <p class={SEC_SUB}>{props.tr('{count} active providers', { count: store.overview?.provider_count ?? 0 })}</p>
                  </div>
                  <button class={TEXT_LINK} type="button" onClick={() => props.onNavigate('providers')}>{props.tr('View all')}</button>
                </div>
                <div
                  class="flex h-2 gap-px overflow-hidden rounded-full bg-rule"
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
                <section class={PANEL}>
                  <div class={SEC_HEAD}>
                    <div>
                      <h2 class={SEC_TITLE}>{props.tr('Combos')}</h2>
                      <p class={SEC_SUB}>{store.overview?.combo_count ?? 0} {props.tr('Combos')}</p>
                    </div>
                    <button class={TEXT_LINK} type="button" onClick={() => props.onNavigate('combos')}>{props.tr('View all')}</button>
                  </div>
                  <Show
                    when={store.combosRollup.length}
                    fallback={
                      <div class="grid gap-1">
                        <p class="text-body font-medium">{props.tr('No combos yet')}</p>
                        <p class={SUB_TEXT}>{props.tr('Create a combo to send one model name to several providers.')}</p>
                      </div>
                    }
                  >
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
                  </Show>
                </section>
              </Show>
            </div>
          </div>

          <Show when={store.stats}>
            {(stats) => (
              <section class={PANEL}>
                <div class={SEC_HEAD}>
                  <div>
                    <h2 class={SEC_TITLE}>{props.tr('Top models')}</h2>
                    <p class={SEC_SUB}>{props.tr('Busiest models in the selected range.')}</p>
                  </div>
                </div>
                <div class={TABLE_WRAP}>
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
                          <td class={MONO}>{model.model}</td>
                          <td>{model.provider}</td>
                          <td class="text-right tabular-nums">{formatCount(model.requests, props.locale)}</td>
                          <td class="text-right tabular-nums">{model.successRate}%</td>
                          <td class="text-right tabular-nums">{formatCompactTokenTotal(model.tokens, props.locale)}</td>
                          <td class="text-right tabular-nums">{model.latencyMs === null ? '—' : `${formatCount(model.latencyMs, props.locale)} ms`}</td>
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
          <div class="modal-heading">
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
                  <label class={FIELD}>
                    <span class={FIELD_LABEL}>{props.tr('Key name')}</span>
                    <input
                      class={INPUT}
                      type="text"
                      required
                      value={store.keyName}
                      onInput={(event) => { store.keyName = event.currentTarget.value; }}
                      placeholder={props.tr('e.g. mobile-app')}
                    />
                  </label>
                  <label class={FIELD}>
                    <span class={FIELD_LABEL}>{props.tr('Allowed model')}</span>
                    <select
                      class={INPUT}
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
              <div class={`${BANNER} border-[color-mix(in_srgb,var(--ok)_35%,var(--rule))] bg-ok-bg text-ok`}>
                <div class="min-w-0">
                  <strong class="font-semibold">{props.tr('Your new key')}</strong>
                  <p class="break-all opacity-90">{store.keySecret}</p>
                  <Show when={store.keyWarning}>
                    <small>{store.keyWarning}</small>
                  </Show>
                </div>
                <button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.copyKey()}>{props.tr('Copy')}</button>
              </div>
            </Show>
          </div>
          <div class="modal-actions">
            <button class={buttonClass()} type="button" onClick={() => { store.keyOpen = false; }}>{props.tr('Cancel')}</button>
            <button
              class={buttonClass('solid')}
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
