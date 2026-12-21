<script lang="ts">
  import { Activity, CircleAlert, LoaderCircle, RefreshCw } from '@lucide/svelte';
  import Button from '../../components/ui/Button.svelte';
  import { formatCount, formatPercent, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { ProviderHealthState } from './provider-detail.store.svelte';

  let { health, tr, locale, onRetry }: {
    health: ProviderHealthState; tr: Translate; locale: Locale; onRetry: () => void;
  } = $props();
  const stats = $derived(health.status === 'ready' ? health.stats : null);
  const successful = $derived(stats ? Math.max(0, Math.min(stats.requests, stats.successes)) : 0);
  const failed = $derived(stats ? stats.requests - successful : 0);
  const rate = $derived(stats?.requests ? successful / stats.requests * 100 : 0);
</script>

<section class="min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-5" aria-label={tr('Health (24h)')} aria-busy={health.status === 'loading'}>
  <header class="mb-5 flex flex-wrap items-center justify-between gap-2">
    <h2 class="flex items-center gap-2 text-base font-semibold"><Activity size={18} class="text-muted" />{tr('Health (24h)')}</h2>
    {#if health.status === 'ready' && health.partial}
      <span class="rounded-full bg-warn/10 px-2.5 py-1 text-xs font-medium text-warn">{tr('Partial data')}</span>
    {/if}
  </header>

  {#if health.status === 'loading'}
    <p class="flex items-center gap-2 rounded-lg bg-surface-sunken p-4 text-sm text-muted" role="status"><LoaderCircle size={16} class="animate-spin motion-reduce:animate-none" />{tr('Loading')}</p>
  {:else if health.status === 'error'}
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-fail/10 p-4">
      <p class="flex items-center gap-2 text-sm text-fail" role="alert"><CircleAlert size={16} />{tr('Could not load requests.')}</p>
      <Button type="button" size="compact" onclick={onRetry}><RefreshCw size={14} />{tr('Retry')}</Button>
    </div>
  {:else if stats && stats.requests > 0}
    <dl class="flex flex-wrap items-end justify-between gap-3">
      <div><dt class="text-sm text-muted">{tr('Success rate')}</dt><dd class="text-3xl font-semibold tracking-tight tabular-nums">{formatPercent(rate, locale)}</dd></div>
      <div><dt class="text-sm text-muted">{tr('Requests')}</dt><dd class="text-xl font-semibold tabular-nums">{formatCount(stats.requests, locale)}</dd></div>
    </dl>
    <div class="my-4 flex h-2.5 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
      {#if successful > 0}<span class="bg-ok" style:flex-grow={successful}></span>{/if}
      {#if failed > 0}<span class="bg-fail" style:flex-grow={failed}></span>{/if}
    </div>
    <dl class="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div class="flex items-center gap-2"><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-ok" aria-hidden="true"></span>{tr('Successful')}</dt><dd class="font-semibold tabular-nums">{formatCount(successful, locale)}</dd></div>
      <div class="flex items-center gap-2"><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-fail" aria-hidden="true"></span>{tr('Failed')}</dt><dd class="font-semibold tabular-nums">{formatCount(failed, locale)}</dd></div>
    </dl>
  {:else}
    <p class="rounded-lg bg-surface-sunken p-4 text-sm text-muted">{tr(health.partial ? 'No data in this window' : 'No requests recorded yet')}</p>
  {/if}
</section>
