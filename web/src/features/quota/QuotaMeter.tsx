import type { Translate } from '../../lib/format';
import type { ProviderUsageQuota } from '../../lib/types';
import type { QuotaStore } from './quota.store';

interface Props {
  quota: ProviderUsageQuota;
  store: QuotaStore;
  tr: Translate;
}

// The detail dialog (`.quota-detail-content`) frames and tightens every meter row.
const ROW = 'grid min-w-0 gap-[5px] in-[.quota-detail-content]:rounded-[8px] in-[.quota-detail-content]:border in-[.quota-detail-content]:border-rule in-[.quota-detail-content]:p-2.5';
const COPY = 'flex flex-wrap justify-between gap-x-2 gap-y-[3px] text-micro leading-[1.35] text-muted [overflow-wrap:anywhere] in-[.quota-detail-content]:text-[12px] [&_span]:tabular-nums [&_strong]:font-semibold [&_strong]:text-ink';
const PROGRESS = 'h-2 overflow-hidden rounded-[999px] bg-track';
const BAR = 'block h-full rounded-[inherit] bg-bar transition-[width] duration-[240ms] ease-[ease]';
const RESET = 'm-0 text-micro text-muted [overflow-wrap:anywhere]';

export default function QuotaMeterSolid(props: Props) {
  const remaining = () => props.store.remainingPercent(props.quota.used_percent);
  const reset = () => props.store.resetLabel(props.quota);

  return (
    <div class={ROW}>
      <div class={COPY}>
        <strong>{props.quota.label}</strong>
        <span>{props.store.quotaValue(props.quota)}</span>
      </div>
      {!props.quota.uncapped && (
        <div class={PROGRESS} role="progressbar"
          aria-label={props.quota.label}
          aria-valuetext={props.tr('{percent}% remaining', { percent: remaining() })}
          aria-valuenow={remaining()} aria-valuemin="0" aria-valuemax="100">
          <i class={BAR} style={props.store.quotaBarStyle(props.quota.used_percent)}></i>
        </div>
      )}
      {reset() && <span class={RESET}>{reset()}</span>}
    </div>
  );
}
