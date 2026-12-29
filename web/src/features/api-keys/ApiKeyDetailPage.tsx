import { createEffect, createSignal, For, Show, onCleanup, onMount } from 'solid-js';
import type { JSX } from 'solid-js';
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

const actionBase = 'grid size-7.5 place-items-center rounded-lg border';
const actionButton = `${actionBase} border-rule bg-surface text-muted hover:bg-surface-sunken`;
const primaryActionButton = `${actionBase} border-transparent bg-ink text-surface`;
const fieldBase = 'h-(--control-height) w-full min-w-0 rounded-control border border-rule px-3 text-xs text-ink outline-none focus:border-accent';
const fieldClass = `${fieldBase} bg-surface`;
const readonlyFieldClass = `${fieldBase} bg-surface-sunken`;
const formButton = 'inline-flex min-h-8 items-center justify-center rounded-lg border px-3 text-xs font-medium';
const retryButton = 'mt-3 rounded-lg border border-rule bg-surface px-3 py-2 text-xs text-ink';
const linkButton = 'cursor-pointer border-0 bg-transparent p-0 text-xs underline-offset-3 hover:underline';
const alertPanel = 'rounded-xl border p-3';
const panel = 'min-w-0 rounded-[10px] border border-rule bg-surface p-4';
const panelHeader = 'mb-4 flex flex-wrap items-end justify-between gap-2';
const panelTitle = 'text-base font-semibold text-ink';
const panelDescription = 'mt-0.5 text-body text-muted';
const pill = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-micro font-medium';
const tableHead = 'eyebrow border-b border-rule px-2 py-2 text-left';
const tableCell = 'border-b border-rule px-2 py-2';
const numericCell = `${tableCell} text-right text-xs tabular-nums`;
const footCell = 'px-2 py-2 text-right text-xs tabular-nums';
const legendRow = 'grid grid-cols-[10px_minmax(0,1fr)_auto_44px] items-center gap-2 text-xs';
const legendSwatch = 'size-2.5 rounded-[3px]';
const scopeRow = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 py-2';
const scopeRowDivided = `${scopeRow} border-b border-rule`;
const scopeValue = 'text-right text-body';
const mutedLabel = 'text-xs text-muted';
const chipGroup = 'flex flex-wrap gap-1.5';

interface MetricTileProps {
  label: string;
  value: JSX.Element;
  note: JSX.Element;
}

