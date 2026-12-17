<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import { onMount } from 'svelte';
  import { Cpu, Database, Palette, Server, SlidersHorizontal, Sparkles } from '@lucide/svelte';
  import Input from '../../components/ui/Input.svelte';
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

  interface Props {
    tr: Translate;
    theme: ThemeId;
    themePreference: ThemePreference;
    onThemeChange: (id: ThemeId) => void;
    onThemePreferenceChange: (preference: ThemePreference) => void;
    onNavigate: (page: DashboardPage) => void;
    onAuthenticationReset: () => void;
  }
  let { tr, theme, themePreference, onThemeChange, onThemePreferenceChange, onNavigate, onAuthenticationReset }: Props = $props();
  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Server }> = [
    { id: 'server', label: 'Server & Security', icon: Server },
    { id: 'operational', label: 'Operational settings', icon: SlidersHorizontal },
    { id: 'resources', label: 'Gateway resource limits', icon: Cpu },
    { id: 'output-styles', label: 'Output styles', icon: Sparkles },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'backup', label: 'Database backup', icon: Database },
  ];
  import './settings-v2.css';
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
    const next = tabs[nextIndex];
    store.selectTab(next.id);
    focusElementById(`settings-tab-${next.id}`);
  }
</script>

<style>
  .settings-summary { display:flex; flex-wrap:wrap; gap: 4px 12px; padding: 6px 10px; border:1px solid var(--line); border-radius:var(--radius-card); background:var(--surface); color:var(--muted); font-size: 12px; line-height:1.5; }
  .settings-summary strong { color:var(--ink); font-weight:600; }
</style>

