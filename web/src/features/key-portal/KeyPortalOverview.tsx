import { Show } from 'solid-js';
import { formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { KeyPortalModelRow, KeyPortalRequestRow, KeyPortalSummary } from '../../lib/api/endpoints/keyPortal';
import KeyPortalStackedBars, { type StackedBarRow } from './KeyPortalStackedBars';
import { cacheHitRate, costPerThousandTokens, latencySummary, modelRequestShares, statusClassCounts } from './key-portal.stats';

interface KeyPortalOverviewProps {
  tr: Translate;
  locale: Locale;
  models: KeyPortalModelRow[];
  recent: KeyPortalRequestRow[];
  summary: KeyPortalSummary;
}

const figureLabel = 'm-0 text-xs text-muted';
const sectionTitle = 'm-0 text-base font-semibold text-ink';
const sectionHint = 'm-0 text-xs text-muted';

export default function KeyPortalOverview(props: KeyPortalOverviewProps) {
  const number = (value: number) => formatCount(value, props.locale);
  const requestRows = (): StackedBarRow[] => modelRequestShares(props.models).map((row) => ({
    label: row.model,
    segments: [
      { tone: 'ok', label: props.tr('Success'), value: row.succeeded },
      { tone: 'fail', label: props.tr('Failed'), value: row.failed },
    ],
  }));
  const statusRows = (): StackedBarRow[] => {
    const counts = statusClassCounts(props.recent);
    return [{
      label: props.tr('Recent requests'),
      segments: [
        { tone: 'ok', label: props.tr('2xx'), value: counts.success },
        { tone: 'warn', label: props.tr('4xx'), value: counts.clientError },
        { tone: 'fail', label: props.tr('5xx'), value: counts.serverError },
      ],
    }];
  };
  const latency = () => latencySummary(props.recent);
  const tokenRows = (): StackedBarRow[] => props.models.map((row) => ({
    label: row.model,
    segments: [
      { tone: 'ink', label: props.tr('Input tokens'), value: row.input_tokens },
      { tone: 'ok', label: props.tr('Output tokens'), value: row.output_tokens },
      { tone: 'warn', label: props.tr('Cached tokens'), value: row.cached_tokens },
    ],
  }));
  const cacheHit = () => cacheHitRate(props.summary.cached_tokens, props.summary.input_tokens);
  const costPer1k = () => costPerThousandTokens(props.summary.total_cost_micro_usd, props.summary.total_tokens);

  return <div class="grid gap-10">
    <section class="grid gap-4" aria-labelledby="key-portal-requests-by-model">
      <div class="grid gap-1">
        <h2 id="key-portal-requests-by-model" class={sectionTitle}>{props.tr('Requests by model')}</h2>
        <p class={sectionHint}>{props.tr('Success and failed requests per model in the selected range.')}</p>
      </div>
      <Show when={props.models.length > 0} fallback={<p class="m-0 text-sm text-muted">{props.tr('No usage recorded yet.')}</p>}>
        <KeyPortalStackedBars
          rows={requestRows()}
          formatValue={number}
          legendLabel={props.tr('Requests by model')}
          legend={[{ tone: 'ok', label: props.tr('Success') }, { tone: 'fail', label: props.tr('Failed') }]}
        />
      </Show>
    </section>

    <section class="grid gap-4" aria-labelledby="key-portal-token-share">
      <div class="grid gap-1">
        <h2 id="key-portal-token-share" class={sectionTitle}>{props.tr('Token share by model')}</h2>
        <p class={sectionHint}>{props.tr('Total tokens per model in the selected range.')}</p>
      </div>
      <Show when={props.models.length > 0} fallback={<p class="m-0 text-sm text-muted">{props.tr('No usage recorded yet.')}</p>}>
        <KeyPortalStackedBars
          rows={tokenRows()}
          formatValue={number}
          legendLabel={props.tr('Token share by model')}
          legend={[{ tone: 'ink', label: props.tr('Input tokens') }, { tone: 'ok', label: props.tr('Output tokens') }, { tone: 'warn', label: props.tr('Cached tokens') }]}
        />
        <p class={sectionHint}>{props.tr('Cache hit rate')}: {cacheHit() === null ? '—' : `${cacheHit()!.toFixed(1)}%`}</p>
      </Show>
    </section>

    <div class="grid gap-10 md:grid-cols-2">
      <section class="grid content-start gap-4" aria-labelledby="key-portal-status-codes">
        <div class="grid gap-1">
          <h2 id="key-portal-status-codes" class={sectionTitle}>{props.tr('Status codes')}</h2>
          <p class={sectionHint}>{props.tr('Based on the latest {count} requests', { count: props.recent.length })}</p>
        </div>
        <Show when={props.recent.length > 0} fallback={<p class="m-0 text-sm text-muted">{props.tr('No requests yet.')}</p>}>
          <KeyPortalStackedBars rows={statusRows()} formatValue={number} legendLabel={props.tr('Status codes')} legend={[{ tone: 'ok', label: props.tr('2xx') }, { tone: 'warn', label: props.tr('4xx') }, { tone: 'fail', label: props.tr('5xx') }]} />
        </Show>
      </section>

      <section class="grid content-start gap-4" aria-labelledby="key-portal-latency">
        <div class="grid gap-1">
          <h2 id="key-portal-latency" class={sectionTitle}>{props.tr('Latency')}</h2>
          <p class={sectionHint}>{props.tr('Based on the latest {count} requests', { count: latency().count })}</p>
        </div>
        <dl class="m-0 grid grid-cols-3 gap-4">
          <div class="grid gap-1"><dt class={figureLabel}>{props.tr('Median')}</dt><dd class="m-0 text-2xl font-semibold tabular-nums">{latency().p50} ms</dd></div>
          <div class="grid gap-1"><dt class={figureLabel}>{props.tr('p95')}</dt><dd class="m-0 text-2xl font-semibold tabular-nums">{latency().p95} ms</dd></div>
          <div class="grid gap-1"><dt class={figureLabel}>{props.tr('Max')}</dt><dd class="m-0 text-2xl font-semibold tabular-nums">{latency().max} ms</dd></div>
        </dl>
        <p class={sectionHint}>{props.tr('Cost per 1K tokens')}: {costPer1k() === null ? '—' : formatCostMicroUsd(costPer1k(), props.locale)}</p>
      </section>
    </div>
  </div>;
}
