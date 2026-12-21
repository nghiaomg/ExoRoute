<script lang="ts">
  import { ListOrdered, RefreshCw } from '@lucide/svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { type Translate } from '../../lib/format';
  import type { ProviderKeyStrategy } from '../../lib/types';

  interface Props { strategy?: ProviderKeyStrategy; disabled?: boolean; tr: Translate }
  let { strategy = $bindable('priority'), disabled = false, tr }: Props = $props();

  const strategyOptions = $derived([
    { label: tr('Ordered fallback'), value: 'priority' },
    { label: tr('Round robin'), value: 'round_robin' },
  ]);
</script>

<div class="grid gap-2">
  <div>
    <SelectOptions
      items={strategyOptions}
      value={strategy}
      onValueChange={(val) => {
        strategy = val === 'round_robin' ? 'round_robin' : 'priority';
      }}
    display={{ label: tr('Key rotation strategy'), disabled: disabled }} />
  </div>

  <div class={'flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-normal ' + (strategy === 'round_robin' ? 'border-accent/30 bg-accent-tint text-accent' : 'border-[var(--rule)] bg-surface-sunken text-muted')}>
    <span class="mt-px inline-flex shrink-0">
      {#if strategy === 'round_robin'}<RefreshCw size={12} />{:else}<ListOrdered size={12} />{/if}
    </span>
    <span>
      {tr(strategy === 'round_robin'
        ? 'Each request starts at the next enabled key, then falls back to the following keys.'
        : 'Every request starts with the first enabled key; the following keys are fallbacks.')}
    </span>
  </div>
</div>