<div class="settings-view">
  <div class="page-heading">
    <div class="heading-copy">
      <h1>{tr('Settings')}</h1>
      <p>{tr('Runtime information and public gateway configuration.')}</p>
    </div>
  </div>

  <div class="settings-nav-tabs" role="tablist" aria-label={tr('Settings')}>
    {#each tabs as tab, index (tab.id)}
      <Button
        id={`settings-tab-${tab.id}`}
        class="settings-nav-tab" stateClasses={{ active: store.activeTab === tab.id }}

        data-selected={store.activeTab === tab.id ? '' : undefined}
        type="button"
        role="tab"
        aria-selected={store.activeTab === tab.id}
        tabindex={store.activeTab === tab.id ? 0 : -1}
        onclick={() => store.selectTab(tab.id)}
        onkeydown={(event) => moveTabFocus(event, index)}
      >
        <tab.icon size={14} />
        <span>{tr(tab.label)}</span>
      </Button>
    {/each}
  </div>

  {#if store.error}
    <section class="course-card surface flex flex-col" role="alert">
      <div class="card-title-row"><h2>{store.error}</h2></div>
      <Button class="page-action" type="button" onclick={() => void store.loadPublicSettings()}>{tr('Retry')}</Button>
    </section>
  {:else if store.loading}
    <section class="course-card surface flex flex-col"><div class="empty-state">{tr('Loading…')}</div></section>
  {:else}
    {#if store.activeTab === 'server'}
      <section class="settings-summary" aria-label={tr('Settings overview')}>
        <span><strong class="tabular-nums">{store.host}:{store.port}</strong> {tr('Listen port')}</span>
        <span>{tr('Auth Required')}: <strong>{store.authState}</strong></span>
        <span>{tr('Resource limits')}</span>
        <span>LMDB · <strong>{store.dbPath.split(/[/]/).pop()}</strong></span>
      </section>

      <div class="grid grid-cols-2 gap-[12px] max-[1100px]:grid-cols-1">
        <section class="course-card surface flex flex-col" id="sec-server">
          <div class="card-title-row"><h2>{tr('Server')}</h2><span class="status complete">{tr('Running')}</span></div>
          <p class="card-subtitle">{tr('Bind address and request limits. Bind settings require a restart and are read-only here.')}</p>
          <div class="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3.5 max-nav:grid-cols-1">
            <label class="field">{tr('Host')}<Input type="text" value={store.host} readonly class="bg-surface-sunken! text-muted!" /></label>
            <label class="field">{tr('Port')}<Input type="text" value={store.port} readonly class="bg-surface-sunken! text-muted! tabular-nums" /></label>
            <label class="field col-span-full">{tr('database_path')}<Input type="text" value={store.dbPath} readonly class="bg-surface-sunken! text-muted!" /></label>
          </div>
        </section>

        <section class="course-card surface flex flex-col" id="sec-auth">
          <div class="card-title-row"><h2>{tr('Auth & security')}</h2><span class="status complete">{tr('Secure')}</span></div>
          <p class="card-subtitle">{tr('Admin API throttling and password management.')}</p>
          <div class="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3.5 max-nav:grid-cols-1">
            <div class="col-span-full">
              <Button class="page-action" type="button" onclick={() => (store.pwOpen = true)}><svg class="icon"><use href="#i-shield" /></svg> {tr('Change admin password')}</Button>
            </div>
            <div class="col-span-full">
              <Button class="page-action" type="button" onclick={() => store.selectTab('operational')}><svg class="icon"><use href="#i-arrow-right" /></svg> {tr('Operational settings')}</Button>
            </div>
          </div>
        </section>

        <section class="course-card surface flex flex-col" id="sec-logging">
          <div class="card-title-row"><h2>{tr('Logging & telemetry')}</h2></div>
          <p class="card-subtitle">{tr('Request log retention stored in LMDB.')}</p>
          <div class="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3.5 max-nav:grid-cols-1">
            <div class="col-span-full">
              <Button class="page-action" type="button" onclick={() => store.selectTab('operational')}><svg class="icon"><use href="#i-arrow-right" /></svg> {tr('Operational settings')}</Button>
              <Button class="page-action" type="button" onclick={() => onNavigate('requests')}><svg class="icon"><use href="#i-clipboard" /></svg> {tr('View request logs')}</Button>
            </div>
            <div class="col-span-full">
              <Button class="page-action danger" type="button" onclick={store.deleteLogs}>{tr('Delete all request logs')}</Button>
            </div>
          </div>
        </section>
        <WebhookAlertPanel {tr} />
      </div>
    {:else if store.activeTab === 'operational'}
      <OperationalSettingsPanel tr={tr} refreshToken={store.panelRefreshToken} />
    {:else if store.activeTab === 'resources'}
      <GatewayResourceLimitsPanel tr={tr} refreshToken={store.panelRefreshToken} />
    {:else if store.activeTab === 'output-styles'}
      <OutputStylesPanel tr={tr} refreshToken={store.panelRefreshToken} />
    {:else if store.activeTab === 'appearance'}
      <AppearancePanel {tr} {theme} {themePreference} onThemeChange={onThemeChange} onThemePreferenceChange={onThemePreferenceChange} />
    {:else if store.activeTab === 'backup'}
      <DatabaseBackupPanel {tr} onAuthenticationReset={onAuthenticationReset} onImported={store.databaseImported} />
    {/if}
  {/if}
</div>

<DatabaseStepUpDialog
  open={store.deleteLogsStepUpOpen}
  operation="delete-logs"
  {tr}
  onClose={() => (store.deleteLogsStepUpOpen = false)}
  onAuthorized={store.runDeleteLogsAuthorized}
/>

<!-- Change admin password -->
<Dialog copy={{ title: tr('Change admin password'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.pwOpen}>
  <form onsubmit={store.submitPassword}>
    <p class="modal-description">{tr('Requires your current password.')}</p>
    <div class="modal-fields">
      <label class="field col-span-full">{tr('Current password')}<Input type="password" required autocomplete="current-password" bind:value={store.pwCurrent} /></label>
      <label class="field col-span-full">{tr('New password')}<Input type="password" required autocomplete="new-password" bind:value={store.pwNew} /></label>
    </div>
    <div class="modal-actions">
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.pwOpen = false)}>{tr('Cancel')}</Button>
      <Button class="page-action primary" type="submit">{tr('Change password')}</Button>
    </div>
  </form>
</Dialog>
