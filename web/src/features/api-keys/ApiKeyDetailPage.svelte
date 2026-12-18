<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { GatewayApiKey } from '../../lib/types';
  import { createApiKeyDetailStore, DETAIL_RANGES, DETAIL_RANGE_KEYS } from './api-key-detail.store.svelte';

  export interface ApiKeyDetailActions {
    onBack: () => void;
    onEdit: (key: GatewayApiKey) => void;
    onToggle: (key: GatewayApiKey) => void;
    onNavigate: (page: DashboardPageRoute) => void;
    onRetry: () => void;
  }

  interface Props {
    apiKey: GatewayApiKey | null;
    keyId: string;
    loading: boolean;
    error: string;
    tr: Translate;
    locale: Locale;
    actions: ApiKeyDetailActions;
  }

  let { apiKey, keyId, loading, error, tr, locale, actions }: Props = $props();

  const onBack = $derived(actions.onBack);
  const onEdit = $derived(actions.onEdit);
  const onToggle = $derived(actions.onToggle);
  const onNavigate = $derived(actions.onNavigate);
  const onRetry = $derived(actions.onRetry);
  const store = createApiKeyDetailStore(() => tr, { getApiKey: () => apiKey, getKeyId: () => keyId, getLocale: () => locale, onNavigate: (page) => onNavigate(page) });
  onMount(() => store.mount());
  onDestroy(() => store.dispose());

  const successCount = $derived(store.statistics?.successes ?? 0);
  const failureCount = $derived(store.statistics?.failures ?? 0);
  const outcomeTotal = $derived(successCount + failureCount);
  const successShare = $derived(outcomeTotal > 0 ? (successCount / outcomeTotal) * 100 : 0);
  const failureShare = $derived(outcomeTotal > 0 ? (failureCount / outcomeTotal) * 100 : 0);
  const cacheShare = $derived(Math.min(100, Math.max(0, (store.statistics?.cache_ratio ?? 0) * 100)));
  const cachedTokens = $derived(store.statistics?.cached_tokens ?? 0);
  const inputTokens = $derived(store.statistics?.input_tokens ?? 0);
  const freshTokens = $derived(Math.max(0, inputTokens - cachedTokens));
  const modelRows = $derived(store.statistics?.models.top ?? []);
  const otherModels = $derived(store.statistics?.models.others ?? 0);
</script>

