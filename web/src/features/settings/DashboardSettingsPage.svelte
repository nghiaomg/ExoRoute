<script lang="ts">
  import { onMount } from 'svelte';
  import { Cpu, Database, Palette, Server, SlidersHorizontal, Sparkles } from '@lucide/svelte';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Translate } from '../../lib/format';
  import type { ThemeId, ThemePreference } from '../../lib/theme';
  import AppearancePanel from './AppearancePanel.svelte';
  import DatabaseBackupPanel from './DatabaseBackupPanel.svelte';
  import DatabaseStepUpDialog from './DatabaseStepUpDialog.svelte';
  import GatewayResourceLimitsPanel from './GatewayResourceLimitsPanel.svelte';
  import OperationalSettingsPanel from './OperationalSettingsPanel.svelte';
  import OutputStylesPanel from './OutputStylesPanel.svelte';
  import WebhookAlertPanel from './WebhookAlertPanel.svelte';
  import { createSettingsStore, type SettingsTab } from './settings.store.svelte';
  import { focusElementById } from '../../lib/browser';
  import './settings-v2.css';

  interface Props { tr: Translate; theme: ThemeId; themePreference: ThemePreference; onThemeChange: (id: ThemeId) => void; onThemePreferenceChange: (preference: ThemePreference) => void; onNavigate: (page: DashboardPage) => void; onAuthenticationReset: () => void }
  let { tr, theme, themePreference, onThemeChange, onThemePreferenceChange, onNavigate, onAuthenticationReset }: Props = $props();
  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Server }> = [
    { id: 'server', label: 'Server & Security', icon: Server },
    { id: 'operational', label: 'Operational settings', icon: SlidersHorizontal },
    { id: 'resources', label: 'Gateway resource limits', icon: Cpu },
    { id: 'output-styles', label: 'Output styles', icon: Sparkles },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'backup', label: 'Database backup', icon: Database },
  ];
  const store = createSettingsStore(() => tr);
  onMount(() => { store.mount(); });
  function moveTabFocus(event: KeyboardEvent, index: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    store.selectTab(tabs[nextIndex].id);
    focusElementById(`settings-tab-${tabs[nextIndex].id}`);
  }
</script>

<div class="settings-view settings-shell page-head"><div><h1>{tr('Settings')}</h1><p class="lede">{tr('Runtime information and public gateway configuration.')}</p></div></div>
<div class="tabs settings-tabs" role="tablist" aria-label={tr('Settings')}>{#each tabs as tab, index (tab.id)}<button id={`settings-tab-${tab.id}`} class="tab" type="button" role="tab" aria-selected={store.activeTab === tab.id} tabindex={store.activeTab === tab.id ? 0 : -1} onclick={() => store.selectTab(tab.id)} onkeydown={(event) => moveTabFocus(event, index)}><tab.icon size={14} />{tr(tab.label)}</button>{/each}</div>

{#if store.error}<div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.loadPublicSettings()}>{tr('Retry')}</button></div>
{:else if store.loading}<p class="empty">{tr('Loading…')}</p>
{:else}
  {#if store.activeTab === 'server'}
    <dl class="metrics"><div class="metric"><dt>{tr('Listen port')}</dt><dd class="mono">{store.host}:{store.port}</dd></div><div class="metric"><dt>{tr('Auth Required')}</dt><dd>{store.authState}</dd></div><div class="metric"><dt>{tr('Resource limits')}</dt><dd>—</dd></div><div class="metric"><dt>LMDB</dt><dd class="mono">{store.dbPath.split(/[/]/).pop()}</dd></div></dl>
    <div class="grid-2 tab-panel">
      <section class="panel surface--pad settings-card"><div class="sec-head"><div><h2>{tr('Server')}</h2><p>{tr('Bind address and request limits. Bind settings require a restart and are read-only here.')}</p></div></div><div class="field-row"><label class="field"><span>{tr('Host')}</span><input class="input" type="text" value={store.host} readonly /></label><label class="field"><span>{tr('Port')}</span><input class="input" type="text" value={store.port} readonly /></label><label class="field span-2"><span>{tr('database_path')}</span><input class="input" type="text" value={store.dbPath} readonly /></label></div></section>
      <section class="panel surface--pad"><div class="sec-head"><div><h2>{tr('Auth & security')}</h2><p>{tr('Admin API throttling and password management.')}</p></div></div><div class="actions"><button class="btn" type="button" onclick={() => (store.pwOpen = true)}>{tr('Change admin password')}</button><button class="btn" type="button" onclick={() => store.selectTab('operational')}>{tr('Operational settings')}</button></div></section>
      <section class="panel surface--pad"><div class="sec-head"><div><h2>{tr('Logging & telemetry')}</h2><p>{tr('Request log retention stored in LMDB.')}</p></div></div><div class="actions"><button class="btn" type="button" onclick={() => onNavigate('requests')}>{tr('View request logs')}</button><button class="btn btn--danger" type="button" onclick={store.deleteLogs}>{tr('Delete all request logs')}</button></div></section>
      <WebhookAlertPanel {tr} />
    </div>
  {:else if store.activeTab === 'operational'}<OperationalSettingsPanel {tr} refreshToken={store.panelRefreshToken} />
  {:else if store.activeTab === 'resources'}<GatewayResourceLimitsPanel {tr} refreshToken={store.panelRefreshToken} />
  {:else if store.activeTab === 'output-styles'}<OutputStylesPanel {tr} refreshToken={store.panelRefreshToken} />
  {:else if store.activeTab === 'appearance'}<AppearancePanel {tr} {theme} {themePreference} onThemeChange={onThemeChange} onThemePreferenceChange={onThemePreferenceChange} />
  {:else if store.activeTab === 'backup'}<DatabaseBackupPanel {tr} onAuthenticationReset={onAuthenticationReset} onImported={store.databaseImported} />{/if}
{/if}

<DatabaseStepUpDialog open={store.deleteLogsStepUpOpen} operation="delete-logs" {tr} onClose={() => (store.deleteLogsStepUpOpen = false)} onAuthorized={store.runDeleteLogsAuthorized} />
<dialog class="modal" open={store.pwOpen} onclose={() => (store.pwOpen = false)}><form onsubmit={store.submitPassword}><div class="modal-head"><div><h2>{tr('Change admin password')}</h2><p>{tr('Requires your current password.')}</p></div></div><div class="modal-body"><label class="field"><span>{tr('Current password')}</span><input class="input" type="password" required autocomplete="current-password" bind:value={store.pwCurrent} /></label><label class="field"><span>{tr('New password')}</span><input class="input" type="password" required autocomplete="new-password" bind:value={store.pwNew} /></label></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.pwOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="submit">{tr('Change password')}</button></div></form></dialog>
