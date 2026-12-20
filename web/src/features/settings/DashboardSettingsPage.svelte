<script lang="ts">
  import { onMount } from 'svelte';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { DashboardPage } from '../../lib/navigation';
  import type { ThemeId, ThemePreference } from '../../lib/theme';
  import AppearancePanel from './AppearancePanel.svelte';
  import DatabaseBackupPanel from './DatabaseBackupPanel.svelte';
  import OperationalSettingsPanel from './OperationalSettingsPanel.svelte';
  import OutputStylesPanel from './OutputStylesPanel.svelte';
  import SettingsGeneralPanel from './SettingsGeneralPanel.svelte';
  import { createSettingsStore, type SettingsTab } from './settings.store.svelte';
  import './settings-v2.css';

  interface Props {
    tr: Translate;
    locale: Locale;
    theme: ThemeId;
    themePreference: ThemePreference;
    density: 'comfortable' | 'compact';
    onThemeChange: (id: ThemeId) => void;
    onThemePreferenceChange: (preference: ThemePreference) => void;
    onLocaleChange: (locale: Locale) => void;
    onDensityChange: (density: 'comfortable' | 'compact') => void;
    onNavigate: (page: DashboardPage) => void;
    onAuthenticationReset: () => void;
  }
  let { tr, locale, theme, themePreference, density, onThemeChange, onThemePreferenceChange, onLocaleChange, onDensityChange, onNavigate, onAuthenticationReset }: Props = $props();

  const tabOrder: SettingsTab[] = ['general', 'limits', 'styles', 'appearance', 'database'];
  const tabLabels: Record<SettingsTab, string> = { general: 'General', limits: 'Resource limits', styles: 'Output styles', appearance: 'Appearance', database: 'Database' };
  const store = createSettingsStore(() => tr);
  onMount(() => { store.mount(); });
</script>

<div class="page-head"><div><h1>{tr('Settings')}</h1><p class="lede">{tr('Configure the gateway, resource limits, output styles, appearance and local database backup.')}</p></div></div>

<div class="settings-view settings-shell">
  <div class="tabs settings-tabs" role="tablist" aria-label={tr('Settings groups')}>
    {#each tabOrder as tab (tab)}<button class="tab" type="button" role="tab" aria-selected={store.activeTab === tab} aria-controls="panel-{tab}" onclick={() => store.selectTab(tab)}>{tr(tabLabels[tab])}</button>{/each}
  </div>

  {#if store.error}<div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => void store.loadPublicSettings()}>{tr('Retry')}</button></div>
  {:else if store.loading}<p class="empty">{tr('Loading…')}</p>
  {:else}
    <div class="tab-panel" id="panel-{store.activeTab}" role="tabpanel" aria-label={tr(tabLabels[store.activeTab])}>
      {#if store.activeTab === 'general'}
        <SettingsGeneralPanel {tr} />
      {:else if store.activeTab === 'limits'}
        <OperationalSettingsPanel {tr} refreshToken={store.panelRefreshToken} />
      {:else if store.activeTab === 'styles'}
        <OutputStylesPanel {tr} refreshToken={store.panelRefreshToken} />
      {:else if store.activeTab === 'appearance'}
        <AppearancePanel {tr} {locale} {theme} {themePreference} {density} onThemePreferenceChange={onThemePreferenceChange} onLocaleChange={onLocaleChange} {onDensityChange} />
      {:else}
        <DatabaseBackupPanel {tr} dbPath={store.dbPath} onAuthenticationReset={onAuthenticationReset} onImported={store.databaseImported} />
      {/if}
    </div>
  {/if}
</div>
