import { For } from 'solid-js';
import { formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { historyLine, type QuotaHistorySeries } from './quota.history';

interface Props {
  series: QuotaHistorySeries[];
  tr: Translate;
  locale: Locale;
}

const stamp = (minute: number, locale: Locale) => formatDate(new Date(minute * 60_000).toISOString(), locale);

export default function QuotaHistoryChart(props: Props) {
  return (
    <For each={props.series}>{(series) => {
      const latest = () => Math.round(series.readings[series.readings.length - 1].remaining);
      return (
        <figure class="m-0 grid gap-1">
          <figcaption class="flex justify-between gap-2 text-[12px] text-muted"><span>{series.label}</span><span>{props.tr('{percent}% remaining', { percent: latest() })}</span></figcaption>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" class="h-14 w-full overflow-visible rounded-[6px] bg-surface-sunken text-[var(--bar)]" role="img" aria-label={series.label}>
            <polyline points={historyLine(series.readings)} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" vector-effect="non-scaling-stroke" />
          </svg>
          <div class="flex justify-between text-[11px] tabular-nums text-muted"><span>{stamp(series.readings[0].minute, props.locale)}</span><span>{stamp(series.readings[series.readings.length - 1].minute, props.locale)}</span></div>
        </figure>
      );
    }}</For>
  );
}
