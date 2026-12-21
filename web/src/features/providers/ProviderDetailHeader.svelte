<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Button from '../../components/ui/Button.svelte';
  import { ArrowUpRight, Copy, Info, PlugZap, Trash2, Settings, Users, KeyRound } from '@lucide/svelte';
  import { labelAuthType, labelProtocol } from '../../lib/labels';
  import { formatCount } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
  import ProviderAvatar from './ProviderAvatar.svelte';
  import { createProviderDetailHeaderStore } from './provider-detail-header.store.svelte';
  interface Props { provider: Provider; tr: Translate; locale: Locale; combos: GatewayCombo[]; stats: ProviderBreakdown | null; onBack: () => void; onToggle: (enabled: boolean) => Promise<void>; onEdit: () => void; onManageKeys: () => void; onManageAccounts?: () => void; onDelete: () => void; onNavigateToCombo: (id: string) => void }
  let { provider, tr, locale, combos, stats, onBack, onToggle, onEdit, onManageKeys, onManageAccounts, onDelete, onNavigateToCombo }: Props = $props();
  const store = createProviderDetailHeaderStore(() => tr, () => provider, () => combos, () => stats, (enabled) => onToggle(enabled));
  onMount(() => { store.mount(); });
  onDestroy(() => { store.dispose(); });

  const protocolTone = (value?: string | null): string => {
    const p = (value ?? '').toLowerCase();
    if (p.includes('messages') || p.includes('anthropic')) return 'border-fail/30 bg-fail/10 text-fail';
    if (p.includes('responses')) return 'border-ok/30 bg-ok/10 text-ok';
    return 'border-accent/25 bg-accent-tint text-accent';
  };

  const isOAuth = $derived(provider.capabilities?.oauth_accounts === true);
  const authLabel = $derived(isOAuth ? tr(provider.capabilities?.api_keys ? 'OAuth + API key' : 'OAuth 2.0') : labelAuthType(provider.auth_type || 'none', tr));
  const actionButton = 'min-h-[30px] gap-1 px-2 text-xs leading-tight transition-colors hover:bg-hover hover:text-accent hover:border-[var(--rule-strong)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';
</script>

<nav class="mb-2 flex items-center gap-[7px] text-xs text-muted" aria-label={tr('Providers')}><button class="cursor-pointer border-0 bg-transparent p-0 text-xs text-inherit underline-offset-[3px] hover:underline" type="button" onclick={onBack}>{tr('Providers')}</button><span aria-hidden="true">/</span><strong class="font-medium text-ink" aria-current="page">{provider.name}</strong></nav>

