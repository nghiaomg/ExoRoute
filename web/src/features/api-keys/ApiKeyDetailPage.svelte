<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, type Translate } from '../../lib/format';
  import { isoToLocalInput, microsToUsd } from '../../lib/api/api-keys';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { GatewayApiKey } from '../../lib/types';
  import { createApiKeyDetailStore, DETAIL_RANGES, DETAIL_RANGE_KEYS } from './api-key-detail.store.svelte';
  import './api-key-detail-v2.css';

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

  let formName = $state('');
  let formBudget = $state('');
  let formExpires = $state('');
  let formEnabled = $state(true);

  $effect(() => {
    if (!apiKey) return;
    formName = apiKey.name;
    formBudget = microsToUsd(apiKey.max_cost_micro_usd);
    formExpires = isoToLocalInput(apiKey.expires_at);
    formEnabled = apiKey.enabled;
  });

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
  const totalTokens = $derived(store.statistics ? store.statistics.input_tokens + store.statistics.output_tokens + store.statistics.cached_tokens : 0);
  const dirty = $derived(Boolean(apiKey) && (formName !== apiKey!.name || formBudget !== microsToUsd(apiKey!.max_cost_micro_usd) || formExpires !== isoToLocalInput(apiKey!.expires_at) || formEnabled !== apiKey!.enabled));
  const budgetPct = $derived(apiKey?.max_cost_micro_usd ? Math.min(100, Math.round(((apiKey.spent_cost_micro_usd ?? 0) / apiKey.max_cost_micro_usd) * 100)) : 0);

  function resetForm(): void {
    if (!apiKey) return;
    formName = apiKey.name;
    formBudget = microsToUsd(apiKey.max_cost_micro_usd);
    formExpires = isoToLocalInput(apiKey.expires_at);
    formEnabled = apiKey.enabled;
  }
  function saveForm(): void {
    void store.saveLimits({ name: formName, enabled: formEnabled, budgetUsd: formBudget, expiresAt: formExpires });
  }
  function latencyLabel(ms: number | null | undefined): string {
    return ms == null ? '—' : ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : `${formatCount(ms, locale)} ms`;
  }
</script>

