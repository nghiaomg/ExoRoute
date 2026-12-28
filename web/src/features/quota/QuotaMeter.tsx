import type { Translate } from '../../lib/format';
import type { ProviderUsageQuota } from '../../lib/types';
import type { QuotaStore } from './quota.store';

interface Props {
  quota: ProviderUsageQuota;
  store: QuotaStore;
  tr: Translate;
}

export default function QuotaMeterSolid(props: Props) {
  const remaining = () => props.store.remainingPercent(props.quota.used_percent);
  const reset = () => props.store.resetLabel(props.quota);

  return (
    <div class="quota-meter-row">
      <div class="quota-meter-copy">
        <strong>{props.quota.label}</strong>
        <span>{props.store.quotaValue(props.quota)}</span>
      </div>
      {!props.quota.uncapped && (
        <div class="progress" role="progressbar"
          aria-label={props.quota.label}
          aria-valuetext={props.tr('{percent}% remaining', { percent: remaining() })}
          aria-valuenow={remaining()} aria-valuemin="0" aria-valuemax="100">
          <i style={props.store.quotaBarStyle(props.quota.used_percent)}></i>
        </div>
      )}
      {reset() && <span class="quota-reset">{reset()}</span>}
    </div>
  );
}