function MetricTile(props: MetricTileProps) {
  return <div class="surface-tile">
    <dt class="text-caption text-muted">{props.label}</dt>
    <dd class="metric-value">{props.value}</dd>
    <p class="text-caption leading-snug text-muted">{props.note}</p>
  </div>;
}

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

  return <section class="api-key-detail grid min-w-0 gap-4.5" aria-labelledby="api-key-detail-title">
    <nav class="flex flex-wrap items-center gap-1.5 text-xs text-muted" aria-label={props.tr('API keys')}>
      <button type="button" class={`${linkButton} text-inherit`} onClick={props.actions.onBack}>{props.tr('API keys')}</button>
      <span>/</span><strong class="text-ink">{props.apiKey?.name ?? props.keyId.slice(0, 12)}</strong>
    </nav>

    <Show when={props.error} fallback={<Show when={props.loading && !props.apiKey} fallback={<Show when={props.apiKey} keyed fallback={<div role="alert" class={`${alertPanel} border-rule bg-surface-sunken`}><h2 class={panelTitle}>{props.tr('Unknown key')}</h2></div>}>
      {(apiKey) => <div class="grid gap-4.5">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <h1 id="api-key-detail-title" class="text-[26px] font-semibold tracking-[-0.02em] text-ink">{apiKey.name}</h1>
              <span class={`${pill} ${apiKey.enabled ? 'border-ok/30 bg-ok/10 text-ok' : 'border-rule bg-surface-sunken text-muted'}`}>{apiKey.enabled ? props.tr('Active') : props.tr('Disabled')}</span>
              <span class="chip-tag font-mono">{props.keyId.slice(0, 12)}…</span>
            </div>
            <p class="mt-1.5 text-body text-muted">{store.createdLabel} · {store.lastUsedLabel}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class={actionButton} type="button" aria-label={store.copiedId ? props.tr('Copied') : props.tr('Copy prefix')} title={store.copiedId ? props.tr('Copied') : props.tr('Copy prefix')} onClick={() => void store.copyPrefix()}><Copy size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr('Export JSON')} title={props.tr('Export JSON')} onClick={() => void store.exportJson()}><Download size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr('Edit scope')} title={props.tr('Edit scope')} onClick={() => props.actions.onEdit(apiKey)}><Pencil size={16} aria-hidden="true" /></button>
            <button class={primaryActionButton} type="button" aria-label={props.tr('View requests for this key')} title={props.tr('View requests for this key')} onClick={store.viewRequests}><List size={16} aria-hidden="true" /></button>
            <button class={actionButton} type="button" aria-label={props.tr(apiKey.enabled ? 'Disable key' : 'Enable key')} title={props.tr(apiKey.enabled ? 'Disable key' : 'Enable key')} onClick={() => props.actions.onToggle(apiKey)}><Power size={16} aria-hidden="true" /></button>
          </div>
        </div>

        <dl class="grid gap-3 min-[521px]:max-[1000px]:grid-cols-2 min-[1001px]:grid-cols-4 max-[520px]:grid-cols-1">
          <MetricTile
            label={props.tr('Requests')}
            value={store.statistics ? formatCount(store.statistics.total_requests, props.locale) : '—'}
            note={<>{formatCount(failureCount(), props.locale)} {props.tr('Failed')} · {store.successRate} {props.tr('Success rate')}</>}
          />
          <MetricTile
            label={props.tr('Tokens')}
            value={formatCompactTokenTotal(totalTokens(), props.locale)}
            note={<>{formatCompactTokenTotal(cachedTokens(), props.locale)} {props.tr('Cached tokens')}</>}
          />
          <MetricTile
            label={props.tr('Average latency')}
            value={<>{store.statistics ? formatCount(Math.round(store.statistics.average_latency_ms), props.locale) : '—'}<small class="ml-0.5 text-xs font-normal text-muted">ms</small></>}
            note={<>{props.tr('Rate limit')} · {props.tr('Limits')}</>}
          />
          <MetricTile
            label={props.tr('Spend')}
            value={store.statistics ? formatCostMicroUsd(store.statistics.cost.cost_reported_micro_usd, props.locale) : '—'}
            note={<>{apiKey.max_cost_micro_usd ? `${budgetPct()}% · ${formatCostMicroUsd(apiKey.max_cost_micro_usd, props.locale)}` : props.tr('Enabled')}</>}
          />
        </dl>

        <div class="grid items-start gap-4.5 min-[1001px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div class="grid min-w-0 gap-4.5">
            <section class="min-w-0">
              <div class={panelHeader}><div><h2 class={panelTitle}>{props.tr('Usage')}</h2><p class={panelDescription}>{props.tr('API key usage')}</p></div><div class="inline-flex overflow-hidden rounded-lg border border-rule bg-surface" role="group" aria-label={props.tr('Statistics time range')}><For each={DETAIL_RANGES}>{(candidate) => <button class="h-7.5 cursor-pointer border-0 bg-transparent px-3 text-body text-muted aria-pressed:bg-accent aria-pressed:text-surface disabled:opacity-50" type="button" aria-pressed={store.range === candidate} disabled={store.statsLoading} onClick={() => void store.load(candidate)}>{props.tr(DETAIL_RANGE_KEYS[candidate])}</button>}</For></div></div>
              <Show when={store.dailyBars.length > 0} fallback={<Show when={store.statsLoading} fallback={<p class="text-xs text-muted">{props.tr('No requests recorded yet')}</p>}><p class="text-xs text-muted" role="status">{props.tr('Loading statistics')}…</p></Show>}>
                <div class="bars flex h-[150px] items-end gap-1 border-b border-rule" role="img" aria-label={props.tr('API key usage')}><For each={store.dailyBars}>{(bar) => <span class="flex-1 rounded-t-[3px] bg-accent/30 transition-colors hover:bg-accent" style={{ height: `${bar.percent}%` }} title={bar.label} />}</For></div>
                <div class="mt-2 flex justify-between text-xs text-muted"><For each={visibleBars()}>{(bar) => <span>{bar.label}</span>}</For></div>
                <div class="mt-2 flex flex-wrap gap-3 text-xs text-muted"><span>{props.tr('Requests')}: <strong class="text-ink">{formatCount(store.statistics?.total_requests ?? 0, props.locale)}</strong></span><span>{props.tr('Failed')}: <strong class="text-ink">{formatCount(failureCount(), props.locale)}</strong></span></div>
              </Show>
            </section>

            <Show when={store.statsError && !store.statistics}><div role="alert" class={`${alertPanel} border-fail/30 bg-fail/10`}><h2 class="text-base font-semibold text-fail">{store.statsError}</h2><button class={retryButton} type="button" onClick={() => void store.load(store.range)}>{props.tr('Retry')}</button></div></Show>
            <Show when={store.statistics}>
              <section class={panel} aria-labelledby="detail-outcomes-title">
                <div class={panelHeader}><div><h2 id="detail-outcomes-title" class={panelTitle}>{props.tr('Request outcomes')}</h2><p class={panelDescription}>{props.tr('Successful and final failed client requests in this range.')}</p></div></div>
                <div class="flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${props.tr('Active')} ${successShare().toFixed(1)}%, ${props.tr('Failed')} ${failureShare().toFixed(1)}%`}><span class="bg-ok" style={{ width: `${successShare()}%` }} /><span class="bg-fail" style={{ width: `${failureShare()}%` }} /></div>
                <ul class="mt-3 grid gap-1.5"><li class={legendRow}><span class={`${legendSwatch} bg-ok`} /><span>{props.tr('Success')}</span><strong class="tabular-nums">{formatCount(successCount(), props.locale)}</strong><span class="text-right text-muted">{successShare().toFixed(1)}%</span></li><li class={legendRow}><span class={`${legendSwatch} bg-fail`} /><span>{props.tr('Failed')}</span><strong class="tabular-nums">{formatCount(failureCount(), props.locale)}</strong><span class="text-right text-muted">{failureShare().toFixed(1)}%</span></li></ul>
              </section>

              <section class={panel} aria-labelledby="detail-tokens-title">
                <div class={panelHeader}><div><h2 id="detail-tokens-title" class={panelTitle}>{props.tr('Token usage')}</h2><p class={panelDescription}>{props.tr('Input, output and cached token volume.')}</p></div></div>
                <div class="flex items-center justify-between gap-2 text-xs"><span class="text-muted">{props.tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(inputTokens(), props.locale)}</strong></div>
                <div class="mt-2 flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`${props.tr('Cached tokens')} ${cacheShare().toFixed(1)}%`}><span class="bg-accent/40" style={{ width: `${cacheShare()}%` }} /><span class="bg-accent" style={{ width: `${100 - cacheShare()}%` }} /></div>
                <ul class="mt-3 grid gap-1.5"><li class={legendRow}><span class={`${legendSwatch} bg-accent/40`} /><span>{props.tr('Cached tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(cachedTokens(), props.locale)}</strong><span class="text-right text-muted">{cacheShare().toFixed(1)}%</span></li><li class={legendRow}><span class={`${legendSwatch} bg-accent`} /><span>{props.tr('Input tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(freshTokens(), props.locale)}</strong><span class="text-right text-muted">{(100 - cacheShare()).toFixed(1)}%</span></li></ul>
                <p class="mt-2 text-xs text-muted">{props.tr('Input and output token volume. Cached tokens are part of input.')}</p>
                <div class="mt-3 flex items-center justify-between gap-2 border-t border-rule pt-3 text-xs"><span class="text-muted">{props.tr('Output tokens')}</span><strong class="tabular-nums">{formatCompactTokenTotal(store.statistics!.output_tokens, props.locale)}</strong></div>
              </section>

              <section class={panel} aria-labelledby="detail-models-title">
                <div class={panelHeader}><div><h2 id="detail-models-title" class={panelTitle}>{props.tr('Model distribution')}</h2><p class={panelDescription}>{props.tr('Requests grouped by the model this key requested.')}</p></div></div>
                <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class={tableHead}>{props.tr('Model')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Requests')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Share')}</th></tr></thead><tbody>
                  <For each={modelRows()}>{(row) => <tr><td class={`${tableCell} font-mono text-xs`}>{row.label}</td><td class={numericCell}>{formatCount(row.requests, props.locale)}</td><td class={numericCell}>{row.percentage.toFixed(1)}%</td></tr>}</For>
                  <Show when={otherModels() > 0}><tr><td class={`${tableCell} font-mono text-xs`}>{props.tr('Others')}</td><td class={numericCell}>{formatCount(otherModels(), props.locale)}</td><td class={numericCell}>{(otherModels() / Math.max(1, store.statistics!.total_requests) * 100).toFixed(1)}%</td></tr></Show>
                </tbody><tfoot><tr><th scope="row" class="px-2 py-2 text-left text-xs">{props.tr('Total requests')}</th><td class={footCell}>{formatCount(store.statistics!.total_requests, props.locale)}</td><td class={footCell}>100%</td></tr></tfoot></table></div>
              </section>
            </Show>

            <section class={panel} aria-labelledby="detail-recent-title">
              <div class={panelHeader}><div><h2 id="detail-recent-title" class={panelTitle}>{props.tr('Recent requests')}</h2><p class={panelDescription}>{props.tr('Latest gateway traffic.')}</p></div><button class={`${linkButton} text-ink`} type="button" onClick={store.viewRequests}>{props.tr('View all')}</button></div>
              <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><thead><tr><th scope="col" class={tableHead}>{props.tr('Time')}</th><th scope="col" class={tableHead}>{props.tr('Status')}</th><th scope="col" class={`${tableHead} text-right`}>{props.tr('Latency')}</th></tr></thead><tbody><For each={store.recent.slice(0, 8)}>{(row) => <tr><td class={`${tableCell} font-mono text-xs`}>{row.created_at.slice(11, 19)}</td><td class={tableCell}><span class={`font-mono text-xs font-medium ${row.status && row.status < 300 ? 'text-ok' : 'text-fail'}`}>{row.status ?? '—'}</span></td><td class={numericCell}>{latencyLabel(row.duration_ms)}</td></tr>}</For></tbody></table></div>
            </section>
          </div>

          <div class="grid min-w-0 gap-4.5">
            <section class={panel} aria-labelledby="detail-scope-title">
              <div class={panelHeader}><div><h2 id="detail-scope-title" class={panelTitle}>{props.tr('Access scope')}</h2><p class={panelDescription}>{props.tr('Restricted models')}</p></div></div>
              <dl class="grid"><div class={scopeRowDivided}><dt class={mutedLabel}>{props.tr('Created')}</dt><dd class={scopeValue}>{store.createdLabel}</dd></div><div class={scopeRowDivided}><dt class={mutedLabel}>{props.tr('Last used')}</dt><dd class={scopeValue}>{store.lastUsedLabel}</dd></div><div class={scopeRow}><dt class={mutedLabel}>{props.tr('Access scope')}</dt><dd class={scopeValue}>{store.scopeLabel}</dd></div></dl>
              <h3 class="mb-2 mt-3 text-xs text-muted">{props.tr('Providers')}</h3><div class={`${chipGroup} mb-3`}><For each={apiKey.allowed_provider_ids ?? []}>{(provider) => <span class="chip-tag font-mono">{provider}</span>}</For><Show when={!apiKey.allowed_provider_ids?.length}><span class="chip-tag">{props.tr('All providers')}</span></Show></div>
              <h3 class="mb-2 text-xs text-muted">{props.tr('Model')}</h3><div class={chipGroup}><For each={apiKey.allowed_models ?? []}>{(model) => <span class="chip-tag font-mono">{model}</span>}</For><Show when={!apiKey.allowed_models?.length}><span class="chip-tag">{props.tr('All models')}</span></Show></div>
            </section>

            <section class={panel} aria-labelledby="detail-limits-title">
              <div class={panelHeader}><div><h2 id="detail-limits-title" class={panelTitle}>{props.tr('Limits')}</h2><p class={panelDescription}>{props.tr('Settings')}</p></div><Show when={dirty()}><span class="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-micro font-medium text-warn">{props.tr('Unsaved changes')}</span></Show></div>
              <form class="grid gap-3.5" onSubmit={(event) => { event.preventDefault(); saveForm(); }}>
                <label class="grid min-w-0 gap-1.5"><span class={mutedLabel}>{props.tr('Key name')}</span><input class={fieldClass} type="text" required maxlength="60" value={formName()} onInput={(event) => setFormName(event.currentTarget.value)} /></label>
                <label class="grid min-w-0 gap-1.5"><span class={mutedLabel}>{props.tr('Details')}</span><textarea class="min-h-21 w-full min-w-0 resize-y rounded-control border border-rule bg-surface-sunken px-3 py-2 text-xs text-muted outline-none" rows="2" readonly>{store.scopeLabel}</textarea></label>
                <div class="grid min-w-0 gap-3 sm:grid-cols-2"><label class="grid min-w-0 gap-1.5"><span class={mutedLabel}>{props.tr('Rate limit')}</span><input class={readonlyFieldClass} type="number" min="1" max="10000" value={apiKey.rpm ?? 60} readonly /></label><label class="grid min-w-0 gap-1.5"><span class={mutedLabel}>{props.tr('Cost')} · {props.tr('Monthly')}</span><input class={fieldClass} type="number" min="0" step="0.01" placeholder={props.tr('No limit')} value={formBudget()} onInput={(event) => setFormBudget(event.currentTarget.value)} /></label></div>
                <label class="grid min-w-0 gap-1.5"><span class={mutedLabel}>{props.tr('Expires')}</span><input class={fieldClass} type="datetime-local" value={formExpires()} onInput={(event) => setFormExpires(event.currentTarget.value)} /></label>
                <label class="inline-flex cursor-pointer items-center gap-2 text-body"><input class="size-4 accent-accent" type="checkbox" checked={formEnabled()} onChange={(event) => setFormEnabled(event.currentTarget.checked)} /><span>{props.tr('Key enabled')}</span></label>
                <div class="flex flex-wrap gap-2"><button class={`${formButton} border-transparent bg-ink text-surface hover:opacity-90`} type="submit">{props.tr('Save changes')}</button><button class={`${formButton} border-rule bg-surface text-ink hover:bg-surface-sunken`} type="button" onClick={resetForm}>{props.tr('Discard changes')}</button></div>
              </form>
            </section>
          </div>
        </div>
      </div>}
    </Show>}>
      <p class="text-xs text-muted" role="status">{props.tr('Loading…')}</p>
    </Show>}>
      <div role="alert" class={`${alertPanel} border-fail/30 bg-fail/10`}><h2 class="text-base font-semibold text-fail">{props.error}</h2><button class={retryButton} type="button" onClick={props.actions.onRetry}>{props.tr('Retry')}</button></div>
    </Show>
  </section>;
}