<section class="key-detail-page api-key-detail" aria-labelledby="api-key-detail-title">
  <nav class="crumbs" aria-label={tr('API keys')}><button type="button" class="text-link" onclick={onBack}>{tr('API keys')}</button><span>/</span><strong>{apiKey?.name ?? keyId.slice(0, 12)}</strong></nav>

  {#if error}
    <div role="alert" class="detail-alert"><EmptyState icon="requests" title={error} description="" action={tr('Retry')} onclick={onRetry} /></div>
  {:else if loading && !apiKey}
    <p class="usage-note" role="status">{tr('Loading…')}</p>
  {:else if !apiKey}
    <div role="alert" class="detail-alert"><EmptyState icon="api-keys" title={tr('Unknown key')} description="" /></div>
  {:else}
    <div class="stack" style="gap:18px">
      <div class="page-head">
        <div>
          <div class="detail-title">
            <h1 id="api-key-detail-title">{apiKey.name}</h1>
            <span class="badge {apiKey.enabled ? 'badge--ok' : 'badge--off'}">{apiKey.enabled ? tr('Active') : tr('Disabled')}</span>
            <span class="chip mono">{keyId.slice(0, 12)}…</span>
          </div>
          <p class="detail-sub">{store.createdLabel} · {store.lastUsedLabel}</p>
        </div>
        <div class="actions">
          <Button class="page-action" type="button" onclick={store.copyPrefix}>{store.copiedId ? tr('Copied') : tr('Copy prefix')}</Button>
          <Button class="page-action" type="button" onclick={store.exportJson}>{tr('Export JSON')}</Button>
          <Button class="page-action" type="button" onclick={() => onEdit(apiKey)}>{tr('Edit scope')}</Button>
          <Button class="page-action primary" type="button" onclick={store.viewRequests}>{tr('View requests for this key')}</Button>
          <Button class="page-action" type="button" onclick={() => onToggle(apiKey)}>{tr(apiKey.enabled ? 'Disable key' : 'Enable key')}</Button>
        </div>
      </div>

      <dl class="metrics kpi-row">
        <div class="kpi-card"><dt class="kpi-label">{tr('Requests')}</dt><dd class="kpi-val">{store.statistics ? formatCount(store.statistics.total_requests, locale) : '—'}</dd><p class="kpi-sub">{formatCount(failureCount, locale)} {tr('Failed')} · {store.successRate} {tr('Success rate')}</p></div>
        <div class="kpi-card"><dt class="kpi-label">{tr('Tokens')}</dt><dd class="kpi-val">{formatCompactTokenTotal(totalTokens, locale)}</dd><p class="kpi-sub">{formatCompactTokenTotal(cachedTokens, locale)} {tr('Cached tokens')}</p></div>
        <div class="kpi-card"><dt class="kpi-label">{tr('Average latency')}</dt><dd class="kpi-val">{store.statistics ? formatCount(Math.round(store.statistics.average_latency_ms), locale) : '—'}<small>ms</small></dd><p class="kpi-sub">{tr('Rate limit')} · {tr('Limits')}</p></div>
        <div class="kpi-card"><dt class="kpi-label">{tr('Spend')}</dt><dd class="kpi-val">{store.statistics ? formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd, locale) : '—'}</dd><p class="kpi-sub">{apiKey.max_cost_micro_usd ? `${budgetPct}% · ${formatCostMicroUsd(apiKey.max_cost_micro_usd, locale)}` : tr('Enabled')}</p></div>
      </dl>

      <div class="detail-grid">
        <div class="stack" style="gap:18px;min-width:0">
          <section class="panel">
            <div class="sec-head"><div><h2>{tr('Usage')}</h2><p>{tr('API key usage')}</p></div><div class="seg" role="group" aria-label={tr('Statistics time range')}>{#each DETAIL_RANGES as candidate (candidate)}<button type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onclick={() => void store.load(candidate)}>{tr(DETAIL_RANGE_KEYS[candidate])}</button>{/each}</div></div>
            {#if store.dailyBars.length}
              <div class="bars chart-bars" role="img" aria-label={tr('API key usage')}>{#each store.dailyBars as bar (bar.id)}<span style={`--h:${bar.percent}%;--i:${bar.index}`} title={bar.label}></span>{/each}</div>
              <div class="axis">{#each store.dailyBars.filter((_, index) => index % Math.max(1, Math.floor(store.dailyBars.length / 4)) === 0) as bar (bar.id)}<span>{bar.label}</span>{/each}</div>
              <div class="chart-summary"><span>{tr('Requests')}: <strong>{formatCount(store.statistics?.total_requests ?? 0, locale)}</strong></span><span>{tr('Failed')}: <strong>{formatCount(failureCount, locale)}</strong></span></div>
            {:else if store.statsLoading}<p class="usage-note" role="status">{tr('Loading statistics')}…</p>
            {:else}<p class="usage-note">{tr('No requests recorded yet')}</p>{/if}
          </section>

          {#if store.statsError && !store.statistics}
            <div role="alert" class="detail-alert"><EmptyState icon="requests" title={store.statsError} description="" action={tr('Retry')} onclick={() => void store.load(store.range)} /></div>
          {:else if store.statistics}
            <section class="detail-panel panel" aria-labelledby="detail-outcomes-title">
              <div class="sec-head"><div><h2 id="detail-outcomes-title">{tr('Request outcomes')}</h2><p>{tr('Successful and final failed client requests in this range.')}</p></div></div>
              <div class="detail-bar" role="img" aria-label={`${tr('Active')} ${successShare.toFixed(1)}%, ${tr('Failed')} ${failureShare.toFixed(1)}%`}><span class="bar-ok" style={`width:${successShare}%`}></span><span class="bar-fail" style={`width:${failureShare}%`}></span></div>
              <ul class="detail-legend"><li><span class="swatch bar-ok"></span><span>{tr('Success')}</span><strong class="num">{formatCount(successCount, locale)}</strong><span class="share">{successShare.toFixed(1)}%</span></li><li><span class="swatch bar-fail"></span><span>{tr('Failed')}</span><strong class="num">{formatCount(failureCount, locale)}</strong><span class="share">{failureShare.toFixed(1)}%</span></li></ul>
            </section>

            <section class="detail-panel panel" aria-labelledby="detail-tokens-title">
              <div class="sec-head"><div><h2 id="detail-tokens-title">{tr('Token usage')}</h2><p>{tr('Input, output and cached token volume.')}</p></div></div>
              <div class="detail-stat-line"><span>{tr('Input tokens')}</span><strong>{formatCompactTokenTotal(inputTokens, locale)}</strong></div>
              <div class="detail-bar" role="img" aria-label={`${tr('Cached tokens')} ${cacheShare.toFixed(1)}%`}><span class="bar-cache" style={`width:${cacheShare}%`}></span><span class="bar-fresh" style={`width:${100 - cacheShare}%`}></span></div>
              <ul class="detail-legend"><li><span class="swatch bar-cache"></span><span>{tr('Cached tokens')}</span><strong class="num">{formatCompactTokenTotal(cachedTokens, locale)}</strong><span class="share">{cacheShare.toFixed(1)}%</span></li><li><span class="swatch bar-fresh"></span><span>{tr('Input tokens')}</span><strong class="num">{formatCompactTokenTotal(freshTokens, locale)}</strong><span class="share">{(100 - cacheShare).toFixed(1)}%</span></li></ul>
              <p class="usage-note">{tr('Input and output token volume. Cached tokens are part of input.')}</p>
              <div class="detail-stat-line detail-stat-line--top"><span>{tr('Output tokens')}</span><strong>{formatCompactTokenTotal(store.statistics.output_tokens, locale)}</strong></div>
            </section>

            <section class="detail-models panel" aria-labelledby="detail-models-title">
              <div class="sec-head"><div><h2 id="detail-models-title">{tr('Model distribution')}</h2><p>{tr('Requests grouped by the model this key requested.')}</p></div></div>
              <div class="detail-table-wrap"><table><thead><tr><th scope="col">{tr('Model')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col" class="num">{tr('Share')}</th></tr></thead><tbody>
                {#each modelRows as row (row.id)}<tr><td class="mono">{row.label}</td><td class="num">{formatCount(row.requests, locale)}</td><td class="num">{row.percentage.toFixed(1)}%</td></tr>{/each}
                {#if otherModels > 0}<tr><td class="mono">{tr('Others')}</td><td class="num">{formatCount(otherModels, locale)}</td><td class="num">{(otherModels / Math.max(1, store.statistics.total_requests) * 100).toFixed(1)}%</td></tr>{/if}
              </tbody><tfoot><tr><th scope="row">{tr('Total requests')}</th><td class="num">{formatCount(store.statistics.total_requests, locale)}</td><td class="num">100%</td></tr></tfoot></table></div>
            </section>
          {/if}

          <section class="panel" aria-labelledby="detail-recent-title">
            <div class="sec-head"><div><h2 id="detail-recent-title">{tr('Recent requests')}</h2><p>{tr('Latest gateway traffic.')}</p></div><button class="text-link" type="button" onclick={store.viewRequests}>{tr('View all')}</button></div>
            <div class="table-wrap"><table><thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col" class="num">{tr('Latency')}</th></tr></thead><tbody>
              {#each store.recent.slice(0, 8) as row, index (`${row.id ?? row.request_id ?? index}:${row.created_at}`)}<tr><td class="mono">{row.created_at.slice(11, 19)}</td><td><span class="code {row.status && row.status < 300 ? 'code--ok' : 'code--fail'}">{row.status ?? '—'}</span></td><td class="num">{latencyLabel(row.duration_ms)}</td></tr>{/each}
            </tbody></table></div>
          </section>
        </div>

        <div class="stack" style="gap:18px;min-width:0">
          <section class="panel" aria-labelledby="detail-scope-title">
            <div class="sec-head"><div><h2 id="detail-scope-title">{tr('Access scope')}</h2><p>{tr('Restricted models')}</p></div></div>
            <dl class="kv"><div><dt>{tr('Created')}</dt><dd>{store.createdLabel}</dd></div><div><dt>{tr('Last used')}</dt><dd>{store.lastUsedLabel}</dd></div><div><dt>{tr('Access scope')}</dt><dd>{store.scopeLabel}</dd></div></dl>
            <h3 class="field-label mb-8">{tr('Providers')}</h3><div class="scope-summary mb-12">{#each apiKey.allowed_provider_ids ?? [] as provider (provider)}<span class="chip mono">{provider}</span>{/each}{#if !apiKey.allowed_provider_ids?.length}<span class="chip">{tr('All providers')}</span>{/if}</div>
            <h3 class="field-label mb-8">{tr('Model')}</h3><div class="scope-summary">{#each apiKey.allowed_models ?? [] as model (model)}<span class="chip mono">{model}</span>{/each}{#if !apiKey.allowed_models?.length}<span class="chip">{tr('All models')}</span>{/if}</div>
          </section>

          <section class="panel" aria-labelledby="detail-limits-title">
            <div class="sec-head"><div><h2 id="detail-limits-title">{tr('Limits')}</h2><p>{tr('Settings')}</p></div>{#if dirty}<span class="badge badge--warn">{tr('Unsaved changes')}</span>{/if}</div>
            <form class="limit-form" onsubmit={(event) => { event.preventDefault(); saveForm(); }}>
              <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" required maxlength="60" bind:value={formName} /></label>
              <label class="field"><span>{tr('Details')}</span><textarea class="input" rows="2" readonly>{store.scopeLabel}</textarea></label>
              <div class="field-row"><label class="field"><span>{tr('Rate limit')}</span><input class="input" type="number" min="1" max="10000" value="60" readonly /></label><label class="field"><span>{tr('Cost')} · {tr('Monthly')}</span><input class="input" type="number" min="0" step="0.01" placeholder={tr('No limit')} bind:value={formBudget} /></label></div>
              <label class="field"><span>{tr('Expires')}</span><input class="input" type="datetime-local" bind:value={formExpires} /></label>
              <label class="check"><input type="checkbox" bind:checked={formEnabled} /><span>{tr('Key enabled')}</span></label>
              <div class="row row--wrap gap-8"><button class="btn btn--solid" type="submit">{tr('Save changes')}</button><button class="btn" type="button" onclick={resetForm}>{tr('Discard changes')}</button></div>
            </form>
          </section>
        </div>
      </div>
    </div>
  {/if}
</section>
