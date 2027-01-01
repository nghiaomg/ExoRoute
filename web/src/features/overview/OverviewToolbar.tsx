import { For } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import type { Translate } from '../../lib/format';
import { SEG, SEG_BUTTON } from './overview.classes';
import type { RangeKey } from './overview.data';

export interface OverviewToolbarSolidProps {
  tr: Translate;
  ranges: ReadonlyArray<{ key: RangeKey }>;
  range: RangeKey;
  onRange: (key: RangeKey) => void;
  updatedLabel: string;
  updatedTitle: string;
  refreshing: boolean;
  onRefresh: () => void;
}

export default function OverviewToolbarSolid(props: OverviewToolbarSolidProps) {
  return (
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class={SEG} role="group" aria-label={props.tr('Time range')}>
        <For each={props.ranges}>{({ key }) => (
          <button class={SEG_BUTTON} type="button" aria-pressed={props.range === key} onClick={() => props.onRange(key)}>
            {key === 'CUSTOM' ? props.tr('Custom') : key}
          </button>
        )}</For>
      </div>
      <div class="flex items-center gap-2.5">
        <time class="text-body text-muted tabular-nums" title={props.updatedTitle}>{props.tr('Updated {time}', { time: props.updatedLabel })}</time>
        <button class={buttonClass('default', 'sm')} type="button" disabled={props.refreshing} onClick={props.onRefresh}>{props.tr('Refresh')}</button>
      </div>
    </div>
  );
}
