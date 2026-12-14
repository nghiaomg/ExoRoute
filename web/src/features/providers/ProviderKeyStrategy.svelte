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

<div class="detail-form-section provider-key-strategy">
  <div>
    <SelectOptions
     
      items={strategyOptions}
      value={strategy}
     
      onValueChange={(val) => {
        strategy = val === 'round_robin' ? 'round_robin' : 'priority';
      }}
    display={{ label: tr('Key rotation strategy'), disabled: disabled }} />
  </div>

  <div class="combo-strategy-callout" class:is-round-robin={strategy === 'round_robin'}>
    <span class="strategy-callout-icon">
      {#if strategy === 'round_robin'}<RefreshCw size={12} />{:else}<ListOrdered size={12} />{/if}
    </span>
    <span class="strategy-callout-text">
      {tr(strategy === 'round_robin'
        ? 'Each request starts at the next enabled key, then falls back to the following keys.'
        : 'Every request starts with the first enabled key; the following keys are fallbacks.')}
    </span>
  </div>
</div>

<style>
  .provider-key-strategy { gap: 10px; }
</style>