<header class="grid min-w-0 gap-3 rounded-[14px] border border-[var(--rule)] bg-surface p-4 sm:p-5">
  <div class="flex min-w-0 items-start gap-3 max-[560px]:flex-col">
    <ProviderAvatar name={provider.name} logoUrl={provider.logo_url} adapterId={provider.adapter_id} providerId={provider.id} className="size-[42px] rounded-[10px] text-sm" />
    <div class="grid min-w-0 flex-1 gap-1.5">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="m-0 text-[22px] font-bold text-ink">{provider.name}</h1>
        <code class="rounded-md bg-accent/10 px-1.5 py-[3px] font-mono text-xs text-accent">{provider.id}</code>
        <span class="inline-flex cursor-pointer items-center gap-1 text-xs text-muted" role="switch" aria-checked={provider.enabled} aria-label={tr(provider.enabled ? 'Enabled' : 'Disabled')}>
          <input class="pointer-events-none absolute h-0 w-0 opacity-0" type="checkbox" checked={provider.enabled} disabled={store.toggling} aria-label={tr(provider.enabled ? 'Enabled' : 'Disabled')} onchange={() => void store.toggleEnabled()} />
          <span class={'inline-flex h-[17px] w-[30px] items-center rounded-full border p-0.5 transition-colors ' + (provider.enabled ? 'border-ok bg-ok/20' : 'border-[var(--rule)] bg-surface')} aria-hidden="true"><i class={'h-[11px] w-[11px] rounded-full transition-transform ' + (provider.enabled ? 'translate-x-[13px] bg-ok' : 'bg-muted')}></i></span>
          <span>{tr(provider.enabled ? 'Enabled' : 'Disabled')}</span>
        </span>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted">
        <span class="max-w-[min(520px,100%)] flex-[1_1_240px] truncate" title={provider.base_url}>{provider.base_url}</span>
        <Button class="border-[var(--rule-strong)] text-accent hover:bg-accent-tint" type="button" aria-label={store.copiedUrl ? tr('URL copied') : tr('Copy URL')} title={store.copiedUrl ? tr('URL copied') : tr('Copy URL')} onclick={store.copyBaseUrl}><Copy size={13} aria-hidden="true" /></Button>
      </div>
      <div class="mt-2 flex flex-wrap gap-1.5">
        <span class={'rounded-md border px-2 py-[3px] text-xs ' + protocolTone(provider.preferred_protocol)}>{labelProtocol(provider.preferred_protocol, tr)}</span>
        <span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-muted">{authLabel}</span>
        <span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-muted">{tr('Model prefix')}: <code class="font-mono">{store.prefix}</code></span>
        {#if provider.invalid_api_key_count}<span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-accent">{provider.invalid_api_key_count} {tr(isOAuth ? 'Invalid' : 'Invalid keys')}</span>{/if}
      </div>
    </div>
  </div>
  <div class="flex flex-wrap gap-1.5 max-[720px]:[&_button]:min-h-11 max-[720px]:[&_button]:flex-1">
    <Button variant="secondary" class={actionButton} size="compact" type="button" aria-label={store.testing ? tr('Testing connection') : tr('Test connection')} title={store.testing ? tr('Testing connection') : tr('Test connection')} disabled={store.testing || store.toggling} onclick={store.testConnection}><PlugZap size={14} aria-hidden="true" /></Button>
    <Button variant="secondary" class={actionButton} size="compact" type="button" aria-label={tr('Provider Configurations')} title={tr('Provider Configurations')} onclick={onEdit}><Settings size={14} aria-hidden="true" /></Button>
    {#if isOAuth && onManageAccounts}<Button variant="secondary" class={actionButton} size="compact" type="button" aria-label={tr('Manage accounts')} title={tr('Manage accounts')} onclick={onManageAccounts}><Users size={14} aria-hidden="true" /></Button>{:else if provider.capabilities?.api_keys === true}<Button variant="secondary" class={actionButton} size="compact" type="button" aria-label={tr('Manage keys')} title={tr('Manage keys')} onclick={onManageKeys}><KeyRound size={14} aria-hidden="true" /></Button>{/if}
    {#if provider.adapter_id === 'generic'}
      <span class="detail-actions-divider mx-0.5 w-px self-stretch bg-line max-[560px]:hidden" aria-hidden="true"></span>
      <Button variant="secondary" class={actionButton + ' hover:border-fail/35 hover:bg-fail/10 hover:text-fail'} size="compact" type="button" aria-label={tr('Delete {name}', { name: provider.name })} title={tr('Delete {name}', { name: provider.name })} onclick={onDelete}><Trash2 size={14} aria-hidden="true" /></Button>
    {/if}
  </div>

  {#if store.testResult}<p class={'m-0 text-xs ' + (store.testResult === 'ok' ? 'text-ok' : 'text-accent')} role="status">{store.testResult === 'ok' ? '✓' : '✕'} {store.testDetail}</p>{/if}

  <div class="grid grid-cols-3 gap-2 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] border-t border-[var(--rule)] pt-2.5 max-[900px]:grid-cols-2 max-[560px]:grid-cols-1" aria-label={tr('Provider telemetry')}>
    <div class="grid min-w-0 gap-[3px]"><span class="text-[11px] text-muted">{tr('Requests')}</span><strong class="text-[13px] tabular-nums text-ink">{stats ? formatCount(stats.requests, locale) : '—'}</strong></div>
    <div class="grid min-w-0 gap-[3px]"><span class="text-[11px] text-muted">{tr('Success rate')}</span><strong class="text-[13px] tabular-nums text-ink">{store.successRate == null ? '—' : store.successRate + '%'}</strong></div>
    <div class="grid min-w-0 gap-[3px]">
      <span class="inline-flex items-center gap-1 text-[11px] text-muted">{tr('Average latency')}<span class="inline-flex cursor-help text-text-dim hover:text-accent" role="img" aria-label={tr('Latency covers the full upstream response, including streaming time.')} title={tr('Latency covers the full upstream response, including streaming time.')}><Info size={12} aria-hidden="true" /></span></span>
      <strong class="text-[13px] tabular-nums text-ink">{stats ? formatCount(Math.round(stats.average_latency_ms), locale) + ' ms' : '—'}</strong>
    </div>
    <div class="grid min-w-0 gap-[3px]">
      <span class="text-[11px] text-muted">{tr('Dependent combos')}</span>
      {#if store.dependentCombos.length}
        <div class="flex flex-wrap gap-1">{#each store.dependentCombos as combo (combo.id)}<button class="inline-flex cursor-pointer items-center gap-[3px] rounded-full border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-accent transition-colors hover:border-accent hover:bg-accent-tint focus-visible:outline-none" type="button" aria-label={tr('Open dependent combo {name}', { name: combo.name })} title={tr('Open dependent combo {name}', { name: combo.name })} onclick={() => onNavigateToCombo(combo.id)}>{combo.name}<ArrowUpRight size={11} aria-hidden="true" /></button>{/each}</div>
      {:else}<strong class="text-[11px] font-medium text-muted">{tr('No dependent combos')}</strong>{/if}
    </div>
  </div>
</header>
