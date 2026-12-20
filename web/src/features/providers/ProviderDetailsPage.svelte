<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatCompactTokenTotal, formatCount } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import ProviderConfigDialog from './ProviderConfigDialog.svelte';
  import ProviderDetailHeader from './ProviderDetailHeader.svelte';
  import ProviderKeysCard from './ProviderKeysCard.svelte';
  import ProviderModelCatalog from './ProviderModelCatalog.svelte';
  import ProviderModelRouting from './ProviderModelRouting.svelte';
  import { createProviderDetailStore } from './provider-detail.store.svelte';
  import './provider-detail-v2.css';

  interface Props { provider: Provider; tr: Translate; locale: Locale; onBack: () => void; onManageKeys: (provider: Provider) => void; onProviderChanged: () => void; onProviderUpdated: (provider: Provider) => void; onDelete: (provider: Provider) => void; onNavigateToCombo?: (id: string) => void }
  let { provider, tr, locale, onBack, onManageKeys, onProviderChanged, onProviderUpdated, onDelete, onNavigateToCombo = () => {} }: Props = $props();
  const store = createProviderDetailStore(() => tr, () => provider, () => onProviderChanged(), (updated) => onProviderUpdated(updated));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });

  type DetailTab = 'overview' | 'keys' | 'models' | 'routing' | 'test' | 'settings';
  const tabLabels: Record<DetailTab, string> = { overview: 'Overview', keys: 'API keys', models: 'Models', routing: 'Routing', test: 'Test model', settings: 'Settings' };
  const tabs = Object.keys(tabLabels) as DetailTab[];
  let activeTab = $state<DetailTab>('overview');
  const stats = $derived(store.providerStats);
  const keyCount = $derived(provider.api_key_count ?? 0);
  const modelCount = $derived(provider.model_count ?? 0);
</script>

