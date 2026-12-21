<script lang="ts">
  import type { GatewayCombo } from '../../lib/types';
  import type { Translate } from '../../lib/format';
  import type { CombosStore } from './combos.store.svelte';

  let { combo, store, tr }: { combo: GatewayCombo; store: CombosStore; tr: Translate } = $props();
  const providers = $derived(new Map(store.providerOptions.map((provider) => [provider.id, provider])));
  const combos = $derived(new Map(store.combos.map((item) => [item.id, item])));
</script>

<div class="chain">
  {#each combo.targets as target, index (index)}
    {@const provider = providers.get(target.provider_id)}
    {@const nested = target.combo_id ? combos.get(target.combo_id) : undefined}
    <div class="chain-item">
      <span class="chain-index">{index + 1}</span>
      <div class="chain-main">
        <span class="chain-provider">{target.combo_id ? tr('Combo target') : provider?.name ?? target.provider_id}</span>
        <span class="mono" title={nested?.name ?? (target.combo_id || target.model)}>{nested?.name ?? (target.combo_id || target.model)}</span>
        {#if combo.strategy === 'weighted' && !target.combo_id}
          <span class="chip weight-pill">{target.weight ?? 100}</span>
        {/if}
        {#if !target.enabled || provider?.enabled === false || nested?.enabled === false}
          <span class="badge badge--warn">{tr('Disabled')}</span>
        {/if}
      </div>
      <span class="small muted nowrap">P{target.priority}</span>
    </div>
  {/each}
</div>
