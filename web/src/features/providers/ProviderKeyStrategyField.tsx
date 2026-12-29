import { ChevronDown, ListOrdered, RefreshCw } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import type { ProviderKeyStrategy } from '../../lib/types';
import { providerConfigSelect } from './provider-dialog.classes';

interface ProviderKeyStrategyFieldSolidProps {
  strategy: ProviderKeyStrategy;
  oauthAccounts: boolean;
  saving: boolean;
  tr: Translate;
  onStrategyChange: (strategy: ProviderKeyStrategy) => void;
}

export default function ProviderKeyStrategyFieldSolid(props: ProviderKeyStrategyFieldSolidProps) {
  const roundRobin = () => props.strategy === 'round_robin';
  const label = () => props.tr(props.oauthAccounts ? 'Credential rotation strategy' : 'Key rotation strategy');
  return (
    <section class="grid gap-2">
      <div class="grid gap-1.5">
        <span class="text-xs font-semibold text-ink">{label()}</span>
        <div class="relative flex w-full items-center">
          <select id="provider-key-strategy" aria-label={label()} class={providerConfigSelect} value={props.strategy} disabled={props.saving} onChange={(event) => props.onStrategyChange(event.currentTarget.value as ProviderKeyStrategy)}>
            <option value="priority">{props.tr('Ordered fallback')}</option><option value="round_robin">{props.tr('Round robin')}</option>
          </select>
          <ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />
        </div>
      </div>
      <div class={`flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-normal ${roundRobin() ? 'border-accent/30 bg-accent-tint text-accent' : 'border-rule bg-surface-sunken text-muted'}`}>
        <span class="mt-px inline-flex shrink-0">{roundRobin() ? <RefreshCw size={12} /> : <ListOrdered size={12} />}</span>
        <span>{props.tr(props.oauthAccounts
          ? (roundRobin() ? 'Each request starts with the next enabled credential.' : 'Each request starts with the first enabled credential.')
          : (roundRobin() ? 'Each request starts at the next enabled key, then falls back to the following keys.' : 'Every request starts with the first enabled key; the following keys are fallbacks.'))}</span>
      </div>
    </section>
  );
}
