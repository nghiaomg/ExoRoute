import { createEffect, createSignal, For, Show, onCleanup, onMount } from 'solid-js';
import { Copy, Download, List, Pencil, Power } from 'lucide-solid';
import { formatCompactTokenTotal, formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
import { isoToLocalInput, microsToUsd } from '../../lib/api/api-keys';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { GatewayApiKey } from '../../lib/types';
import { createApiKeyDetailStore, DETAIL_RANGES, DETAIL_RANGE_KEYS } from './api-key-detail.store';

export interface ApiKeyDetailActions {
  onBack: () => void;
  onEdit: (key: GatewayApiKey) => void;
  onToggle: (key: GatewayApiKey) => void;
  onNavigate: (page: DashboardPageRoute) => void;
  onRetry: () => void;
}

export interface ApiKeyDetailPageProps {
  apiKey: GatewayApiKey | null;
  keyId: string;
  loading: boolean;
  error: string;
  tr: Translate;
  locale: Locale;
  actions: ApiKeyDetailActions;
}

const actionButton = 'grid size-[30px] place-items-center rounded-lg border border-[var(--rule)] bg-surface text-muted hover:bg-surface-sunken';
const fieldClass = 'box-border! h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink outline-none focus:border-accent';
const panel = 'min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-4';
const tableHead = 'border-b border-[var(--rule)] px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted';

export default function ApiKeyDetailPage(props: ApiKeyDetailPageProps) {
  const store = createApiKeyDetailStore(() => props.tr, {
    getApiKey: () => props.apiKey,
    getKeyId: () => props.keyId,
    getLocale: () => props.locale,
    onNavigate: props.actions.onNavigate,
  });
  const [formName, setFormName] = createSignal('');
  const [formBudget, setFormBudget] = createSignal('');
  const [formExpires, setFormExpires] = createSignal('');
  const [formEnabled, setFormEnabled] = createSignal(true);

  onMount(() => onCleanup(store.dispose));
  createEffect(() => {
    const key = props.apiKey;
    if (!key) return;
    void store.load('1d');
    setFormName(key.name);
    setFormBudget(microsToUsd(key.max_cost_micro_usd));
    setFormExpires(isoToLocalInput(key.expires_at));
    setFormEnabled(key.enabled);
  });

  const successCount = () => store.statistics?.successes ?? 0;
  const failureCount = () => store.statistics?.failures ?? 0;
  const outcomeTotal = () => successCount() + failureCount();
  const successShare = () => outcomeTotal() > 0 ? (successCount() / outcomeTotal()) * 100 : 0;
  const failureShare = () => outcomeTotal() > 0 ? (failureCount() / outcomeTotal()) * 100 : 0;
  const cacheShare = () => Math.min(100, Math.max(0, (store.statistics?.cache_ratio ?? 0) * 100));
  const cachedTokens = () => store.statistics?.cached_tokens ?? 0;
  const inputTokens = () => store.statistics?.input_tokens ?? 0;
  const freshTokens = () => Math.max(0, inputTokens() - cachedTokens());
  const modelRows = () => store.statistics?.models.top ?? [];
  const otherModels = () => store.statistics?.models.others ?? 0;
  const totalTokens = () => store.statistics ? store.statistics.input_tokens + store.statistics.output_tokens + store.statistics.cached_tokens : 0;
  const dirty = () => {
    const key = props.apiKey;
    return Boolean(key) && (formName() !== key!.name || formBudget() !== microsToUsd(key!.max_cost_micro_usd) || formExpires() !== isoToLocalInput(key!.expires_at) || formEnabled() !== key!.enabled);
  };
  const budgetPct = () => {
    const key = props.apiKey;
    return key?.max_cost_micro_usd ? Math.min(100, Math.round(((key.spent_cost_micro_usd ?? 0) / key.max_cost_micro_usd) * 100)) : 0;
  };
  const resetForm = () => {
    const key = props.apiKey;
    if (!key) return;
    setFormName(key.name);
    setFormBudget(microsToUsd(key.max_cost_micro_usd));
    setFormExpires(isoToLocalInput(key.expires_at));
    setFormEnabled(key.enabled);
  };
  const saveForm = () => void store.saveLimits({ name: formName(), enabled: formEnabled(), budgetUsd: formBudget(), expiresAt: formExpires() });
  const latencyLabel = (ms: number | null | undefined) => ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${formatCount(ms, props.locale)} ms`;
  const visibleBars = () => store.dailyBars.filter((_, index) => index % Math.max(1, Math.floor(store.dailyBars.length / 4)) === 0);

  return <section class="api-key-detail grid min-w-0 gap-[18px]" aria-labelledby="api-key-detail-title">
    <nav class="flex flex-wrap items-center gap-1.5 text-xs text-muted" aria-label={props.tr('API keys')}>
      <button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-xs text-inherit underline-offset-[3px] hover:underline" onClick={props.actions.onBack}>{props.tr('API keys')}</button>
      <span>/</span><strong class="text-ink">{props.apiKey?.name ?? props.keyId.slice(0, 12)}</strong>
    </nav>

    <Show when={props.error} fallback={<Show when={props.loading && !props.apiKey} fallback={<Show when={props.apiKey} keyed fallback={<div role="alert" class="rounded-xl border border-[var(--rule)] bg-surface-sunken p-3"><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Unknown key')}</h2></div>}>
      {(apiKey) => <div class="grid gap-[18px]">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <h1 id="api-key-detail-title" class="m-0 text-[26px] font-semibold tracking-[-0.02em] text-ink">{apiKey.name}</h1>
              <span class={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${apiKey.enabled ? 'border-ok/30 bg-ok/10 text-ok' : 'border-[var(--rule)] bg-surface-sunken text-muted'}`}>{apiKey.enabled ? props.tr('Active') : props.tr('Disabled')}</span>
              <span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted">{props.keyId.slice(0, 12)}…</span>
            </div>
            <p class="mt-1.5 text-[13px] text-muted">{store.createdLabel} · {store.lastUsedLabel}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class={actionButton} type="button" aria-label={store.copiedId ? props.tr('Copied') : props.tr('Copy prefix')} title={store.copiedId ? props.tr('Copied') : props.tr('Copy prefix')} onClick={() => void store.copyPrefix()}><Copy size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr('Export JSON')} title={props.tr('Export JSON')} onClick={() => void store.exportJson()}><Download size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr('Edit scope')} title={props.tr('Edit scope')} onClick={() => props.actions.onEdit(apiKey)}><Pencil size={16} aria-hidden="true" /></button>
            <button class={`${actionButton} border-transparent bg-ink! text-surface!`} type="button" aria-label={props.tr('View requests for this key')} title={props.tr('View requests for this key')} onClick={store.viewRequests}><List size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr(apiKey.enabled ? 'Disable key' : 'Enable key')} title={props.tr(apiKey.enabled ? 'Disable key' : 'Enable key')} onClick={() => props.actions.onToggle(apiKey)}><Power size={16} aria-hidden="true" /></button>
          </div>
        </div>

        <dl class="grid gap-3 min-[521px]:max-[1000px]:grid-cols-2 min-[1001px]:grid-cols-4 max-[520px]:grid-cols-1">
          <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{props.tr('Requests')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCount(store.statistics.total_requests, props.locale) : '—'}</dd><p class="text-[11.5px] leading-snug text-muted">{formatCount(failureCount(), props.locale)} {props.tr('Failed')} · {store.successRate} {props.tr('Success rate')}</p></div>
          <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{props.tr('Tokens')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{formatCompactTokenTotal(totalTokens(), props.locale)}</dd><p class="text-[11.5px] leading-snug text-muted">{formatCompactTokenTotal(cachedTokens(), props.locale)} {props.tr('Cached tokens')}</p></div>
          <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{props.tr('Average latency')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCount(Math.round(store.statistics.average_latency_ms), props.locale) : '—'}<small class="ml-0.5 text-xs font-normal text-muted">ms</small></dd><p class="text-[11.5px] leading-snug text-muted">{props.tr('Rate limit')} · {props.tr('Limits')}</p></div>
          <div class="grid min-w-0 gap-1 rounded-[11px] border border-[var(--rule)] bg-surface px-[15px] py-3.5"><dt class="text-[11.5px] text-muted">{props.tr('Spend')}</dt><dd class="text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{store.statistics ? formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd, props.locale) : '—'}</dd><p class="text-[11.5px] leading-snug text-muted">{apiKey.max_cost_micro_usd ? `${budgetPct()}% · ${formatCostMicroUsd(apiKey.max_cost_micro_usd, props.locale)}` : props.tr('Enabled')}</p></div>
        </dl>

        <div class="grid items-start gap-[18px] min-[1001px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div class="grid min-w-0 gap-[18px]">
            <section class="min-w-0">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold text-ink">{props.tr('Usage')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('API key usage')}</p></div><div class="inline-flex overflow-hidden rounded-lg border border-[var(--rule)] bg-surface" role="group" aria-label={props.tr('Statistics time range')}><For each={DETAIL_RANGES}>{(candidate) => <button class="h-[30px] cursor-pointer border-0 bg-transparent px-3 text-[13px] text-muted aria-pressed:bg-accent aria-pressed:text-surface! disabled:opacity-50" type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onClick={() => void store.load(candidate)}>{props.tr(DETAIL_RANGE_KEYS[candidate])}</button>}</For></div></div>
              <Show when={store.dailyBars.length > 0} fallback={<Show when={store.statsLoading} fallback={<p class="text-xs text-muted">{props.tr('No requests recorded yet')}</p>}><p class="text-xs text-muted" role="status">{props.tr('Loading statistics')}…</p></Show>}>
                <div class="bars flex h-[150px] items-end gap-1 border-b border-[var(--rule)]" role="img" aria-label={props.tr('API key usage')}><For each={store.dailyBars}>{(bar) => <span class="flex-1 rounded-t-[3px] bg-accent/30 transition-colors hover:bg-accent" style={{ height: `${bar.percent}%` }} title={bar.label} />}</For></div>
                <div class="mt-2 flex justify-between text-xs text-muted"><For each={visibleBars()}>{(bar) => <span>{bar.label}</span>}</For></div>
                <div class="mt-2 flex flex-wrap gap-3 text-xs text-muted"><span>{props.tr('Requests')}: <strong class="text-ink">{formatCount(store.statistics?.total_requests ?? 0, props.locale)}</strong></span><span>{props.tr('Failed')}: <strong class="text-ink">{formatCount(failureCount(), props.locale)}</strong></span></div>
              </Show>
            </section>

            <Show when={store.statsError && !store.statistics}><div role="alert" class="rounded-xl border border-fail/30 bg-fail/10 p-3"><h2 class="m-0 text-base font-semibold text-fail">{store.statsError}</h2><button class="mt-3 rounded-lg border border-[var(--rule)] bg-surface px-3 py-2 text-xs text-ink" type="button" onClick={() => void store.load(store.range)}>{props.tr('Retry')}</button></div></Show>
            <Show when={store.statistics}>
              <section class={panel} aria-labelledby="detail-outcomes-title">
                <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-outcomes-title" class="text-base font-semibold text-ink">{props.tr('Request outcomes')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Successful and final failed client requests in this range.')}</p></div></div>
                <div class="flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${props.tr('Active')} ${successShare().toFixed(1)}%, ${props.tr('Failed')} ${failureShare().toFixed(1)}%`}><span class="bg-ok" style={{ width: `${successShare()}%` }} /><span class="bg-fail" style={{ width: `${failureShare()}%` }} /></div>
                <ul class="mt-3 grid gap-1.5"><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-ok" /><span>{props.tr('Success')}</span><strong class="tabular-nums">{formatCount(successCount(), props.locale)}</strong><span class="text-right text-muted">{successShare().toFixed(1)}%</span></li><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-fail" /><span>{props.tr('Failed')}</span><strong class="tabular-nums">{formatCount(failureCount(), props.locale)}</strong><span class="text-right text-muted">{failureShare().toFixed(1)}%</span></li></ul>
              </section>

              <section class={panel} aria-labelledby="detail-tokens-title">
                <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-tokens-title" class="text-base font-semibold text-ink">{props.tr('Token usage')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Input, output and cached token volume.')}</p></div></div>
                <div class="flex items-center justify-between gap-2 text-xs"><span class="text-muted">{props.tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(inputTokens(), props.locale)}</strong></div>
                <div class="mt-2 flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${props.tr('Cached tokens')} ${cacheShare().toFixed(1)}%`}><span class="bg-accent/40" style={{ width: `${cacheShare()}%` }} /><span class="bg-accent" style={{ width: `${100 - cacheShare()}%` }} /></div>
                <ul class="mt-3 grid gap-1.5"><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-accent/40" /><span>{props.tr('Cached tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(cachedTokens(), props.locale)}</strong><span class="text-right text-muted">{cacheShare().toFixed(1)}%</span></li><li class="grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs"><span class="size-2.5 rounded-[3px] bg-accent" /><span>{props.tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(freshTokens(), props.locale)}</strong><span class="text-right text-muted">{(100 - cacheShare()).toFixed(1)}%</span></li></ul>
                <p class="mt-2 text-xs text-muted">{props.tr('Input and output token volume. Cached tokens are part of input.')}</p>
                <div class="mt-3 flex items-center justify-between gap-2 border-t border-[var(--rule)] pt-3 text-xs"><span class="text-muted">{props.tr('Output tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(store.statistics!.output_tokens, props.locale)}</strong></div>
              </section>

              <section class={panel} aria-labelledby="detail-models-title">
                <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-models-title" class="text-base font-semibold text-ink">{props.tr('Model distribution')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Requests grouped by the model this key requested.')}</p></div></div>
                <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class={tableHead}>{props.tr('Model')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Requests')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Share')}</th></tr></thead><tbody>
                  <For each={modelRows()}>{(row) => <tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{row.label}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{formatCount(row.requests, props.locale)}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{row.percentage.toFixed(1)}%</td></tr>}</For>
                  <Show when={otherModels() > 0}><tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{props.tr('Others')}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{formatCount(otherModels(), props.locale)}</td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{(otherModels() / Math.max(1, store.statistics!.total_requests) * 100).toFixed(1)}%</td></tr></Show>
                </tbody><tfoot><tr><th scope="row" class="px-2 py-2 text-left text-xs">{props.tr('Total requests')}</th><td class="px-2 py-2 text-right text-xs tabular-nums">{formatCount(store.statistics!.total_requests, props.locale)}</td><td class="px-2 py-2 text-right text-xs tabular-nums">100%</td></tr></tfoot></table></div>
              </section>
            </Show>

            <section class={panel} aria-labelledby="detail-recent-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-recent-title" class="text-base font-semibold text-ink">{props.tr('Recent requests')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Latest gateway traffic.')}</p></div><button class="cursor-pointer border-0 bg-transparent p-0 text-xs text-ink underline-offset-[3px] hover:underline" type="button" onClick={store.viewRequests}>{props.tr('View all')}</button></div>
              <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class={tableHead}>{props.tr('Time')}</th><th scope="col" class={tableHead}>{props.tr('Status')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Latency')}</th></tr></thead><tbody><For each={store.recent.slice(0, 8)}>{(row, index) => <tr><td class="border-b border-[var(--rule)] px-2 py-2 font-mono text-xs">{row.created_at.slice(11, 19)}</td><td class="border-b border-[var(--rule)] px-2 py-2"><span class={`font-mono text-xs font-medium ${row.status && row.status < 300 ? 'text-ok' : 'text-fail'}`}>{row.status ?? '—'}</span></td><td class="border-b border-[var(--rule)] px-2 py-2 text-right text-xs tabular-nums">{latencyLabel(row.duration_ms)}</td></tr>}</For></tbody></table></div>
            </section>
          </div>

          <div class="grid min-w-0 gap-[18px]">
            <section class={panel} aria-labelledby="detail-scope-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-scope-title" class="text-base font-semibold text-ink">{props.tr('Access scope')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Restricted models')}</p></div></div>
              <dl class="grid"><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2"><dt class="text-xs text-muted">{props.tr('Created')}</dt><dd class="m-0 text-right text-[13px]">{store.createdLabel}</dd></div><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2"><dt class="text-xs text-muted">{props.tr('Last used')}</dt><dd class="m-0 text-right text-[13px]">{store.lastUsedLabel}</dd></div><div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 py-2"><dt class="text-xs text-muted">{props.tr('Access scope')}</dt><dd class="m-0 text-right text-[13px]">{store.scopeLabel}</dd></div></dl>
              <h3 class="mb-2 mt-3 text-xs text-muted">{props.tr('Providers')}</h3><div class="mb-3 flex flex-wrap gap-1.5"><For each={apiKey.allowed_provider_ids ?? []}>{(provider) => <span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px]">{provider}</span>}</For><Show when={!apiKey.allowed_provider_ids?.length}><span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{props.tr('All providers')}</span></Show></div>
              <h3 class="mb-2 text-xs text-muted">{props.tr('Model')}</h3><div class="flex flex-wrap gap-1.5"><For each={apiKey.allowed_models ?? []}>{(model) => <span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 font-mono text-[11px]">{model}</span>}</For><Show when={!apiKey.allowed_models?.length}><span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{props.tr('All models')}</span></Show></div>
            </section>

            <section class={panel} aria-labelledby="detail-limits-title">
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 id="detail-limits-title" class="text-base font-semibold text-ink">{props.tr('Limits')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Settings')}</p></div><Show when={dirty()}><span class="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[11px] font-medium text-warn">{props.tr('Unsaved changes')}</span></Show></div>
              <form class="grid gap-3.5" onSubmit={(event) => { event.preventDefault(); saveForm(); }}>
                <label class="grid min-w-0 gap-1.5"><span class="text-xs text-muted">{props.tr('Key name')}</span><input class={fieldClass} type="text" required maxlength="60" value={formName()} onInput={(event) => setFormName(event.currentTarget.value)} /></label>
                <label class="grid min-w-0 gap-1.5"><span class="text-xs text-muted">{props.tr('Details')}</span><textarea class="box-border! h-auto min-h-[84px] w-full min-w-0 resize-y rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface-sunken px-3 py-2 text-xs text-muted outline-none" rows="2" readonly>{store.scopeLabel}</textarea></label>
                <div class="grid min-w-0 gap-3 sm:grid-cols-2"><label class="grid min-w-0 gap-1.5"><span class="text-xs text-muted">{props.tr('Rate limit')}</span><input class={`${fieldClass} bg-surface-sunken`} type="number" min="1" max="10000" value={apiKey.rpm ?? 60} readonly /></label><label class="grid min-w-0 gap-1.5"><span class="text-xs text-muted">{props.tr('Cost')} · {props.tr('Monthly')}</span><input class={fieldClass} type="number" min="0" step="0.01" placeholder={props.tr('No limit')} value={formBudget()} onInput={(event) => setFormBudget(event.currentTarget.value)} /></label></div>
                <label class="grid min-w-0 gap-1.5"><span class="text-xs text-muted">{props.tr('Expires')}</span><input class={fieldClass} type="datetime-local" value={formExpires()} onInput={(event) => setFormExpires(event.currentTarget.value)} /></label>
                <label class="inline-flex cursor-pointer items-center gap-2 text-[13px]"><input class="size-[15px] accent-accent" type="checkbox" checked={formEnabled()} onChange={(event) => setFormEnabled(event.currentTarget.checked)} /><span>{props.tr('Key enabled')}</span></label>
                <div class="flex flex-wrap gap-2"><button class="inline-flex min-h-8 items-center justify-center rounded-lg border border-transparent bg-ink! px-3 text-xs font-medium text-surface! hover:opacity-90" type="submit">{props.tr('Save changes')}</button><button class="inline-flex min-h-8 items-center justify-center rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken" type="button" onClick={resetForm}>{props.tr('Discard changes')}</button></div>
              </form>
            </section>
          </div>
        </div>
      </div>}
    </Show>}>
      <p class="text-xs text-muted" role="status">{props.tr('Loading…')}</p>
    </Show>}>
      <div role="alert" class="rounded-xl border border-fail/30 bg-fail/10 p-3"><h2 class="m-0 text-base font-semibold text-fail">{props.error}</h2><button class="mt-3 rounded-lg border border-[var(--rule)] bg-surface px-3 py-2 text-xs text-ink" type="button" onClick={props.actions.onRetry}>{props.tr('Retry')}</button></div>
    </Show>
  </section>;
}
