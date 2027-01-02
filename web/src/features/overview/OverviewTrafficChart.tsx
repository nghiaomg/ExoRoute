import { For, Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { formatCount } from '../../lib/format';
import { createOverviewTrafficChartStore, type OverviewTrafficChartSolidProps } from './overview-traffic-chart.store';

const PANEL = 'min-w-0 max-w-full';

const SEC_HEAD = 'mb-4 flex min-w-0 max-w-full flex-wrap items-end justify-between gap-x-4 gap-y-2';

const SEC_TITLE = 'text-[15px] font-semibold';

const SEC_SUB = 'mt-0.5 text-body text-muted';

const SEG = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-[8px] border border-rule bg-surface';

const SEG_BUTTON = 'h-[30px] border-0 bg-transparent px-3 text-body text-muted hover:text-ink [&+button]:border-l [&+button]:border-rule aria-selected:bg-solid aria-selected:text-[var(--solid-ink)]';

const SUB_TEXT = 'text-[12px] text-muted';

export default function OverviewTrafficChartSolid(props: OverviewTrafficChartSolidProps) {
  const {
    metric,
    setMetric,
    selected,
    setSelected,
    setHovered,
    focused,
    setFocused,
    series,
    loading,
    failed,
    id,
    segments,
    totals,
    detailBucket,
    unit,
    scale,
    timeFormatter,
    detailFormatter,
    ticks,
    retryAction,
    tabKeyDown,
    bucketKeyDown,
  } = createOverviewTrafficChartStore(props);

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
                  <div class="flex flex-col justify-between text-right text-xs text-muted" aria-hidden="true">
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
                          <table class="text-xs">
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
                  <div class="col-start-2 flex justify-between text-xs text-muted" aria-hidden="true">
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
