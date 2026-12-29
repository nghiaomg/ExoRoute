import { createEffect, createMemo, createSignal, For, Show, onCleanup } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { statisticsApi } from '../../lib/api';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { Provider, TrafficPoint, TrafficRange, TrafficSeries } from '../../lib/types';

export interface OverviewTrafficChartSolidProps {
  tr: Translate;
  locale: Locale;
  providers: Provider[];
  revision: Date | null;
  selection: TrafficRange | null;
}

const PANEL = 'min-w-0 max-w-full';
const SEC_HEAD = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';
const SEC_TITLE = 'text-[16px] font-semibold';
const SEC_SUB = 'mt-0.5 text-body text-muted';
const SEG = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-[8px] border border-rule bg-surface';
const SEG_BUTTON = 'h-[30px] border-0 bg-transparent px-3 text-body text-muted hover:text-ink [&+button]:border-l [&+button]:border-rule aria-selected:bg-solid aria-selected:text-[var(--solid-ink)]';
const SUB_TEXT = 'text-[12px] text-muted';

// Series colors come from the theme tokens so the chart follows light and dark themes.
const colors = [
  'var(--accent)',
  'var(--ok)',
  'var(--warn)',
  'var(--fail)',
  'color-mix(in srgb, var(--accent) 50%, var(--ok))',
  'color-mix(in srgb, var(--accent) 50%, var(--warn))',
  'color-mix(in srgb, var(--accent) 50%, var(--fail))',
  'color-mix(in srgb, var(--ok) 50%, var(--warn))',
];

