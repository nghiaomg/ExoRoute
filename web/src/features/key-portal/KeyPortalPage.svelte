<script lang="ts">
  import { onMount } from 'svelte';
  import Button from '../../components/ui/Button.svelte';
  import type { KeyPortalSession } from '../../lib/api/keyPortal';
  import { formatUtcTimestamp } from '../../lib/format-utc';
  import { formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
  import { formatUsd } from '../../lib/api/api-keys';
  import type { Locale } from '../../lib/i18n';
  import { createKeyPortalStore, KEY_PORTAL_RANGES } from './key-portal.store.svelte';

  interface Props { tr: Translate; locale?: Locale; session: KeyPortalSession; onSignOut: () => void }
  let { tr, locale = 'en', session, onSignOut }: Props = $props();
  const store = createKeyPortalStore(() => tr);
  const ranges = KEY_PORTAL_RANGES;
  function statusTone(status: number | null): string {
    if (status === null) return 'text-muted border-line';
    if (status >= 500) return 'text-chart-critical border-chart-critical';
    if (status >= 400) return 'text-accent-strong border-accent';
    return 'text-chart-good border-chart-good';
  }
  onMount(() => store.mount());
</script>

<div class="key-portal">
<div class="page-heading">
  <div class="heading-copy">
    <h1>{session.key.name}</h1>
    <p>{tr('Usage and statistics for this API key.')}</p>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <code class="rounded border border-line bg-surface-sunken px-2 py-0.5 font-mono text-xs text-muted">{session.key.prefix}</code>
      <span class="rounded-full border border-chart-good px-2 py-0.5 text-xs font-semibold text-chart-good">{session.key.enabled ? tr('Active') : tr('Paused')}</span>
      {#if session.key.max_cost_micro_usd != null}
        <span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs tabular-nums text-muted">{formatCostMicroUsd(session.key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(session.key.max_cost_micro_usd, locale)}</span>
      {/if}
      {#if session.key.expires_at}
        <span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted">{tr('Expires')} {formatUtcTimestamp(session.key.expires_at, locale) ?? session.key.expires_at}</span>
      {/if}
      {#each session.key.allowed_providers ?? [] as provider (provider)}<span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted">{provider}</span>{/each}
      {#each session.key.allowed_models ?? [] as model (model)}<span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted">{model}</span>{/each}
      {#if session.key.max_cost_micro_usd != null}<span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs tabular-nums text-muted">{formatUsd(session.key.spent_cost_micro_usd ?? 0, locale)} / {formatUsd(session.key.max_cost_micro_usd, locale)}</span>{/if}
      {#if session.key.expires_at}<span class="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted">{tr('Expires')} {session.key.expires_at.slice(0, 10)}</span>{/if}
    </div>
  </div>
  <div class="heading-actions">
    <div class="inline-flex gap-1 rounded-lg border border-line bg-surface-sunken p-1" role="group" aria-label={tr('Time range')}>
      {#each ranges as option (option)}
        <button type="button" aria-pressed={store.range === option} class="rounded-md px-2.5 py-1 text-xs font-semibold {store.range === option ? 'bg-accent text-accent-contrast' : 'bg-transparent text-muted'}" onclick={() => store.pickRange(option)}>{tr(option)}</button>
      {/each}
    </div>
    <Button class="action-button" type="button" onclick={() => void store.exportUsage('json')} disabled={store.loading}>{tr('Export JSON')}</Button>
    <Button class="action-button" type="button" onclick={store.load} disabled={store.loading}>{tr('Refresh')}</Button>
    <Button class="action-button" type="button" onclick={() => void store.exportJson(session.key.id)}>{tr('Export JSON')}</Button>
    <Button class="action-button" type="button" onclick={onSignOut}>{tr('Sign out')}</Button>
  </div>
</div>

{#if store.errorMessage}
  <section class="course-card surface" role="alert"><p class="card-subtitle">{store.errorMessage}</p><div class="modal-actions"><Button class="page-action" type="button" onclick={store.load}>{tr('Retry')}</Button></div></section>
{:else if store.loading && !store.stats}
  <section class="grid grid-cols-2 gap-3 max-nav:grid-cols-1" aria-label={tr('Loading')}><div class="h-24 rounded-lg border border-line bg-surface"></div><div class="h-24 rounded-lg border border-line bg-surface"></div></section>
{:else if store.stats}
  <div class="page-surface flex flex-col gap-3">
    <section class="grid grid-cols-5 gap-2.5 max-[1100px]:grid-cols-3 max-[640px]:grid-cols-1" aria-label={tr('Key statistics')}>
      <div class="rounded-lg border border-line bg-surface p-3"><p class="m-0 text-xs text-muted">{tr('Total Requests')}</p><strong class="block text-xl tabular-nums text-ink">{formatCount(store.stats.summary.total_requests, locale)}</strong></div>
      <div class="rounded-lg border border-line bg-surface p-3"><p class="m-0 text-xs text-muted">{tr('Success Rate')}</p><strong class="block text-xl tabular-nums text-ink">{Math.round(store.stats.summary.success_rate * 1000) / 10}%</strong>{#if store.stats.summary.failed_requests > 0}<small class="text-xs tabular-nums text-accent-strong">{formatCount(store.stats.summary.failed_requests, locale)} {tr('failed')}</small>{/if}</div>
      <div class="rounded-lg border border-line bg-surface p-3"><p class="m-0 text-xs text-muted">{tr('Total Tokens')}</p><strong class="block text-xl tabular-nums text-ink">{formatCount(store.stats.summary.total_tokens, locale)}</strong><small class="text-xs tabular-nums text-muted">{tr('In')} {formatCount(store.stats.summary.input_tokens, locale)} · {tr('Out')} {formatCount(store.stats.summary.output_tokens, locale)} · {tr('Cached')} {formatCount(store.stats.summary.cached_tokens, locale)}</small></div>
      <div class="rounded-lg border border-line bg-surface p-3"><p class="m-0 text-xs text-muted">{tr('Estimated Cost')}</p><strong class="block text-xl tabular-nums text-ink">{formatCostMicroUsd(store.stats.summary.total_cost_micro_usd)}</strong></div>
      <div class="rounded-lg border border-line bg-surface p-3"><p class="m-0 text-xs text-muted">{tr('Average Latency')}</p><strong class="block text-xl tabular-nums text-ink">{Math.round(store.stats.summary.avg_latency_ms)}</strong><small class="text-xs text-muted">ms</small></div>
    </section>

    <div class="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
      <section class="rounded-lg border border-line bg-surface" aria-labelledby="portal-models">
        <h2 id="portal-models" class="m-0 border-b border-line px-3 py-2.5 text-sm font-semibold text-ink">{tr('Model breakdown')}</h2>
        {#if store.stats.models.length}
          <div class="grid">
            {#each store.stats.models as row (row.model)}
              <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-line px-3 py-2 last:border-b-0">
                <span class="min-w-0 truncate text-xs text-ink">{row.model}</span>
                <span class="tabular-nums text-xs text-muted">{formatCount(row.requests, locale)} · {formatCount(row.total_tokens, locale)}</span>
              </div>
            {/each}
          </div>
        {:else}
          <p class="m-0 px-3 py-6 text-center text-xs text-muted">{tr('No usage recorded yet.')}</p>
        {/if}
      </section>

      <section class="rounded-lg border border-line bg-surface" aria-labelledby="portal-requests">
        <h2 id="portal-requests" class="m-0 border-b border-line px-3 py-2.5 text-sm font-semibold text-ink">{tr('Recent requests')}</h2>
        {#if store.stats.recent_requests.length}
          <div class="grid">
            {#each store.stats.recent_requests as row (row.id)}
              <div class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-line px-3 py-2 last:border-b-0">
                <span class="rounded-full border px-1.5 py-0.5 text-xs font-semibold tabular-nums {statusTone(row.status_code)}">{row.status_code}</span>
                <span class="min-w-0 truncate text-xs text-ink">{row.model}</span>
                <span class="tabular-nums text-xs text-muted">{Math.round(row.latency_ms)} ms</span>
              </div>
            {/each}
          </div>
        {:else}
          <p class="m-0 px-3 py-6 text-center text-xs text-muted">{tr('No requests yet.')}</p>
        {/if}
      </section>
    </div>
  </div>
{/if}
</div>
