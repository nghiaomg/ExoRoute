<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Button from '../../components/ui/Button.svelte';
  import { ArrowUpRight, Check, Copy, Info, LoaderCircle, PlugZap, Trash2 } from '@lucide/svelte';
  import { labelAuthType, labelProtocol, protocolBadgeClass } from '../../lib/labels';
  import { formatCount } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
  import ProviderAvatar from './ProviderAvatar.svelte';
  import { createProviderDetailHeaderStore } from './provider-detail-header.store.svelte';
  interface Props { provider: Provider; tr: Translate; locale: Locale; combos: GatewayCombo[]; stats: ProviderBreakdown | null; onBack: () => void; onToggle: (enabled: boolean) => Promise<void>; onEdit: () => void; onManageKeys: () => void; onDelete: () => void; onNavigateToCombo: (id: string) => void }
  let { provider, tr, locale, combos, stats, onBack, onToggle, onEdit, onManageKeys, onDelete, onNavigateToCombo }: Props = $props();
  const store = createProviderDetailHeaderStore(() => tr, () => provider, () => combos, () => stats, (enabled) => onToggle(enabled));
  onMount(() => { store.mount(); });
  onDestroy(() => { store.dispose(); });
</script>
<nav class="detail-breadcrumb" aria-label={tr('Providers')}><button type="button" onclick={onBack}>{tr('Providers')}</button><span aria-hidden="true">/</span><strong aria-current="page">{provider.name}</strong></nav>
<header class="detail-header">
  <div class="detail-main">
    <ProviderAvatar name={provider.name} logoUrl={provider.logo_url} adapterId={provider.adapter_id} providerId={provider.id} className="detail-avatar" />
    <div class="detail-identity">
      <div class="detail-title-row"><h1>{provider.name}</h1><code>{provider.id}</code>
        <span class="switch-wrap" role="switch" aria-checked={provider.enabled} aria-label={tr(provider.enabled ? 'Enabled' : 'Disabled')}>
          <input class="switch-input" type="checkbox" checked={provider.enabled} disabled={store.toggling} aria-label={tr(provider.enabled ? 'Enabled' : 'Disabled')} onchange={() => void store.toggleEnabled()} />
          <span class="switch" class:on={provider.enabled} aria-hidden="true"><i></i></span><span>{tr(provider.enabled ? 'Enabled' : 'Disabled')}</span>
        </span>
      </div>
      <div class="detail-url"><span title={provider.base_url}>{provider.base_url}</span><Button class="mini-add" type="button" aria-label={tr('Copy URL')} onclick={store.copyBaseUrl}><Copy size={13} />{store.copiedUrl ? tr('URL copied') : tr('Copy URL')}</Button></div>
      <div class="detail-badges"><span class="protocol-pill {protocolBadgeClass(provider.preferred_protocol)}">{labelProtocol(provider.preferred_protocol, tr)}</span><span class="detail-badge">{labelAuthType(provider.auth_type || 'none', tr)}</span><span class="detail-badge">{tr('Model prefix')}: <code>{store.prefix}</code></span>
        {#if provider.invalid_api_key_count}<span class="detail-badge warn">{provider.invalid_api_key_count} {tr('Invalid keys')}</span>{/if}
      </div>
    </div>
  </div>
  <div class="detail-actions max-[720px]:[&_button]:min-h-11 max-[720px]:[&_button]:flex-1">
    <Button class="secondary-button compact" size="compact" type="button" disabled={store.testing || store.toggling} onclick={store.testConnection}><PlugZap size={14} />{store.testing ? tr('Testing connection') : tr('Test connection')}</Button>
    <Button class="secondary-button compact" size="compact" type="button" onclick={onEdit}>{tr('Provider Configurations')}</Button>
    {#if provider.capabilities?.api_keys === true}<Button class="secondary-button compact" size="compact" type="button" onclick={onManageKeys}>{tr('Manage keys')}</Button>{/if}
    <span class="detail-actions-divider" aria-hidden="true"></span>
    <Button class="detail-delete-btn" size="compact" type="button" title={tr('Delete {name}', { name: provider.name })} onclick={onDelete}><Trash2 size={14} />{tr('Delete provider')}</Button>
  </div>
  {#if store.testResult}<p class="connection-result" class:ok={store.testResult === 'ok'} class:fail={store.testResult === 'fail'} role="status">{store.testResult === 'ok' ? '✓' : '✕'} {store.testDetail}</p>{/if}
  <div class="telemetry-strip" aria-label={tr('Provider telemetry')}>
    <div><span>{tr('Requests')}</span><strong>{stats ? formatCount(stats.requests, locale) : '—'}</strong></div>
    <div><span>{tr('Success rate')}</span><strong>{store.successRate == null ? '—' : store.successRate + '%'}</strong></div>
    <div>
      <span class="telemetry-label">{tr('Average latency')}<span class="telemetry-tooltip" role="img" aria-label={tr('Latency covers the full upstream response, including streaming time.')} title={tr('Latency covers the full upstream response, including streaming time.')}><Info size={12} aria-hidden="true" /></span></span>
      <strong>{stats ? formatCount(Math.round(stats.average_latency_ms), locale) + ' ms' : '—'}</strong>
    </div>
    <div class="combo-cell"><span>{tr('Dependent combos')}</span>
      {#if store.dependentCombos.length}<div class="combo-pills">{#each store.dependentCombos as combo (combo.id)}<button type="button" aria-label={tr('Open dependent combo {name}', { name: combo.name })} title={tr('Open dependent combo {name}', { name: combo.name })} onclick={() => onNavigateToCombo(combo.id)}>{combo.name}<ArrowUpRight size={11} aria-hidden="true" /></button>{/each}</div>
      {:else}<strong class="none">{tr('No dependent combos')}</strong>{/if}
    </div>
  </div>
</header>

<style>
.detail-breadcrumb { display:flex; align-items:center; gap: 6px; font-size: 12px; color:var(--ink-2); }
  .detail-breadcrumb button { border:0; background:transparent; color:var(--accent); cursor:pointer; font-size: 12px; padding: 0; }
  .detail-breadcrumb strong { color:var(--ink); }
  .detail-header { display:grid; gap: 12px; padding: 16px 20px; border:1px solid var(--rule); border-radius:14px; background:var(--surface); }
  .detail-header, .detail-identity { min-width: 0; }
  .detail-main { display:flex; gap: 12px; align-items:flex-start; min-width:0; }
  .detail-identity { display:grid; gap: 6px; min-width:0; flex:1; }
  .detail-title-row { display:flex; flex-wrap:wrap; align-items:center; gap: 8px; }
  .detail-title-row h1 { margin: 0; font:700 22px var(--font); color:var(--ink); }
  .detail-title-row code { padding: 3px 6px; border-radius:6px; background:color-mix(in srgb, var(--accent) 10%, var(--surface)); color:var(--accent); font:12px var(--mono); }
  .detail-url { display:flex; flex-wrap:wrap; align-items:center; gap: 6px; min-width:0; font-size: 12px; color:var(--ink-2); }
  .detail-url span { flex: 1 1 240px; max-width:min(520px, 100%); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .detail-url :global(.mini-add) { color:var(--accent); border-color:var(--rule-strong); }
  .detail-url :global(.mini-add:hover:not(:disabled)) { background:var(--accent-tint); }
  .detail-badges { display:flex; flex-wrap:wrap; gap: 6px; }
  .detail-badge { display:inline-flex; gap: 4px; align-items:center; padding: 3px 8px; border:1px solid var(--rule); border-radius:6px; background:var(--surface-2); color:var(--ink-2); font-size: 12px; }
  .detail-badge.warn { color:var(--accent); }
  .detail-badge code { font-family:var(--mono); }
  .detail-actions { display:flex; flex-wrap:wrap; gap: 6px; }
  .detail-actions-divider { width:1px; align-self:stretch; margin:0 2px; background:var(--rule); }
  .detail-actions :global(button) { transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease; }
  .detail-actions :global(button:hover:not(:disabled)) { background:var(--hover); color:var(--accent); border-color:var(--rule-strong); }
  .detail-actions :global(button:focus-visible) { outline:2px solid var(--accent); outline-offset:2px; }
  .detail-actions :global(button) { min-height:30px; padding: 0 8px; gap: 4px; font-size: 12px; line-height:1.2; }
  .detail-actions :global(.detail-delete-btn:hover:not(:disabled)), .detail-actions :global(.danger:hover:not(:disabled)) { background:var(--fail-bg); color:var(--fail); border-color:color-mix(in srgb, var(--fail) 35%, var(--rule)); }
  .switch-wrap { position:relative; display:inline-flex; align-items:center; gap: 4px; font-size: 12px; color:var(--ink-2); cursor:pointer; }
  .switch-input { position:absolute; opacity:0; width:0; height:0; pointer-events:none; }
  .switch-input:focus-visible + .switch { outline:2px solid var(--accent); outline-offset:2px; }
  .switch { display:inline-flex; align-items:center; width:30px; height:17px; padding: 2px; border:1px solid var(--rule); border-radius:999px; background:var(--surface); }
  .switch i { width:11px; height:11px; border-radius:50%; background:var(--ink-2); transition:transform .15s; }
  .switch.on { border-color:var(--ok); background:color-mix(in srgb, var(--ok) 18%, var(--surface)); }
  .switch.on i { transform:translateX(13px); background:var(--ok); }
  .connection-result { margin: 0; font-size: 12px; } .connection-result.ok { color:var(--ok); } .connection-result.fail { color:var(--accent); }
  .telemetry-strip { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.6fr); gap: 8px; padding-top: 10px; border-top:1px solid var(--rule); }
  .telemetry-strip > div { display:grid; gap: 3px; min-width:0; }
  .telemetry-strip span { color:var(--ink-2); font-size: 11px; }
  .telemetry-label { display:inline-flex; align-items:center; gap: 4px; }
  .telemetry-tooltip { display:inline-flex; color:var(--ink-3); cursor:help; }
  .telemetry-tooltip:hover, .telemetry-tooltip:focus-visible { color:var(--accent); }
  .telemetry-strip strong { color:var(--ink); font-size: 13px; font-variant-numeric:tabular-nums; }
  .telemetry-strip strong.none { font-size: 11px; font-weight:500; color:var(--ink-2); }
  .combo-pills { display:flex; flex-wrap:wrap; gap: 4px; }
  .combo-pills button { display:inline-flex; align-items:center; gap: 3px; padding: 2px 6px; border:1px solid var(--rule); border-radius:999px; background:var(--surface-2); color:var(--accent); font-size: 11px; cursor:pointer; transition: background-color 120ms ease, border-color 120ms ease; }
  .combo-pills button:hover, .combo-pills button:focus-visible { background:var(--accent-tint); border-color:var(--accent); outline: none; }
  @media (max-width:900px){ .telemetry-strip { grid-template-columns:repeat(2,minmax(0,1fr)); } .detail-header { padding: 12px; } }
  @media (max-width:560px){ .telemetry-strip { grid-template-columns:1fr; } .detail-main { flex-direction:column; } .detail-actions-divider { display:none; } }
</style>
