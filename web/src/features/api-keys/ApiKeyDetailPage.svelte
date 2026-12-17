<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import StatsCard from '../../components/ui/StatsCard.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, formatPercent, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { GatewayApiKey, GatewayApiKeyStatistics } from '../../lib/types';
  import ApiKeyDonutChart from './ApiKeyDonutChart.svelte';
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
  type Range = GatewayApiKeyStatistics['range'];
  const RANGES: Range[] = DETAIL_RANGES;
  const RANGE_KEYS: Record<Range, string> = DETAIL_RANGE_KEYS;
  const store = createApiKeyDetailStore(() => tr, { getApiKey: () => apiKey, getKeyId: () => keyId, getLocale: () => locale, onNavigate: (page) => onNavigate(page) });
  onMount(() => store.mount());
  onDestroy(() => store.dispose());
</script>

<section class="key-detail-page" aria-labelledby="api-key-detail-title">
  <div class="page-heading key-detail-heading">
    <div class="heading-copy">
      <h1 id="api-key-detail-title">{tr('Key details')} · <span class="detail-name">{apiKey?.name ?? keyId.slice(0, 12)}</span></h1>
      <p>{tr('API key ID')}: <code class="inline-id">{keyId.slice(0, 12)}…</code></p>
    </div>
    <div class="heading-actions">
      <Button class="action-button" type="button" onclick={onBack}><span class="button-icon"><svg class="icon"><use href="#i-arrow-left" /></svg></span><span class="button-label">{tr('Back to API keys')}</span></Button>
      {#if apiKey}
        <Button class="action-button" type="button" onclick={() => onToggle(apiKey)}><span class="button-icon"><svg class="icon"><use href={apiKey.enabled ? '#i-stop' : '#i-play'} /></svg></span><span class="button-label">{tr(apiKey.enabled ? 'Pause' : 'Resume')}</span></Button>
        <Button class="action-button" type="button" onclick={() => onEdit(apiKey)}><span class="button-icon"><svg class="icon"><use href="#i-edit" /></svg></span><span class="button-label">{tr('Edit scope')}</span></Button>
        <Button class="action-button primary" type="button" onclick={store.viewRequests}><span class="button-label">{tr('View requests for this key')} →</span></Button>
      {/if}
    </div>
  </div>

  <div class="page-surface key-detail">
    {#if error}
      <div role="alert"><EmptyState icon="requests" title={error} description="" action={tr('Retry')} onclick={onRetry} /></div>
    {:else if loading && !apiKey}
      <p class="usage-note" role="status">{tr('Loading…')}</p>
    {:else if !apiKey}
      <div role="alert"><EmptyState icon="api-keys" title={tr('Unknown key')} description="" /></div>
    {:else}
      {#if apiKey.scope_valid === false}<p class="key-alert" role="alert">{tr('The stored access scope is invalid, so every request with this key is rejected. Save a scope to repair it.')}</p>{/if}

      <section class="summary-card" aria-label={tr('Key details')}>
        <div class="summary-grid">
          <div class="summary-field"><span>{tr('Status')}</span><strong><span class="status-pill" class:paused={!apiKey.enabled}><i></i>{apiKey.enabled ? tr('Active') : tr('Disabled')}</span></strong></div>
          <div class="summary-field"><span>{tr('Requests')}</span><strong class="numeric">{store.statistics ? formatCount(store.statistics.total_requests, locale) : '—'}</strong></div>
          <div class="summary-field"><span>{tr('Created')}</span><strong title={apiKey.created_at}>{store.createdLabel}</strong></div>
          <div class="summary-field"><span>{tr('Last used')}</span><strong title={apiKey.last_used_at ?? ''}>{store.lastUsedLabel}</strong></div>
        </div>
        <div class="summary-strip">
          <div class="id-cluster"><span class="strip-label">{tr('API key ID')}</span><code title={apiKey.id}>{apiKey.id}</code><Button class="mini-add" type="button" onclick={store.copyId}>{store.copiedId ? tr('Copied') : tr('Copy')}</Button></div>
          <div class="scope-cluster"><span class="strip-label">{tr('Access scope')}</span><span class="scope-badge">{store.scopeLabel}</span><Button class="mini-add" type="button" onclick={() => onEdit(apiKey)}>{tr('Edit')}</Button></div>
        </div>
      </section>

      <section class="telemetry-head" aria-label={tr('Statistics time range')}>
        <div><h2>{tr('API key usage')}</h2><p>{tr('Traffic for {name} in the selected period.', { name: apiKey.name })}</p></div>
        <div class="range-switch" role="group" aria-label={tr('Statistics time range')}>
          {#each RANGES as candidate (candidate)}
            <button type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onclick={() => void store.load(candidate)}>{tr(RANGE_KEYS[candidate])}</button>
          {/each}
        </div>
      </section>

      {#if store.statsLoading && !store.statistics}
        <p class="usage-note" role="status">{tr('Loading statistics')}…</p>
      {:else if store.statsError && !store.statistics}
        <div role="alert"><EmptyState icon="requests" title={store.statsError} description="" action={tr('Retry')} onclick={() => void store.load(store.range)} /></div>
      {:else if store.statistics}
        <section class="telemetry-strip" aria-label={tr('Traffic summary')}>
          <div><span>{tr('Total requests')}</span><strong class="numeric">{formatCount(store.statistics.total_requests, locale)}</strong></div>
          <div><span>{tr('Success rate')}</span><strong class="numeric">{store.successRate}</strong></div>
          <div><span>{tr('Failed requests')}</span><strong class="numeric">{formatCount(store.statistics.failures, locale)}</strong></div>
          <div><span>{tr('Average latency')}</span><strong class="numeric">{formatCount(Math.round(store.statistics.average_latency_ms), locale)}ms</strong></div>
          <div><span>{tr('Spend')}</span><strong class="numeric">{formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd)}</strong></div>
          <div><span>{tr('Cache ratio')}</span><strong class="numeric">{formatPercent(store.statistics.cache_ratio, locale)}</strong></div>
        </section>

        <div class="donut-grid">
          <ApiKeyDonutChart title={tr('Request outcomes')} slices={store.outcomeSlices} {tr} {locale} centerValue={store.successRate} centerLabel={tr('Success rate')} description={tr('Successful and final failed client requests in this range.')} />
          <ApiKeyDonutChart title={tr('Token mix')} slices={store.tokenSlices} {tr} {locale} centerValue={formatCompactTokenTotal(store.totalTokens, locale)} centerLabel={tr('Tokens')} description={tr('Input, output and cached token volume.')} />
          <ApiKeyDonutChart title={tr('Model distribution')} slices={store.modelSlices} {tr} {locale} centerValue={formatCount(store.statistics.total_requests, locale)} centerLabel={tr('Requests')} description={tr('Requests grouped by the model this key requested.')} />
        </div>

        <section class="stats-grid" aria-label={tr('Token usage')}>
          <StatsCard eyebrow={tr('Token usage')} value={formatCompactTokenTotal(store.totalTokens, locale)} title={tr('Token usage')} accent="violet" icon="i-cpu" sparkline={store.statistics?.series.points.map((point) => point.requests)} sparklineLabel={tr('Token usage')} />
          <StatsCard eyebrow={tr('Token usage')} value={formatCompactTokenTotal(store.statistics.input_tokens, locale)} title={tr('Input tokens')} accent="blue" icon="i-download" />
          <StatsCard eyebrow={tr('Token usage')} value={formatCompactTokenTotal(store.statistics.output_tokens, locale)} title={tr('Output tokens')} accent="green" icon="i-send" />
          <StatsCard eyebrow={tr('Token usage')} value={formatCompactTokenTotal(store.statistics.cached_tokens, locale)} title={tr('Cached tokens')} accent="purple" icon="i-database" />
        </section>

        <div class="detail-panels">
          <section class="detail-panel" aria-labelledby="activity-heatmap-title">
            <div class="panel-head">
              <div><h3 id="activity-heatmap-title">{tr('Activity heatmap')}</h3><p>{tr('Request volume across the selected period')}</p></div>
              <span class="panel-total numeric tabular-nums">{formatCount(store.statistics.total_requests, locale)}</span>
            </div>
            {#if store.activityCells.length}
              <ul class="heatmap" role="list" aria-label={tr('Activity heatmap')}>
                {#each store.activityCells as cell, cellIndex (cell.id)}
                  <li><button type="button" class="heat-cell level-{cell.level}" tabindex={cellIndex === 0 ? 0 : -1} aria-label={`${cell.label}: ${formatCount(cell.requests, locale)}`} title={`${cell.label}: ${formatCount(cell.requests, locale)}`}></button></li>
                {/each}
              </ul>
              <div class="heatmap-legend"><span>{tr('Low')}</span><i class="heat-cell level-0"></i><i class="heat-cell level-1"></i><i class="heat-cell level-2"></i><i class="heat-cell level-3"></i><i class="heat-cell level-4"></i><span>{tr('High')}</span></div>
            {:else}<p class="usage-note">{tr('No traffic for this API key in the selected period.')}</p>{/if}
          </section>

          <section class="detail-panel" aria-labelledby="usage-ranking-title">
            <div class="panel-head">
              <div><h3 id="usage-ranking-title">{tr('Usage ranking')}</h3><p>{tr('Top consumers for this API key')}</p></div>
              <div class="view-switch" role="group" aria-label={tr('Usage ranking')}>
                <button type="button" aria-pressed={store.rankingMode === 'model'} onclick={() => (store.rankingMode = 'model')}>{tr('By model')}</button>
                <button type="button" aria-pressed={store.rankingMode === 'provider'} onclick={() => (store.rankingMode = 'provider')}>{tr('By provider')}</button>
              </div>
            </div>
            {#if store.rankingRows.length}
              <ol class="ranking-list">
                {#each store.rankingRows as row, i (row.id)}
                  <li>
                    <span class="rank-index numeric">{String(i + 1).padStart(2, '0')}</span>
                    <span class="rank-label" title={row.label}>{row.label}</span>
                    <span class="rank-track"><i style={`width:${row.share}%`}></i></span>
                    <strong class="numeric">{formatCount(row.requests, locale)}</strong>
                  </li>
                {/each}
              </ol>
            {:else}<p class="usage-note">{tr('No ranking data for the selected period.')}</p>{/if}
          </section>
        </div>

        {#if !store.statistics.complete}
          <p class="key-alert" role="status">{tr('{count} telemetry events were dropped. Displayed totals and percentages use the events that were saved.', { count: formatCount(store.statistics.dropped_events, locale) })}</p>
        {/if}
        {#if store.statsError}
          <p class="key-alert" role="alert">{store.statsError}</p>
        {/if}
      {/if}
    {/if}
  </div>
</section>

<style>
  .key-detail-heading h1 { display:flex; flex-wrap:wrap; align-items:center; gap: 6px; }
  .detail-name { color:var(--accent); }
  .inline-id { font-family:var(--font-mono); font-size: 12px; color:var(--muted); }
  .status-pill { display:inline-flex; align-items:center; gap: 4px; padding: 3px 8px; border:1px solid var(--chart-good); border-radius:999px; background:color-mix(in srgb, var(--chart-good) 10%, var(--surface)); color:var(--chart-good); font-size: 11px; font-weight:600; }
  .status-pill i { width:6px; height:6px; border-radius:50%; background:currentColor; }
  .status-pill.paused { border-color:var(--line); background:var(--surface-sunken); color:var(--muted); }
  .key-detail { display:grid; gap: 10px; }
  .key-alert { margin: 0; padding: 8px 8px; color:var(--accent-strong); border:1px solid var(--line); border-radius:9px; background:var(--surface-sunken); font-size: 12px; line-height:1.45; }
  .summary-card { min-width:0; padding: 14px; border:1px solid var(--line); border-radius:16px; background:var(--surface); }
  .summary-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 12px; }
  @media (min-width:640px){ .summary-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } }
  .summary-field { display:grid; gap: 4px; min-width:0; }
  .summary-field > span { color:var(--muted); font-size: 11px; }
  .summary-field strong { overflow:hidden; color:var(--ink); font-size: 13px; font-weight:600; text-overflow:ellipsis; white-space:nowrap; }
  .numeric { font-variant-numeric:tabular-nums; }
  .summary-strip { display:flex; flex-direction:column; gap: 8px; margin-top: 12px; padding-top: 12px; border-top:1px solid var(--line); }
  @media (min-width:640px){ .summary-strip { flex-direction:row; align-items:center; justify-content:space-between; } }
  .id-cluster, .scope-cluster { display:flex; flex-wrap:wrap; align-items:center; gap: 6px; min-width:0; }
  .strip-label { color:var(--muted); font-size: 11px; }
  .id-cluster code { padding: 4px 8px; border:1px solid var(--line); border-radius:8px; background:var(--surface-sunken); color:var(--ink); font-family:var(--font-mono); font-size: 11px; overflow-wrap:anywhere; }
  .scope-badge { padding: 3px 8px; border:1px solid var(--line); border-radius:999px; background:var(--surface-sunken); color:var(--ink); font-size: 11px; }
  .telemetry-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap: 8px; }
  .telemetry-head h2 { margin: 0; color:var(--ink); font:650 14px var(--font-sans); }
  .telemetry-head p { margin: 3px 0 0; color:var(--muted); font-size: 11px; }
  .range-switch { display:inline-flex; gap: 2px; padding: 3px; border:1px solid var(--line); border-radius:9px; background:var(--surface-sunken); }
  .usage-note { margin: 0; color:var(--muted); font-size: 12px; }
  .telemetry-strip { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 6px; }
  @media (min-width:900px){ .telemetry-strip { grid-template-columns:repeat(6,minmax(0,1fr)); } }
  .telemetry-strip > div { display:grid; gap: 3px; min-width:0; padding: 8px 8px; border:1px solid var(--line); border-radius:11px; background:var(--surface); }
  .telemetry-strip span { color:var(--muted); font-size: 11px; }
  .telemetry-strip strong { overflow:hidden; color:var(--ink); font-size: 13px; text-overflow:ellipsis; white-space:nowrap; }
  .donut-grid { display:grid; grid-template-columns:1fr; gap: 8px; }
  @media (min-width:1100px){ .donut-grid { grid-template-columns:repeat(3,minmax(0,1fr)); } }
  .stats-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 8px; }
  @media (min-width:1050px){ .stats-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } }
  .detail-panels { display:grid; grid-template-columns:1fr; gap: 8px; }
  @media (min-width:1050px){ .detail-panels { grid-template-columns:minmax(0,1.1fr) minmax(0,1fr); } }
  .detail-panel { display:grid; gap: 8px; min-width:0; padding: 12px; border:1px solid var(--line); border-radius:14px; background:var(--surface); }
  .panel-head { display:flex; align-items:flex-start; justify-content:space-between; gap: 8px; }
  .panel-head h3 { margin: 0; color:var(--ink); font:650 13px var(--font-sans); }
  .panel-head p { margin: 4px 0 0; color:var(--muted); font-size: 11px; }
  .panel-total { color:var(--ink); font-size: 13px; font-weight:700; }
  .view-switch { display:flex; gap: 4px; padding: 3px; border:1px solid var(--line); border-radius:9px; background:var(--surface-sunken); }
  .view-switch button { border:0; border-radius:6px; padding: 4px 8px; background:transparent; color:var(--muted); font-size: 11px; cursor:pointer; }
  .view-switch button[aria-pressed='true'] { color:var(--brand-on-gradient,#fff); background:var(--brand-gradient); }
  .heatmap { display:flex; flex-wrap:wrap; gap: 4px; }
  .heat-cell { display:block; border:0; padding: 0; cursor:default; width:17px; height:17px; border-radius:4px; background:var(--surface-sunken); border:1px solid var(--line); }
  .heat-cell.level-1 { background:color-mix(in srgb, var(--accent) 22%, var(--surface)); border-color:color-mix(in srgb, var(--accent) 35%, var(--line)); }
  .heat-cell.level-2 { background:color-mix(in srgb, var(--accent) 45%, var(--surface)); border-color:color-mix(in srgb, var(--accent) 55%, var(--line)); }
  .heat-cell.level-3 { background:color-mix(in srgb, var(--accent) 70%, var(--surface)); border-color:var(--accent); }
  .heat-cell.level-4 { background:var(--accent-strong); border-color:var(--accent-strong); }
  .heatmap-legend { display:flex; align-items:center; gap: 4px; color:var(--muted); font-size: 11px; }
  .heatmap-legend i { width:10px; height:10px; border-radius:2px; }
  .ranking-list { display:grid; gap: 6px; margin: 0; padding: 0; list-style:none; }
  .ranking-list li { display:grid; grid-template-columns:22px minmax(70px,1fr) minmax(60px,1.2fr) auto; align-items:center; gap: 6px; color:var(--ink); font-size: 11px; }
  .rank-index { color:var(--muted); font-size: 11px; }
  .rank-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .rank-track { height:6px; border-radius:999px; background:var(--surface-sunken); overflow:hidden; }
  .rank-track i { display:block; height:100%; border-radius:999px; background:var(--accent); }
  .ranking-list strong { font-weight:650; }
</style>
