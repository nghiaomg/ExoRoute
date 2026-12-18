<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Button from '../../components/ui/Button.svelte';
  import { Check, Copy, LoaderCircle, PlugZap, Trash2 } from '@lucide/svelte';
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
  <div class="detail-actions">
    <Button class="secondary-button compact" size="compact" type="button" disabled={store.testing || store.toggling} onclick={store.testConnection}><PlugZap size={14} />{store.testing ? tr('Testing connection') : tr('Test connection')}</Button>
    <Button class="secondary-button compact" size="compact" type="button" onclick={onEdit}>{tr('Provider Configurations')}</Button>
    {#if provider.capabilities?.api_keys === true}<Button class="primary-button compact" size="compact" type="button" onclick={onManageKeys}>{tr('Manage keys')}</Button>{/if}
    <Button class="detail-delete-btn" size="compact" type="button" title={tr('Delete {name}', { name: provider.name })} onclick={onDelete}><Trash2 size={14} />{tr('Delete provider')}</Button>
  </div>
  {#if store.testResult}<p class="connection-result" class:ok={store.testResult === 'ok'} class:fail={store.testResult === 'fail'} role="status">{store.testResult === 'ok' ? '✓' : '✕'} {store.testDetail}</p>{/if}
  <div class="telemetry-strip" aria-label={tr('Provider telemetry')}>
    <div><span>{tr('Requests')}</span><strong>{stats ? formatCount(stats.requests, locale) : '—'}</strong></div>
    <div><span>{tr('Success rate')}</span><strong>{store.successRate == null ? '—' : store.successRate + '%'}</strong></div>
    <div><span>{tr('Average latency')}</span><strong>{stats ? formatCount(Math.round(stats.average_latency_ms), locale) + ' ms' : '—'}</strong></div>
    <div class="combo-cell"><span>{tr('Dependent combos')}</span>
      {#if store.dependentCombos.length}<div class="combo-pills">{#each store.dependentCombos as combo (combo.id)}<button type="button" onclick={() => onNavigateToCombo(combo.id)}>{combo.name}</button>{/each}</div>
      {:else}<strong class="none">{tr('No dependent combos')}</strong>{/if}
    </div>
  </div>
</header>
