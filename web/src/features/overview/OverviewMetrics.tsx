import { Show } from 'solid-js';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { RequestStatistics } from '../../lib/types';
import type { StatusGroups } from './overview.data';

export const LOW_SAMPLE_THRESHOLD = 10;

export interface OverviewMetricsSolidProps {
  tr: Translate;
  locale: Locale;
  stats: RequestStatistics;
  successRate: number | null;
  statuses: StatusGroups;
  providerCount: number;
  rangeSubtitle: string;
}

export function successRateTone(rate: number | null): string {
  if (rate === null) return 'text-muted';
  if (rate >= 99) return 'text-ok';
  if (rate >= 95) return 'text-warn';
  return 'text-fail';
}

export default function OverviewMetricsSolid(props: OverviewMetricsSolidProps) {
  const sampleIsLow = () => props.stats.total_requests > 0 && props.stats.total_requests < LOW_SAMPLE_THRESHOLD;
  const rate = () => (props.stats.total_requests === 0 ? null : props.successRate);
  return (
    <dl class="metrics">
      <div class="metric">
        <dt>{props.tr('Requests')}</dt>
        <dd>{formatCount(props.stats.total_requests, props.locale)}</dd>
        <p class="sub">{props.rangeSubtitle}</p>
      </div>
      <div class="metric">
        <dt>{props.tr('Success Rate')}</dt>
        <dd class={successRateTone(rate())}>{rate() === null ? '—' : `${rate()}%`}</dd>
        <p class="sub">
          {formatCount(props.stats.failures, props.locale)} {props.tr('Failed requests')} · {formatCount(props.statuses.client, props.locale)} 4xx · {formatCount(props.statuses.server, props.locale)} 5xx
        </p>
        <Show when={sampleIsLow()}>
          <p class="sub">{props.tr('Too few requests to judge the success rate yet.')}</p>
        </Show>
      </div>
      <div class="metric">
        <dt>{props.tr('Gateway latency')}</dt>
        <dd>{formatCount(Math.round(props.stats.average_latency_ms), props.locale)}<small>ms</small></dd>
        <p class="sub">{props.tr('{count} active providers', { count: props.providerCount })}</p>
      </div>
      <div class="metric">
        <dt>{props.tr('Tokens')}</dt>
        <dd>{formatCompactTokenTotal(props.stats.input_tokens + props.stats.output_tokens + props.stats.cached_tokens, props.locale)}</dd>
        <p class="sub">
          {props.tr('Input tokens')} {formatCompactTokenTotal(props.stats.input_tokens, props.locale)} · {props.tr('Output tokens')} {formatCompactTokenTotal(props.stats.output_tokens, props.locale)} · {props.tr('Cache')} {formatCompactTokenTotal(props.stats.cached_tokens, props.locale)}
        </p>
      </div>
    </dl>
  );
}
