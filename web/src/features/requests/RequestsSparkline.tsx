import { Show } from 'solid-js';
import type { Locale } from '../../lib/i18n';
import { formatChartTime, sparklineGeometry, type SparklineSeries } from './request.sparkline';

export interface RequestsSparklineProps {
  series: SparklineSeries;
  title: string;
  locale: Locale;
  format: (value: number) => string;
}

export default function RequestsSparkline(props: RequestsSparklineProps) {
  const geometry = () => sparklineGeometry(props.series.values);
  return (
    <Show when={geometry()}>{(shape) => (
      <div class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-stretch gap-x-2 gap-y-1 text-[11px] leading-none text-muted">
        <div class="flex flex-col justify-between text-right tabular-nums">
          <span>{props.format(shape().max)}</span>
          <span>{props.format(shape().min)}</span>
        </div>
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" class="h-12 w-full overflow-visible text-[var(--bar)]" role="img" aria-label={props.title}>
          <polygon points={shape().area} fill="currentColor" opacity="0.12" />
          <polyline points={shape().line} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        </svg>
        <span aria-hidden="true" />
        <div class="flex justify-between tabular-nums">
          <span>{formatChartTime(props.series.starts[0], props.locale)}</span>
          <span>{formatChartTime(props.series.starts[props.series.starts.length - 1], props.locale)}</span>
        </div>
      </div>
    )}</Show>
  );
}
