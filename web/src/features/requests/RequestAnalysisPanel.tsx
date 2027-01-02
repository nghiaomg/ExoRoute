import { createEffect, createSignal, For, Show } from 'solid-js';
import { formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { CostGroup, LatencyPercentiles } from '../../lib/types';
import { createRequestAnalysisStore, type AnalysisRange } from './request.analysis';

interface Props {
  range: AnalysisRange;
  tr: Translate;
  locale: Locale;
}

const CARD = 'min-w-0 rounded-[10px] border border-rule bg-surface p-3';
const TITLE = 'm-0 mb-2 text-[13px] font-semibold';

export default function RequestAnalysisPanel(props: Props) {
  const store = createRequestAnalysisStore(() => props.tr);
  const [open, setOpen] = createSignal(false);
  createEffect(() => {
    if (open()) void store.load(props.range);
  });

  const count = (value: number) => formatCount(value, props.locale);

  function latency(title: string, value: LatencyPercentiles | null) {
    return (
      <div class={CARD}>
        <h3 class={TITLE}>{title}</h3>
        <Show when={value} fallback={<p class="m-0 text-[12px] text-muted">{props.tr('Not measured')}</p>}>
          {(measured) => (
            <dl class="m-0 grid grid-cols-3 gap-2 tabular-nums">
              <For each={['p50', 'p95', 'p99'] as const}>{(name) => (
                <div><dt class="text-[11px] text-muted">{name}</dt><dd class="m-0 text-[15px] font-semibold">{count(measured()[name])} ms</dd></div>
              )}</For>
            </dl>
          )}
        </Show>
      </div>
    );
  }

  function costs(title: string, rows: CostGroup[]) {
    return (
      <div class={CARD}>
        <h3 class={TITLE}>{title}</h3>
        <ul class="m-0 grid list-none gap-1 p-0 text-[12px]">
          <For each={rows}>{(row) => (
            <li class="flex justify-between gap-3">
              <span class="min-w-0 [overflow-wrap:anywhere]">{row.name || row.id || props.tr('Unknown')}</span>
              <span class="whitespace-nowrap tabular-nums text-muted">{formatCostMicroUsd(row.cost_micro_usd, props.locale)} · {count(row.requests)}</span>
            </li>
          )}</For>
        </ul>
      </div>
    );
  }

  return (
    <details class="request-analysis mb-4" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary class="cursor-pointer text-[13px] font-semibold">{props.tr('Analysis')}</summary>
      <Show when={store.errorMessage()}><p role="alert" class="text-fail">{store.errorMessage()}</p></Show>
      <Show when={store.loading() && !store.data()}><p role="status" class="text-[12px] text-muted">{props.tr('Loading…')}</p></Show>
      <Show when={store.data()}>
        {(data) => (
          <div class="mt-3 grid gap-3" aria-busy={store.loading()}>
            <p class="m-0 text-[12px] text-muted">
              {props.tr('{requests} requests, {failures} failed', { requests: count(data().requests), failures: count(data().failures) })}
              <Show when={data().partial}> · {props.tr('Only the newest requests of this range were read.')}</Show>
            </p>
            <div class="grid gap-3 md:grid-cols-2">
              {latency(props.tr('Duration'), data().duration_ms)}
              {latency(props.tr('Time to first output'), data().first_output_ms)}
            </div>
            <div class="grid gap-3 lg:grid-cols-3">
              {costs(props.tr('Cost by model'), data().models)}
              {costs(props.tr('Cost by provider'), data().providers)}
              {costs(props.tr('Cost by API key'), data().api_keys)}
            </div>
            <div class={CARD}>
              <h3 class={TITLE}>{props.tr('Recurring errors')}</h3>
              <ul class="m-0 grid list-none gap-1 p-0 text-[12px]">
                <For each={data().errors} fallback={<li class="text-muted">{props.tr('No failed requests in this range.')}</li>}>{(error) => (
                  <li class="flex justify-between gap-3">
                    <span class="min-w-0 [overflow-wrap:anywhere]"><strong class="tabular-nums">{error.status}</strong> {error.message}</span>
                    <span class="tabular-nums text-muted">×{count(error.count)}</span>
                  </li>
                )}</For>
              </ul>
            </div>
          </div>
        )}
      </Show>
    </details>
  );
}