<section class="key-detail-page" aria-labelledby="api-key-detail-title">
  <a class="back-link" href="/api-keys" onclick={(event) => { event.preventDefault(); onBack(); }}>
    <svg class="icon" aria-hidden="true"><use href="#i-arrow-left" /></svg>
    {tr('Back to API keys')}
  </a>

  <header class="detail-head">
    <div class="detail-identity">
      <h1 id="api-key-detail-title" class="detail-title">
        {apiKey?.name ?? keyId.slice(0, 12)}
        {#if apiKey}<span class="detail-status" class:paused={!apiKey.enabled}><i aria-hidden="true"></i>{apiKey.enabled ? tr('Active') : tr('Disabled')}</span>{/if}
      </h1>
      <div class="detail-id-row">
        <span class="detail-label">ID</span>
        <code class="mono">{keyId}</code>
        <Button class="mini-add" type="button" onclick={store.copyId}>{store.copiedId ? tr('Copied') : tr('Copy')}</Button>
      </div>
      {#if apiKey}
        <dl class="detail-meta">
          <div><dt>{tr('Created')}</dt><dd>{store.createdLabel}</dd></div>
          <div><dt>{tr('Last used')}</dt><dd>{store.lastUsedLabel}</dd></div>
          <div><dt>{tr('Access scope')}</dt><dd>{store.scopeLabel}</dd></div>
        </dl>
      {/if}
    </div>
    {#if apiKey}
      <div class="detail-actions">
        <Button class="page-action" type="button" onclick={() => onToggle(apiKey)}>{tr(apiKey.enabled ? 'Pause' : 'Resume')}</Button>
        <Button class="page-action" type="button" onclick={() => onEdit(apiKey)}>{tr('Edit scope')}</Button>
        <Button class="page-action primary" type="button" onclick={store.viewRequests}>{tr('View requests for this key')}</Button>
      </div>
    {/if}
  </header>

  {#if error}
    <div role="alert" class="detail-alert">
      <EmptyState icon="requests" title={error} description="" action={tr('Retry')} onclick={onRetry} />
    </div>
  {:else if loading && !apiKey}
    <p class="usage-note" role="status">{tr('Loading…')}</p>
  {:else if !apiKey}
    <div role="alert" class="detail-alert"><EmptyState icon="api-keys" title={tr('Unknown key')} description="" /></div>
  {:else}
    <div class="key-detail">
      <div class="detail-toolbar">
        <h2>{tr('API key usage')}</h2>
        <div class="range-seg" role="group" aria-label={tr('Statistics time range')}>
          {#each DETAIL_RANGES as candidate (candidate)}
            <button type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onclick={() => void store.load(candidate)}>{tr(DETAIL_RANGE_KEYS[candidate])}</button>
          {/each}
        </div>
      </div>

      {#if store.statsLoading && !store.statistics}
        <p class="usage-note" role="status">{tr('Loading statistics')}…</p>
      {:else if store.statsError && !store.statistics}
        <div role="alert" class="detail-alert"><EmptyState icon="requests" title={store.statsError} description="" action={tr('Retry')} onclick={() => void store.load(store.range)} /></div>
      {:else if store.statistics}
        <dl class="detail-metrics">
          <div><dt>{tr('Requests')}</dt><dd>{formatCount(store.statistics.total_requests, locale)}</dd></div>
          <div><dt>{tr('Success rate')}</dt><dd>{store.successRate}</dd></div>
          <div><dt>{tr('Average latency')}</dt><dd>{formatCount(Math.round(store.statistics.average_latency_ms), locale)}<small>ms</small></dd></div>
          <div><dt>{tr('Spend')}</dt><dd>{formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd)}</dd></div>
        </dl>

        <div class="detail-panels">
          <section class="detail-panel" aria-labelledby="detail-outcomes-title">
            <div class="detail-section-head">
              <h2 id="detail-outcomes-title">{tr('Request outcomes')}</h2>
              <p>{tr('Successful and final failed client requests in this range.')}</p>
            </div>
            <div class="detail-bar" role="img" aria-label={`${tr('Thành công')} ${successShare.toFixed(1)}%, ${tr('Thất bại')} ${failureShare.toFixed(1)}%`}>
              <span class="bar-ok" style={`width:${successShare}%`}></span>
              <span class="bar-fail" style={`width:${failureShare}%`}></span>
            </div>
            <ul class="detail-legend">
              <li><span class="swatch bar-ok"></span><span>{tr('Thành công')}</span><strong class="num">{formatCount(successCount, locale)}</strong><span class="share">{successShare.toFixed(1)}%</span></li>
              <li><span class="swatch bar-fail"></span><span>{tr('Thất bại')}</span><strong class="num">{formatCount(failureCount, locale)}</strong><span class="share">{failureShare.toFixed(1)}%</span></li>
            </ul>
          </section>

          <section class="detail-panel" aria-labelledby="detail-tokens-title">
            <div class="detail-section-head">
              <h2 id="detail-tokens-title">{tr('Token usage')}</h2>
              <p>{tr('Input, output and cached token volume.')}</p>
            </div>
            <div class="detail-stat-line"><span>{tr('Input tokens')}</span><strong>{formatCompactTokenTotal(inputTokens, locale)}</strong></div>
            <div class="detail-bar" role="img" aria-label={`${tr('Cached tokens')} ${cacheShare.toFixed(1)}%`}>
              <span class="bar-cache" style={`width:${cacheShare}%`}></span>
              <span class="bar-fresh" style={`width:${100 - cacheShare}%`}></span>
            </div>
            <ul class="detail-legend">
              <li><span class="swatch bar-cache"></span><span>{tr('Cached tokens')}</span><strong class="num">{formatCompactTokenTotal(cachedTokens, locale)}</strong><span class="share">{cacheShare.toFixed(1)}%</span></li>
              <li><span class="swatch bar-fresh"></span><span>{tr('Input tokens')}</span><strong class="num">{formatCompactTokenTotal(freshTokens, locale)}</strong><span class="share">{(100 - cacheShare).toFixed(1)}%</span></li>
            </ul>
            <p class="usage-note">{tr('Input and output token volume. Cached tokens are part of input.')}</p>
            <div class="detail-stat-line detail-stat-line--top"><span>{tr('Output tokens')}</span><strong>{formatCompactTokenTotal(store.statistics.output_tokens, locale)}</strong></div>
          </section>
        </div>

        <section class="detail-models" aria-labelledby="detail-models-title">
          <div class="detail-section-head">
            <h2 id="detail-models-title">{tr('Model distribution')}</h2>
            <p>{tr('Requests grouped by the model this key requested.')}</p>
          </div>
          <div class="detail-table-wrap">
            <table>
              <thead>
                <tr><th scope="col">{tr('Model')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col" class="num">{tr('Share')}</th></tr>
              </thead>
              <tbody>
                {#each modelRows as row (row.id)}
                  <tr><td class="mono">{row.label}</td><td class="num">{formatCount(row.requests, locale)}</td><td class="num">{row.percentage.toFixed(1)}%</td></tr>
                {/each}
                {#if otherModels > 0}
                  <tr><td class="mono">{tr('Others')}</td><td class="num">{formatCount(otherModels, locale)}</td><td class="num">{(otherModels / Math.max(1, store.statistics.total_requests) * 100).toFixed(1)}%</td></tr>
                {/if}
              </tbody>
              <tfoot>
                <tr><th scope="row">{tr('Total requests')}</th><td class="num">{formatCount(store.statistics.total_requests, locale)}</td><td class="num">100%</td></tr>
              </tfoot>
            </table>
          </div>
        </section>
      {/if}
    </div>
  {/if}
</section>

