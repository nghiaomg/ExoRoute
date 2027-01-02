import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { statisticsApi } from '../../lib/api';
import { type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { Provider, TrafficPoint, TrafficRange, TrafficSeries } from '../../lib/types';
import { focusSelector } from '../../lib/browser/browser';

export interface OverviewTrafficChartSolidProps {
  tr: Translate;
  locale: Locale;
  providers: Provider[];
  revision: Date | null;
  selection: TrafficRange | null;
}

// Series colors avoid the ok, warning and failure hues so a color never reads as a status.
const colors = [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => `var(--series-${slot})`);

export function createOverviewTrafficChartStore(props: OverviewTrafficChartSolidProps) {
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
    range() === '1H'
      ? { hour: 'numeric', minute: '2-digit' }
      : range() === '24H'
        ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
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
    focusSelector(`[data-traffic-metric="${next}"]`);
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
    focusSelector(`[data-traffic-bucket="${next}"]`);
  }

  return {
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
  };
}
