<script lang="ts">
  import { Copy, Download, Pencil, List, Power } from '@lucide/svelte';
  import Button from '../../components/ui/Button.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCompactTokenTotal, formatCostMicroUsd, type Translate } from '../../lib/format';
  import { isoToLocalInput, microsToUsd } from '../../lib/api/api-keys';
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

<section class="api-key-detail grid min-w-0 gap-[18px]" aria-labelledby="api-key-detail-title">
  <nav class="flex flex-wrap items-center gap-1.5 text-xs text-muted" aria-label={tr('API keys')}><button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-xs text-inherit underline-offset-[3px] hover:underline" onclick={onBack}>{tr('API keys')}</button><span>/</span><strong class="text-ink">{apiKey?.name ?? keyId.slice(0, 12)}</strong></nav>

  {#if error}
    <div role="alert" class="rounded-xl border border-fail/30 bg-fail/10 p-3"><EmptyState icon="requests" title={error} description="" action={tr('Retry')} onclick={onRetry} /></div>
  {:else if loading && !apiKey}
    <p class="text-xs text-muted" role="status">{tr('Loading…')}</p>
  {:else if !apiKey}
    <div role="alert" class="rounded-xl border border-[var(--rule)] bg-surface-sunken p-3"><EmptyState icon="api-keys" title={tr('Unknown key')} description="" /></div>
  {:else}
    <div class="grid gap-[18px]">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2.5">
            <h1 id="api-key-detail-title" class="m-0 text-[26px] font-semibold tracking-[-0.02em]">{apiKey.name}</h1>
            <span class={'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ' + (apiKey.enabled ? 'border-ok/30 bg-ok/10 text-ok' : 'border-[var(--rule)] bg-surface-sunken text-muted')}>{apiKey.enabled ? tr('Active') : tr('Disabled')}</span>
            <span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted">{keyId.slice(0, 12)}…</span>
          </div>
          <p class="mt-1.5 text-[13px] text-muted">{store.createdLabel} · {store.lastUsedLabel}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button class="btn btn--icon" type="button" aria-label={store.copiedId ? tr('Copied') : tr('Copy prefix')} title={store.copiedId ? tr('Copied') : tr('Copy prefix')} onclick={store.copyPrefix}><Copy size={16} aria-hidden="true" /></button>
          <button class="btn btn--icon" type="button" aria-label={tr('Export JSON')} title={tr('Export JSON')} onclick={store.exportJson}><Download size={16} aria-hidden="true" /></button>
          <button class="btn btn--icon" type="button" aria-label={tr('Edit scope')} title={tr('Edit scope')} onclick={() => onEdit(apiKey)}><Pencil size={16} aria-hidden="true" /></button>
          <button class="btn btn--solid btn--icon" type="button" aria-label={tr('View requests for this key')} title={tr('View requests for this key')} onclick={store.viewRequests}><List size={16} aria-hidden="true" /></button>
          <button class="btn btn--icon" type="button" aria-label={tr(apiKey.enabled ? 'Disable key' : 'Enable key')} title={tr(apiKey.enabled ? 'Disable key' : 'Enable key')} onclick={() => onToggle(apiKey)}><Power size={16} aria-hidden="true" /></button>
        </div>
      </div>

      <dl class="grid gap-3 min-[521px]:max-[1000px]:grid-cols-2 min-[1001px]:grid-cols-4 max-[520px]:grid-cols-1">
        <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{tr('Requests')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCount(store.statistics.total_requests, locale) : '—'}</dd><p class="text-[11.5px] leading-snug text-muted">{formatCount(failureCount, locale)} {tr('Failed')} · {store.successRate} {tr('Success rate')}</p></div>
        <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{tr('Tokens')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{formatCompactTokenTotal(totalTokens, locale)}</dd><p class="text-[11.5px] leading-snug text-muted">{formatCompactTokenTotal(cachedTokens, locale)} {tr('Cached tokens')}</p></div>
        <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{tr('Average latency')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCount(Math.round(store.statistics.average_latency_ms), locale) : '—'}<small class="ml-0.5 text-xs font-normal text-muted">ms</small></dd><p class="text-[11.5px] leading-snug text-muted">{tr('Rate limit')} · {tr('Limits')}</p></div>
        <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{tr('Spend')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd, locale) : '—'}</dd><p class="text-[11.5px] leading-snug text-muted">{apiKey.max_cost_micro_usd ? `${budgetPct}% · ${formatCostMicroUsd(apiKey.max_cost_micro_usd, locale)}` : tr('Enabled')}</p></div>
      </dl>

      <div class="grid items-start gap-[18px] min-[1001px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div class="grid min-w-0 gap-[18px]">
          <section class="min-w-0">
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{tr('Usage')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('API key usage')}</p></div><div class="inline-flex overflow-hidden rounded-lg border border-[var(--rule)] bg-surface" role="group" aria-label={tr('Statistics time range')}>{#each DETAIL_RANGES as candidate (candidate)}<button class="h-[30px] cursor-pointer border-0 bg-transparent px-3 text-[13px] text-muted aria-pressed:bg-accent aria-pressed:text-accent-ink disabled:opacity-50" type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onclick={() => void store.load(candidate)}>{tr(DETAIL_RANGE_KEYS[candidate])}</button>{/each}</div></div>
            {#if store.dailyBars.length}
              <div class="bars flex h-[150px] items-end gap-1 border-b border-[var(--rule)]" role="img" aria-label={tr('API key usage')}>{#each store.dailyBars as bar (bar.id)}<span class="flex-1 rounded-t-[3px] bg-accent/30 transition-colors hover:bg-accent" style={`height:${bar.percent}%`} title={bar.label}></span>{/each}</div>
              <div class="mt-2 flex justify-between text-xs text-muted">{#each store.dailyBars.filter((_, index) => index % Math.max(1, Math.floor(store.dailyBars.length / 4)) === 0) as bar (bar.id)}<span>{bar.label}</span>{/each}</div>
              <div class="mt-2 flex flex-wrap gap-3 text-xs text-muted"><span>{tr('Requests')}: <strong class="text-ink">{formatCount(store.statistics?.total_requests ?? 0, locale)}</strong></span><span>{tr('Failed')}: <strong class="text-ink">{formatCount(failureCount, locale)}</strong></span></div>
            {:else if store.statsLoading}<p class="text-xs text-muted" role="status">{tr('Loading statistics')}…</p>
            {:else}<p class="text-xs text-muted">{tr('No requests recorded yet')}</p>{/if}
          </section>

          {#if store.statsError && !store.statistics}
            <div role="alert" class="rounded-xl border border-fail/30 bg-fail/10 p-3"><EmptyState icon="requests" title={store.statsError} description="" action={tr('Retry')} onclick={() => void store.load(store.range)} /></div>
          {:else if store.statistics}
            <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-outcomes-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-outcomes-title" class="text-base font-semibold">{tr('Request outcomes')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Successful and final failed client requests in this range.')}</p></div></div>
              <div class="flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${tr('Active')} ${successShare.toFixed(1)}%, ${tr('Failed')} ${failureShare.toFixed(1)}%`}><span class="bg-ok" style={`width:${successShare}%`}></span><span class="bg-fail" style={`width:${failureShare}%`}></span></div>
              <ul class="mt-3 grid gap-1.5"><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-ok"></span><span>{tr('Success')}</span><strong class="tabular-nums">{formatCount(successCount, locale)}</strong><span class="text-right text-muted">{successShare.toFixed(1)}%</span></li><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-fail"></span><span>{tr('Failed')}</span><strong class="tabular-nums">{formatCount(failureCount, locale)}</strong><span class="text-right text-muted">{failureShare.toFixed(1)}%</span></li></ul>
            </section>

            <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-tokens-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-tokens-title" class="text-base font-semibold">{tr('Token usage')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Input, output and cached token volume.')}</p></div></div>
              <div class="flex items-center justify-between gap-2 text-xs"><span class="text-muted">{tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(inputTokens, locale)}</strong></div>
              <div class="mt-2 flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${tr('Cached tokens')} ${cacheShare.toFixed(1)}%`}><span class="bg-accent/40" style={`width:${cacheShare}%`}></span><span class="bg-accent" style={`width:${100 - cacheShare}%`}></span></div>
              <ul class="mt-3 grid gap-1.5"><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-accent/40"></span><span>{tr('Cached tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(cachedTokens, locale)}</strong><span class="text-right text-muted">{cacheShare.toFixed(1)}%</span></li><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-accent"></span><span>{tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(freshTokens, locale)}</strong><span class="text-right text-muted">{(100 - cacheShare).toFixed(1)}%</span></li></ul>
              <p class="mt-2 text-xs text-muted">{tr('Input and output token volume. Cached tokens are part of input.')}</p>
              <div class="mt-3 flex items-center justify-between gap-2 border-t border-[var(--rule)] pt-3 text-xs"><span class="text-muted">{tr('Output tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(store.statistics.output_tokens, locale)}</strong></div>
            </section>

            <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-models-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-models-title" class="text-base font-semibold">{tr('Model distribution')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Requests grouped by the model this key requested.')}</p></div></div>
              <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Model')}</th><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-right text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Requests')}</th><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-right text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Share')}</th></tr></thead><tbody>
                {#each modelRows as row (row.id)}<tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{row.label}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{formatCount(row.requests, locale)}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{row.percentage.toFixed(1)}%</td></tr>{/each}
                {#if otherModels > 0}<tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{tr('Others')}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{formatCount(otherModels, locale)}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{(otherModels / Math.max(1, store.statistics.total_requests) * 100).toFixed(1)}%</td></tr>{/if}
              </tbody><tfoot><tr><th scope="row" class="px-2 py-2 text-left text-xs">{tr('Total requests')}</th><td class="px-2 py-2 text-right text-xs tabular-nums">{formatCount(store.statistics.total_requests, locale)}</td><td class="px-2 py-2 text-right text-xs tabular-nums">100%</td></tr></tfoot></table></div>
            </section>
          {/if}

          <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-recent-title">
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-recent-title" class="text-base font-semibold">{tr('Recent requests')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Latest gateway traffic.')}</p></div><button class="cursor-pointer border-0 bg-transparent p-0 text-xs text-ink underline-offset-[3px] hover:underline" type="button" onclick={store.viewRequests}>{tr('View all')}</button></div>
            <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Time')}</th><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Status')}</th><th scope="col" class="border-b border-[var(--rule)] px-2 py-2 text-right text-[11px] font-medium uppercase tracking-wide text-muted">{tr('Latency')}</th></tr></thead><tbody>
              {#each store.recent.slice(0, 8) as row, index (`${row.id ?? row.request_id ?? index}:${row.created_at}`)}<tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{row.created_at.slice(11, 19)}</td><td class="border-b border-[var(--rule)] px-2 py-2"><span class={'font-mono text-xs font-medium ' + (row.status && row.status < 300 ? 'text-ok' : 'text-fail')}>{row.status ?? '—'}</span></td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{latencyLabel(row.duration_ms)}</td></tr>{/each}
            </tbody></table></div>
          </section>
        </div>

        <div class="grid min-w-0 gap-[18px]">
          <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-scope-title">
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-scope-title" class="text-base font-semibold">{tr('Access scope')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Restricted models')}</p></div></div>
            <dl class="grid"><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2"><dt class="text-xs text-muted">{tr('Created')}</dt><dd class="m-0 text-right text-[13px]">{store.createdLabel}</dd></div><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2"><dt class="text-xs text-muted">{tr('Last used')}</dt><dd class="m-0 text-right text-[13px]">{store.lastUsedLabel}</dd></div><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 py-2"><dt class="text-xs text-muted">{tr('Access scope')}</dt><dd class="m-0 text-right text-[13px]">{store.scopeLabel}</dd></div></dl>
            <h3 class="mb-2 mt-3 text-xs text-muted">{tr('Providers')}</h3><div class="mb-3 flex flex-wrap gap-1.5">{#each apiKey.allowed_provider_ids ?? [] as provider (provider)}<span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px]">{provider}</span>{/each}{#if !apiKey.allowed_provider_ids?.length}<span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{tr('All providers')}</span>{/if}</div>
            <h3 class="mb-2 text-xs text-muted">{tr('Model')}</h3><div class="flex flex-wrap gap-1.5">{#each apiKey.allowed_models ?? [] as model (model)}<span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px]">{model}</span>{/each}{#if !apiKey.allowed_models?.length}<span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{tr('All models')}</span>{/if}</div>
          </section>

          <section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4" aria-labelledby="detail-limits-title">
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-limits-title" class="text-base font-semibold">{tr('Limits')}</h2><p class="mt-0.5 text-[13px] text-muted">{tr('Settings')}</p></div>{#if dirty}<span class="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[11px] font-medium text-warn">{tr('Unsaved changes')}</span>{/if}</div>
            <form class="grid gap-3.5" onsubmit={(event) => { event.preventDefault(); saveForm(); }}>
              <label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Key name')}</span><input class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink outline-none focus:border-accent" type="text" required maxlength="60" bind:value={formName} /></label>
              <label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Details')}</span><textarea class="h-auto min-h-[84px] w-full resize-y rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface-sunken px-3 py-2 text-xs text-muted outline-none" rows="2" readonly>{store.scopeLabel}</textarea></label>
              <div class="grid gap-3 sm:grid-cols-2"><label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Rate limit')}</span><input class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink outline-none" type="number" min="1" max="10000" value="60" readonly /></label><label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Cost')} · {tr('Monthly')}</span><input class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink outline-none focus:border-accent" type="number" min="0" step="0.01" placeholder={tr('No limit')} bind:value={formBudget} /></label></div>
              <label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Expires')}</span><input class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink outline-none focus:border-accent" type="datetime-local" bind:value={formExpires} /></label>
              <label class="inline-flex cursor-pointer items-center gap-2 text-[13px]"><input class="size-[15px] accent-accent" type="checkbox" bind:checked={formEnabled} /><span>{tr('Key enabled')}</span></label>
              <div class="flex flex-wrap gap-2"><Button variant="primary" type="submit">{tr('Save changes')}</Button><Button type="button" onclick={resetForm}>{tr('Discard changes')}</Button></div>
            </form>
          </section>
        </div>
      </div>
    </div>
  {/if}
</section>