import { Show } from 'solid-js';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { errorRateTone } from '../../lib/failure-rate';
import type { RequestStatistics } from '../../lib/types';
import type { StatusGroups } from './overview.data';

export const LOW_SAMPLE_THRESHOLD = 10;

const TONE = { ok: 'text-ok', warn: 'text-warn', fail: 'text-fail' } as const;

export interface OverviewMetricsSolidProps {
  tr: Translate;
  locale: Locale;
  stats: RequestStatistics;
  successRate: number | null;
  statuses: StatusGroups;
  providerCount: number;
  rangeSubtitle: string;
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
        <dd class={rate() === null ? 'text-muted' : TONE[errorRateTone(props.stats.failures, props.stats.total_requests)]}>{rate() === null ? '—' : `${rate()}%`}</dd>
        <p class="sub">
          {props.tr('Failed requests: {count}', { count: formatCount(props.stats.failures, props.locale) })} · 4xx {formatCount(props.statuses.client, props.locale)} · 5xx {formatCount(props.statuses.server, props.locale)}
        </p>
        <Show when={sampleIsLow()}>
          <p class="sub">{props.tr('Too few requests to judge the success rate yet.')}</p>
        </Show>
      </div>
      <div class="metric">
        <dt>{props.tr('Gateway latency')}</dt>
        <dd>{formatCount(Math.round(props.stats.average_latency_ms), props.locale)}<small>ms</small></dd>
        <p class="sub">{props.tr('Active providers: {count}', { count: props.providerCount })}</p>
      </div>
      <div class="metric">
        <dt>{props.tr('Tokens')}</dt>
        <dd>{formatCompactTokenTotal(props.stats.input_tokens + props.stats.output_tokens + props.stats.cached_tokens, props.locale)}</dd>
        <p class="sub">
          {props.tr('Input tokens')} {formatCompactTokenTotal(props.stats.input_tokens, props.locale)} · {props.tr('Output tokens')} {formatCompactTokenTotal(props.stats.output_tokens, props.locale)}
          <Show when={props.stats.cached_tokens > 0}>{' · '}{props.tr('Cache')} {formatCompactTokenTotal(props.stats.cached_tokens, props.locale)}</Show>
        </p>
      </div>
    </dl>
  );
}
