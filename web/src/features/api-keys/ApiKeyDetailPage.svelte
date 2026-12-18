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

<style>
  .key-detail-page { display: grid; gap: 10px; min-width: 0; }
  .back-link { display: inline-flex; align-items: center; gap: 6px; width: fit-content; color: var(--muted); font-size: 13px; text-decoration: none; }
  .back-link:hover { color: var(--ink); }
  .back-link .icon { width: 14px; height: 14px; }
  .detail-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 24px; }
  .detail-identity { display: grid; gap: 8px; min-width: 0; }
  .detail-title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.15; }
  .detail-status { display: inline-flex; align-items: center; gap: 6px; color: var(--chart-good); font-size: 13px; font-weight: 500; letter-spacing: 0; }
  .detail-status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .detail-status.paused { color: var(--muted); }
  .detail-id-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .detail-label { color: var(--muted); font-size: 13px; }
  .mono { padding: 3px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); font-family: var(--font-mono); font-size: 12px; overflow-wrap: anywhere; }
  .detail-meta { display: flex; flex-wrap: wrap; gap: 6px 24px; margin: 0; font-size: 13px; }
  .detail-meta div { display: flex; gap: 6px; }
  .detail-meta dt { color: var(--muted); }
  .detail-meta dd { margin: 0; font-weight: 500; }
  .detail-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .detail-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .detail-toolbar h2 { margin: 0; font-size: 15px; font-weight: 600; }
  .range-seg { display: inline-flex; overflow: hidden; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
  .range-seg button { height: 28px; padding: 0 10px; border: 0; background: none; color: var(--muted); font-size: 12px; cursor: pointer; transition: color 180ms ease, background-color 180ms ease; }
  .range-seg button:hover { color: var(--ink); }
  .range-seg button + button { border-inline-start: 1px solid var(--line); }
  .range-seg button[aria-pressed='true'] { background: var(--solid, var(--ink)); color: var(--solid-ink, var(--canvas)); }
  .range-seg button:disabled { cursor: default; opacity: 0.6; }
  .detail-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; margin: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 12px; background: var(--line); }
  @media (min-width: 720px) { .detail-metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  .detail-metrics > div { padding: 14px 16px; background: var(--surface); }
  .detail-metrics dt { color: var(--muted); font-size: 13px; }
  .detail-metrics dd { margin: 4px 0 0; font-size: 24px; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .detail-metrics dd small { margin-inline-start: 2px; color: var(--muted); font-size: 15px; font-weight: 500; letter-spacing: 0; }
  .detail-panels { display: grid; gap: 24px; }
  @media (min-width: 760px) { .detail-panels { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; } }
  .detail-panel { display: grid; gap: 10px; min-width: 0; }
  .detail-section-head h2 { margin: 0; font-size: 15px; font-weight: 600; }
  .detail-section-head p { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
  .detail-bar { display: flex; height: 8px; overflow: hidden; border-radius: 999px; background: var(--surface-sunken); }
  .detail-bar > span { height: 100%; transform-origin: left center; animation: grow 700ms cubic-bezier(0.2, 0.7, 0.2, 1) both; }
  @keyframes grow { from { transform: scaleX(0); } }
  .bar-ok, .bar-cache { background: var(--ink); }
  .bar-fail { background: var(--chart-critical); }
  .bar-fresh { background: var(--text-dim); }
  .detail-legend { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
  .detail-legend li { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto 48px; align-items: center; gap: 8px; }
  .swatch { display: block; width: 10px; height: 10px; border-radius: 3px; }
  .detail-legend .num { font-weight: 500; text-align: end; font-variant-numeric: tabular-nums; }
  .detail-legend .share { color: var(--muted); text-align: end; font-variant-numeric: tabular-nums; }
  .detail-stat-line { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; color: var(--muted); font-size: 13px; }
  .detail-stat-line strong { color: var(--ink); font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .detail-stat-line--top { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
  .detail-table-wrap { overflow-x: auto; }
  .detail-models table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .detail-models th, .detail-models td { padding: 8px 0; border-bottom: 1px solid var(--line); text-align: start; font-weight: 400; }
  .detail-models thead th { padding-top: 0; color: var(--muted); font-size: 12px; font-weight: 500; border-bottom-color: var(--ink); }
  .detail-models td.mono { padding: 8px 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: transparent; font-size: 13px; }
  .detail-models tfoot th, .detail-models tfoot td { border-bottom: 0; border-top: 1px solid var(--ink); font-weight: 600; }
  .detail-models .num { text-align: end; font-variant-numeric: tabular-nums; }
  .usage-note { margin: 0; color: var(--muted); font-size: 12px; }
  .detail-alert { border-radius: 10px; }
  @media (prefers-reduced-motion: reduce) { .detail-bar > span { animation: none; } }
</style>
