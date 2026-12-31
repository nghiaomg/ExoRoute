import { For } from 'solid-js';
import { segmentPercent } from './key-portal.stats';

export type BarTone = 'ok' | 'fail' | 'warn' | 'ink';

export interface StackedBarSegment {
  tone: BarTone;
  label: string;
  value: number;
}

export interface StackedBarRow {
  label: string;
  segments: StackedBarSegment[];
}

const toneClass: Record<BarTone, string> = { ok: 'bg-ok', fail: 'bg-fail', warn: 'bg-warn', ink: 'bg-ink' };

export interface KeyPortalStackedBarsProps {
  rows: StackedBarRow[];
  formatValue: (value: number) => string;
  legendLabel: string;
  legend: { tone: BarTone; label: string }[];
}

export default function KeyPortalStackedBars(props: KeyPortalStackedBarsProps) {
  return <div class="grid gap-4">
    <ul class="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-xs text-muted" aria-label={props.legendLabel}>
      <For each={props.legend}>{(item) => <li class="inline-flex items-center gap-1.5">
        <span class={`size-2.5 rounded-sm ${toneClass[item.tone]}`} aria-hidden="true" />
        {item.label}
      </li>}</For>
    </ul>
    <For each={props.rows}>{(row) => {
      const total = row.segments.reduce((sum, segment) => sum + segment.value, 0);
      return <div class="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-4">
        <span class="truncate text-sm text-ink [font-family:var(--mono)]">{row.label}</span>
        <div class="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label={row.segments.map((segment) => `${segment.label} ${props.formatValue(segment.value)}`).join(', ')}>
          <For each={row.segments}>{(segment) => <span class={`block h-full ${toneClass[segment.tone]}`} style={{ width: `${segmentPercent(segment.value, total)}%` }} />}</For>
        </div>
        <span class="text-sm tabular-nums text-muted">{props.formatValue(total)}</span>
      </div>;
    }}</For>
  </div>;
}
