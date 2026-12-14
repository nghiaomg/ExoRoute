<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { Activity, CircleCheck, CircleX, Clock3, RefreshCw } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { formatCostMicroUsd, formatCount, formatPercent, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayApiKeyStatistics } from '../../lib/types';
  import { createApiKeyUsageStore, USAGE_RANGES, USAGE_RANGE_KEYS } from './api-key-usage.store.svelte';
  import './api-key-usage.css';

  interface Props { apiKeyId: string; tr: Translate; locale: Locale }
  let { apiKeyId, tr, locale }: Props = $props();
  const RANGES: GatewayApiKeyStatistics['range'][] = USAGE_RANGES;
  const RANGE_KEYS: Record<GatewayApiKeyStatistics['range'], string> = USAGE_RANGE_KEYS;
  const store = createApiKeyUsageStore(() => tr, () => apiKeyId);
  onMount(() => store.mount());
</script>

<section class="usage-panel" aria-label={tr('API key usage')}>
  <div class="usage-heading">
    <h3>{tr('API key usage')}</h3>
    <div class="usage-controls">
      <div class="store.range-switch" role="group" aria-label={tr('Statistics time range')}>
        {#each RANGES as candidate (candidate)}
          <Button
            type="button"
            stateClasses={{ active: store.range === candidate }}
            aria-pressed={store.range === candidate}
            disabled={store.loading}
            onclick={() => void store.load(candidate)}
          >{tr(RANGE_KEYS[candidate])}</Button>
        {/each}
      </div>
      <Button
        class="usage-refresh"
        type="button"
        aria-label={tr('Refresh')}
        disabled={store.loading}
        onclick={() => void store.load(store.range)}
      >
        {#if store.loading}<span class="auth-bootstrap-spinner"></span>{:else}<RefreshCw size={13} />{/if}
      </Button>
    </div>
  </div>

  {#if store.loading && !store.statistics}
    <p class="usage-note" role="status">{tr('Loading statistics')}…</p>
  {:else if store.errorMessage && !store.statistics}
    <div class="usage-error" role="alert">
      <span>{store.errorMessage}</span>
      <Button class="usage-retry" type="button" onclick={() => void store.load(store.range)}>{tr('Retry')}</Button>
    </div>
  {:else if store.statistics}
    {#if !store.statistics.complete}
      <div class="usage-warning" role="status">
        <CircleX size={15} />
        <div>
          <strong>{tr('Statistics are incomplete')}</strong>
          <span>{tr('{count} telemetry events were dropped. Displayed totals and percentages use the events that were saved.', { count: formatCount(store.statistics.dropped_events, locale) })}</span>
        </div>
      </div>
    {/if}
    {#if !store.statistics.aggregation_current}
      <div class="usage-warning" role="status">
        <Clock3 size={15} />
        <div>
          <strong>{tr('Rolling totals are catching up')}</strong>
          <span>{tr('The background worker is expiring older minute buckets. Values can temporarily include older traffic.')}</span>
        </div>
      </div>
    {/if}

    <div class="usage-kpis">
      <article class="usage-kpi">
        <span>{tr('Total requests')}<Activity size={14} /></span>
        <strong class="numeric">{formatCount(store.statistics.total_requests, locale)}</strong>
        <small>{tr('Across the selected period')}</small>
      </article>
      <article class="usage-kpi">
        <span>{tr('Success rate')}<CircleCheck size={14} /></span>
        <strong class="numeric good">{formatPercent(store.statistics.success_rate, locale)}</strong>
        <small>{tr('{count} successful', { count: formatCount(store.statistics.successes, locale) })}</small>
      </article>
      <article class="usage-kpi">
        <span>{tr('Failed requests')}<CircleX size={14} /></span>
        <strong class="numeric" class:bad={store.statistics.failures > 0}>{formatCount(store.statistics.failures, locale)}</strong>
        <small>{tr('Final client request outcome')}</small>
      </article>
      <article class="usage-kpi">
        <span>{tr('Average latency')}<Clock3 size={14} /></span>
        <strong class="numeric">{formatCount(Math.round(store.statistics.average_latency_ms), locale)}<em>ms</em></strong>
        <small>{tr('End-to-end request duration')}</small>
      </article>
    </div>

    <div class="usage-tokens">
      <div><span>{tr('Input tokens')}</span><strong class="numeric">{formatCount(store.statistics.input_tokens, locale)}</strong></div>
      <div><span>{tr('Output tokens')}</span><strong class="numeric">{formatCount(store.statistics.output_tokens, locale)}</strong></div>
      <div><span>{tr('Cached tokens')}</span><strong class="numeric">{formatCount(store.statistics.cached_tokens, locale)}</strong></div>
      <div><span>{tr('Cache ratio')}</span><strong class="numeric">{formatPercent(store.statistics.cache_ratio, locale)}</strong></div>
      <div><span>{tr('Spend')}</span><strong class="numeric">{formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd)}</strong></div>
    </div>

    {#if store.modelRows.length}
      <div class="usage-models usage-models-card">
        <h4>{tr('Requests by model for this key')}</h4>
        <ul>
          {#each store.modelRows as row (row.id)}
            <li>
              <div class="usage-model-row">
                <span class="usage-model-name" title={row.label}>{row.label}</span>
                <span class="usage-model-count numeric">{formatCount(row.requests, locale)} <span class="model-share">({row.share.toFixed(1)}%)</span></span>
              </div>
              <div class="usage-model-track">
                <span style="width: {store.maxModelRequests > 0 ? Math.max(2, (row.requests / store.maxModelRequests) * 100) : 0}%"></span>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {:else}
      <p class="usage-note">{tr('No traffic for this API key in the selected period.')}</p>
    {/if}

    {#if store.errorMessage}
      <div class="usage-error" role="alert">
        <span>{store.errorMessage}</span>
        <Button class="usage-retry" type="button" onclick={() => void store.load(store.range)}>{tr('Retry')}</Button>
      </div>
    {/if}
  {/if}
</section>
