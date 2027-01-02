import { Show } from 'solid-js';
import type { Locale } from '../../lib/i18n';
import { formatChartTime, sparklineGeometry, type SparklineSeries } from './request.sparkline';

interface RequestsSparklineProps {
  series: SparklineSeries;
  title: string;
  locale: Locale;
  format: (value: number) => string;
}

export default function RequestsSparkline(props: RequestsSparklineProps) {
  const geometry = () => sparklineGeometry(props.series.values);
  const range = () => `${props.format(geometry()!.min)} – ${props.format(geometry()!.max)}`;
  return (
    <div class="mt-auto pt-3">
      <Show when={geometry()} fallback={<div class="h-[66px] border-0 border-b border-dashed border-rule" aria-hidden="true" />}>{(shape) => (
        <div class="grid gap-1.5 text-[11px] leading-none text-muted" title={range()}>
          <svg viewBox="0 0 100 48" preserveAspectRatio="none" class="h-12 w-full overflow-visible text-[var(--bar)]" role="img" aria-label={`${props.title}: ${range()}`}>
            <polygon points={shape().area} fill="currentColor" opacity="0.12" />
            <polyline points={shape().line} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
          </svg>
          <div class="flex justify-between tabular-nums">
            <span>{formatChartTime(props.series.starts[0], props.locale)}</span>
            <span>{formatChartTime(props.series.starts[props.series.starts.length - 1], props.locale)}</span>
          </div>
        </div>
      )}</Show>
    </div>
  );
}