export default function OverviewTrafficChartSolid(props: OverviewTrafficChartSolidProps) {
  const [metric, setMetric] = createSignal<keyof TrafficPoint>('requests');
  const [selected, setSelected] = createSignal<number | null>(null);
  const [hovered, setHovered] = createSignal<number | null>(null);
  const [focused, setFocused] = createSignal<number | null>(null);
  const [series, setSeries] = createSignal<TrafficSeries | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  const id = `overview-traffic-${Math.random().toString(36).slice(2)}`;
  const providerNames = createMemo(() => new Map(props.providers.map(({ id: providerId, name }) => [providerId, name])));
  const range = createMemo(() => props.selection && 'range' in props.selection ? props.selection.range : 'CUSTOM');
  const segments = createMemo(() => (series()?.[metric()] ?? []).map((segment, index) => ({
    ...segment,
    label: segment.model === null
      ? props.tr('Other')
      : `${segment.model} - ${segment.provider ? providerNames().get(segment.provider) ?? segment.provider : props.tr('Unknown')}`,
    color: segment.model === null ? 'var(--ink-2)' : colors[index % colors.length],
  })));
  const totals = createMemo(() => series()?.starts.map((_, index) => segments().reduce((sum, segment) => sum + segment.points[index][metric()], 0)) ?? []);
  const activeBucket = createMemo(() => hovered() ?? focused() ?? selected());
  const detailBucket = createMemo(() => activeBucket() !== null && (totals()[activeBucket()!] ?? 0) > 0 ? activeBucket() : null);
  const unit = createMemo(() => props.tr(metric() === 'requests' ? 'Requests' : 'Tokens'));
  const scale = createMemo(() => Math.max(4, Math.ceil(Math.max(0, ...totals()) / 4) * 4));
  const timeFormatter = createMemo(() => new Intl.DateTimeFormat(props.locale,
    range() === '1H' || range() === '24H'
      ? { hour: 'numeric', minute: '2-digit' }
      : props.selection && 'start' in props.selection && props.selection.end - props.selection.start <= 86400
        ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
        : { month: 'short', day: 'numeric' }));
  const detailFormatter = createMemo(() => new Intl.DateTimeFormat(props.locale, { dateStyle: 'medium', timeStyle: 'short' }));
  const ticks = createMemo(() => series()
    ? [...new Set([0, Math.floor((series()!.starts.length - 1) / 2), series()!.starts.length - 1])]
    : []);
  const retryAction = () => setRetry((value) => value + 1);

  createEffect(() => {
    const selection = props.selection;
    if (props.revision) setSeries(null);
    retry();
    setSelected(null); setHovered(null); setFocused(null);
    if (!selection) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setFailed(false);
    void statisticsApi.traffic(selection, controller.signal).then((result) => {
      if (!controller.signal.aborted) setSeries(result);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    onCleanup(() => controller.abort());
  });

  function tabKeyDown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home'
      ? 'requests'
      : event.key === 'End'
        ? 'tokens'
        : metric() === 'requests' ? 'tokens' : 'requests';
    setMetric(next);
    document.querySelector<HTMLElement>(`[data-traffic-metric="${next}"]`)?.focus();
  }

  function bucketKeyDown(event: KeyboardEvent, index: number): void {
    if (event.key === 'Escape') { setSelected(null); setHovered(null); setFocused(null); return; }
    const rows = series();
    if (!rows || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = rows.starts.length - 1;
    const next = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? last
        : Math.max(0, Math.min(last, index + (event.key === 'ArrowLeft' ? -1 : 1)));
    setSelected(null);
    document.querySelector<HTMLElement>(`[data-traffic-bucket="${next}"]`)?.focus();
  }

  return (
    <section class={PANEL} aria-label={props.tr('Requests over time')}>
      <div class={SEC_HEAD}>
        <div>
          <h2 class={SEC_TITLE}>{props.tr('Requests over time')}</h2>
          <p class={SEC_SUB}>{props.tr('Traffic by model and provider from retained requests.')}</p>
        </div>
        <div class={SEG} role="tablist" aria-label={props.tr('Requests over time')}>
          <For each={['requests', 'tokens'] as const}>{(key) => (
            <button
              class={SEG_BUTTON}
              type="button"
              role="tab"
              data-traffic-metric={key}
              id={`${id}-${key}`}
              aria-controls={`${id}-plot`}
              aria-selected={metric() === key}
              tabIndex={metric() === key ? 0 : -1}
              onKeyDown={tabKeyDown}
              onClick={() => setMetric(key)}
            >
              {props.tr(key === 'requests' ? 'Requests' : 'Tokens')}
            </button>
          )}</For>
        </div>
      </div>
      <div class="grid gap-3 px-4 pb-4" role="tabpanel" id={`${id}-plot`} aria-labelledby={`${id}-${metric()}`}>
        <Show
          when={props.selection}
          fallback={<p class={SUB_TEXT}>{props.tr('Select a past range between one minute and 90 days.')}</p>}
        >
          <Show when={!loading()} fallback={<p class={SUB_TEXT} role="status">{props.tr('Loading')}</p>}>
            <Show
              when={!failed()}
              fallback={
                <>
                  <p class={SUB_TEXT} role="alert">{props.tr('Could not load requests.')}</p>
                  <button class={buttonClass('default', 'sm')} type="button" onClick={retryAction}>{props.tr('Retry')}</button>
                </>
              }
            >
              <Show when={series() && segments().length} fallback={<p class={SUB_TEXT}>{props.tr('No data in this window')}</p>}>
                <Show when={series()?.truncated}>
                  <p class={SUB_TEXT}>{props.tr('Partial data')}</p>
                </Show>
                <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-1.5">
                  <div class="flex flex-col justify-between text-right text-micro text-muted" aria-hidden="true">
                    <For each={[scale(), scale() * .75, scale() / 2, scale() / 4, 0]}>{(tick) => (
                      <span>{formatCount(tick, props.locale)}</span>
                    )}</For>
                  </div>
                  <div class="relative flex h-[190px] gap-px border-b border-rule [background:repeating-linear-gradient(to_top,transparent_0_calc(25%-1px),var(--rule)_calc(25%-1px)_25%)]">
                    <For each={series()?.starts ?? []}>{(start, index) => {
                      const total = () => totals()[index()] ?? 0;
                      const detail = () => detailBucket() === index();
                      const label = () => `${detailFormatter().format(start * 1000)}: ${formatCount(total(), props.locale)} ${unit()}`;
                      return (
                        <button
                          class={`relative z-0 flex min-w-0 flex-1 flex-col-reverse border-0 p-0 transition-colors hover:bg-rule focus-visible:z-[1] focus-visible:outline-2 focus-visible:outline-accent ${selected() === index() ? 'bg-rule' : 'bg-transparent'}`}
                          type="button"
                          data-traffic-bucket={index()}
                          tabIndex={(focused() ?? selected() ?? 0) === index() ? 0 : -1}
                          onKeyDown={(event) => bucketKeyDown(event, index())}
                          aria-label={label()}
                          aria-describedby={detail() ? `${id}-detail` : undefined}
                          aria-pressed={selected() === index()}
                          onPointerEnter={(event) => { if (event.pointerType !== 'touch') setHovered(index()); }}
                          onPointerLeave={() => setHovered(null)}
                          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setFocused(index()); }}
                          onBlur={() => setFocused(null)}
                          onClick={() => { setFocused(null); setSelected(selected() === index() ? null : index()); }}
                        >
                          <For each={segments()}>{(segment) => (
                            <span
                              class="block w-full shrink-0"
                              aria-hidden="true"
                              style={{ background: segment.color, height: `${segment.points[index()][metric()] / scale() * 100}%` }}
                            />
                          )}</For>
                        </button>
                      );
                    }}</For>
                    <Show when={detailBucket() !== null && series()}>{(rows) => {
                      const bucket = () => detailBucket()!;
                      return (
                        <div
                          class={`absolute top-1 z-[2] max-w-[calc(100%-8px)] rounded-lg border border-rule bg-surface px-2.5 py-2 shadow-lg pointer-events-none ${bucket() >= rows().starts.length / 2 ? 'left-1' : 'right-1'}`}
                          id={`${id}-detail`}
                        >
                          <table class="text-micro">
                            <caption class="mb-1 text-left font-semibold">{detailFormatter().format(rows().starts[bucket()] * 1000)}</caption>
                            <thead>
                              <tr><th>{props.tr('Model')}</th><th>{unit()}</th></tr>
                            </thead>
                            <tbody>
                              <For each={segments().filter((segment) => segment.points[bucket()][metric()] > 0)}>{(segment) => (
                                <tr>
                                  <th scope="row" class="text-left font-normal">
                                    <span class="me-1 inline-block size-2 rounded-sm align-middle" style={{ background: segment.color }} />
                                    {segment.label}
                                  </th>
                                  <td class="text-right tabular-nums">{formatCount(segment.points[bucket()][metric()], props.locale)}</td>
                                </tr>
                              )}</For>
                            </tbody>
                          </table>
                        </div>
                      );
                    }}</Show>
                  </div>
                  <div class="col-start-2 flex justify-between text-micro text-muted" aria-hidden="true">
                    <For each={ticks()}>{(index) => <span>{timeFormatter().format(series()!.starts[index] * 1000)}</span>}</For>
                  </div>
                </div>
                <ul class="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs">
                  <For each={segments()}>{(segment) => (
                    <li class="flex items-baseline gap-1.5 break-words">
                      <span class="size-2 shrink-0 rounded-sm" style={{ background: segment.color }} />
                      <span>{segment.label}</span>
                    </li>
                  )}</For>
                </ul>
              </Show>
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  );
}