<div class="stack provider-detail-page">
  {#if store.isFreebuff}<div class="banner banner--warn" role="alert"><div class="banner-body"><strong>{tr('Account Ban Risk Warning')}</strong><p>{tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}</p></div></div>{/if}

  <dl class="metrics">
    <div class="metric"><dt>{tr('Requests')}</dt><dd>{stats ? formatCount(stats.requests, locale) : '—'}</dd><p class="sub">{keyCount} {tr('API keys')}</p></div>
    <div class="metric"><dt>{tr('Token volume')}</dt><dd>{stats ? formatCompactTokenTotal(stats.input_tokens + stats.output_tokens, locale) : '—'}</dd><p class="sub">{modelCount} {tr('Models')}</p></div>
    <div class="metric"><dt>{tr('Average latency')}</dt><dd>{stats ? formatCount(Math.round(stats.average_latency_ms), locale) : '—'}<small>ms</small></dd><p class="sub">{provider.model_prefix ?? '—'}</p></div>
    <div class="metric"><dt>{tr('Error rate')}</dt><dd>{stats ? `${Math.max(0, Math.round((100 - stats.success_rate) * 10) / 10)}%` : '—'}</dd><p class="sub">{stats ? formatCount(stats.requests - stats.successes, locale) : '—'} {tr('Failed')}</p></div>
  </dl>

  <div class="tabs-bar">
    <div class="tabs" role="tablist" aria-label={tr('Provider details')}>
      {#each tabs as tab (tab)}<button class="tab" type="button" role="tab" id="tab-{tab}" aria-selected={activeTab === tab} onclick={() => (activeTab = tab)}>{tr(tabLabels[tab])}</button>{/each}
    </div>
  </div>

  <div class="tab-panel" role="tabpanel" aria-labelledby="tab-{activeTab}">
    {#if activeTab === 'overview'}
      <div class="split">
        <div class="stack" style="gap:24px">
          <section class="panel" aria-label={tr('Connection info')}>
            <div class="sec-head"><div><h2>{tr('Connection info')}</h2><p>{tr('Base URL')}</p></div></div>
            <dl class="kv">
              <div><dt>{tr('Base URL')}</dt><dd class="mono wrap">{provider.base_url}</dd></div>
              <div><dt>{tr('Protocol')}</dt><dd>{provider.preferred_protocol}</dd></div>
              <div><dt>{tr('Model prefix')}</dt><dd class="mono">{provider.model_prefix ?? '—'}</dd></div>
              <div><dt>{tr('Auth')}</dt><dd>{provider.auth_type}</dd></div>
              <div><dt>{tr('Created')}</dt><dd>{'created_at' in provider ? String(provider.created_at ?? '—') : '—'}</dd></div>
            </dl>
            <div class="code-block mt-16"><pre>curl {provider.base_url}/chat/completions \n  -H "Authorization: Bearer &lt;key&gt;" \n  -H "Content-Type: application/json"</pre></div>
          </section>
          <section class="panel" aria-label={tr('Recent requests')}>
            <div class="sec-head"><div><h2>{tr('Recent requests')}</h2><p>{tr('No requests recorded yet')}</p></div></div>
            <div class="table-wrap"><table><thead><tr><th>{tr('Time')}</th><th>{tr('Status')}</th><th>{tr('Model')}</th></tr></thead><tbody><tr><td colspan="3" class="empty">{tr('No requests recorded yet')}</td></tr></tbody></table></div>
          </section>
        </div>
        <div class="stack" style="gap:24px">
          <section class="panel" aria-label={tr('Health (24h)')}>
            <div class="sec-head"><div><h2>{tr('Health (24h)')}</h2></div></div>
            <div class="bars health-bars" role="img" aria-label={tr('Health (24h)')}>{#each Array(12) as _, index (index)}<span style="--h:{20 + ((index * 17) % 70)}%;--i:{index}"></span>{/each}</div>
            <div class="axis"><span>00:00</span><span>12:00</span><span>23:00</span></div>
          </section>
          <section class="panel" aria-label={tr('Quota')}>
            <div class="sec-head"><div><h2>{tr('Quota')}</h2><p>{tr('No requests recorded yet')}</p></div></div>
            <div class="kv"><div><dt>{tr('Requests')}</dt><dd>{stats ? formatCount(stats.requests, locale) : '—'}</dd></div></div>
          </section>
        </div>
      </div>
    {:else if activeTab === 'keys'}
      <div class="surface surface--pad stack" style="gap:16px"><section class="panel"><ProviderKeysCard {provider} {tr} {locale} refreshToken={store.keysRefresh} onProviderChanged={store.handleProviderChanged} onAddKey={() => onManageKeys(provider)} /></section></div>
    {:else if activeTab === 'models'}
      <div class="surface surface--pad stack" style="gap:16px"><ProviderModelCatalog {provider} open={true} {tr} onProviderChanged={onProviderChanged} /></div>
    {:else if activeTab === 'routing'}
      <div class="surface surface--pad stack" style="gap:16px"><ProviderModelRouting {provider} {tr} /></div>
    {:else if activeTab === 'test'}
      <div class="surface surface--pad stack" style="gap:16px"><h2>{tr('Test model')}</h2><p class="form-note">{tr('No requests recorded yet')}</p></div>
    {:else}
      <section class="surface surface--pad stack" style="gap:16px">
        <div class="sec-head"><div><h2>{tr('Provider settings')}</h2></div></div>
        <div class="kv"><div><dt>{tr('Base URL')}</dt><dd class="mono wrap">{provider.base_url}</dd></div><div><dt>{tr('Model prefix')}</dt><dd class="mono">{provider.model_prefix ?? '—'}</dd></div></div>
        <button class="btn btn--solid" type="button" onclick={() => (store.configDialogOpen = true)}>{tr('Provider settings')}</button>
      </section>
    {/if}
  </div>
</div>

<ProviderDetailHeader {provider} {tr} {locale} combos={store.combos} stats={stats} onBack={onBack} onToggle={store.toggleProvider} onEdit={() => (store.configDialogOpen = true)} onManageKeys={() => onManageKeys(provider)} onDelete={() => onDelete(provider)} {onNavigateToCombo} />
<ProviderConfigDialog bind:open={store.configDialogOpen} {provider} {tr} onClose={() => (store.configDialogOpen = false)} onProviderUpdated={onProviderUpdated} />
