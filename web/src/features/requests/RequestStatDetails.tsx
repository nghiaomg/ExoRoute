import { For, Show } from 'solid-js';
import type { Translate } from '../../lib/format';
import { formatCount, formatPercent } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { RequestLiveRow, RequestStatistics } from '../../lib/types';

/** What a statistics card shows under its value when it has no trend to draw. Every variant is the same height. */
const FRAME = 'flex h-[66px] min-w-0 flex-col justify-end gap-2 text-[11px] leading-none text-muted';
const CAPTION = 'flex min-w-0 justify-between gap-2 tabular-nums';
const LIVE_SHOWN = 3;

export function StatNote(props: { text: string }) {
  return <div class={`${FRAME} items-center justify-center! rounded-md bg-surface-sunken text-center leading-4`}>{props.text}</div>;
}

export function OutcomeMeter(props: { stats: RequestStatistics; tr: Translate; locale: Locale }) {
  const share = (count: number) => `${(count / Math.max(1, props.stats.successes + props.stats.failures)) * 100}%`;
  return <div class={FRAME}>
    <div class="flex h-2 overflow-hidden rounded-full bg-track" aria-hidden="true">
      <span class="bg-ok" style={{ width: share(props.stats.successes) }} />
      <span class="bg-fail" style={{ width: share(props.stats.failures) }} />
    </div>
    <div class={CAPTION}>
      <span>{props.tr('{count} successful', { count: formatCount(props.stats.successes, props.locale) })}</span>
      <span>{props.tr('{count} failed', { count: formatCount(props.stats.failures, props.locale) })}</span>
    </div>
  </div>;
}

export function LatencyBars(props: { stats: RequestStatistics; tr: Translate; locale: Locale }) {
  const latency = () => props.stats.latency;
  const peak = () => Math.max(1, ...latency().buckets);
  const percentile = (value: number | null, floor: boolean) => value === null ? '—' : `${floor ? '≥ ' : '≤ '}${formatCount(value, props.locale)} ms`;
  return <div class={FRAME}>
    <div class="flex h-8 items-end gap-0.5" role="img" aria-label={props.tr('Latency distribution')} title={props.tr('Latency distribution')}>
      <For each={latency().buckets}>{(count) => <span class={`min-w-0 flex-1 rounded-sm ${count > 0 ? 'bg-[var(--bar)]' : 'bg-track'}`} style={{ height: count > 0 ? `${Math.max(12, (count / peak()) * 100)}%` : '2px' }} />}</For>
    </div>
    <div class={CAPTION}>
      <span>{props.tr('p50 {value}', { value: percentile(latency().p50_ms, latency().p50_is_floor) })}</span>
      <span>{props.tr('p95 {value}', { value: percentile(latency().p95_ms, latency().p95_is_floor) })}</span>
    </div>
  </div>;
}

export function CacheMeter(props: { stats: RequestStatistics; tr: Translate; locale: Locale }) {
  return <div class={FRAME}>
    <div class="h-2 overflow-hidden rounded-full bg-track" aria-hidden="true">
      <span class="block h-full bg-[var(--bar)]" style={{ width: `${Math.min(100, Math.max(0, props.stats.cache_ratio))}%` }} />
    </div>
    <div class={CAPTION}>
      <span>{props.tr('Cache hit rate')}</span>
      <span>{formatPercent(props.stats.cache_ratio, props.locale)}</span>
    </div>
  </div>;
}

export function LiveModels(props: { rows: readonly RequestLiveRow[]; tr: Translate }) {
  return <Show when={props.rows.length} fallback={<StatNote text={props.tr('No requests in flight')} />}>
    <ul class={`${FRAME} m-0 list-none gap-1.5! p-0`}>
      <For each={props.rows.slice(0, LIVE_SHOWN)}>{(row) => <li class="flex min-w-0 items-center gap-1.5">
        <span class="size-1.5 shrink-0 rounded-full bg-ok" aria-hidden="true" />
        <span class="truncate">{row.model}</span>
      </li>}</For>
    </ul>
  </Show>;
}
