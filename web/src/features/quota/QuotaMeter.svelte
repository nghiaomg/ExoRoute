<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { ProviderUsageQuota } from '../../lib/types';
  import type { QuotaStore } from './quota.store.svelte';

  let { quota, store, tr }: { quota: ProviderUsageQuota; store: QuotaStore; tr: Translate } = $props();
  const remaining = $derived(store.remainingPercent(quota.used_percent));
  const reset = $derived(store.resetLabel(quota));
</script>

<div class="quota-meter-row">
  <div class="quota-meter-copy">
    <strong>{quota.label}</strong>
    <span>{store.quotaValue(quota)}</span>
  </div>
  {#if !quota.uncapped}
    <div class="progress" role="progressbar"
      aria-label={quota.label}
      aria-valuetext={tr('{percent}% remaining', { percent: remaining })}
      aria-valuenow={remaining} aria-valuemin="0" aria-valuemax="100">
      <i style={store.quotaBarStyle(quota.used_percent)}></i>
    </div>
  {/if}
  {#if reset}<span class="quota-reset">{reset}</span>{/if}
</div>
