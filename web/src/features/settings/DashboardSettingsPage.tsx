import { For, Match, onMount, Show, Switch } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPage } from '../../lib/navigation/navigation';
import type { ThemeId, ThemePreference } from '../../lib/theme';
import AlertsPanel from './AlertsPanel';
import AppearancePanel from './AppearancePanel';
import DatabaseBackupPanel from './DatabaseBackupPanel';
import OperationalSettingsPanel from './OperationalSettingsPanel';
import OutputStylesPanel from './OutputStylesPanel';
import SettingsGeneralPanel from './SettingsGeneralPanel';
import SettingsHistoryPanel from './SettingsHistoryPanel';
import { createSettingsStore, SETTINGS_TABS, type SettingsTab } from './settings.store';

export interface DashboardSettingsPageProps {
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

const TAB_LABELS: Record<SettingsTab, string> = { general: 'General', limits: 'Resource limits', styles: 'Output styles', alerts: 'Alerts', appearance: 'Appearance', database: 'Database', history: 'Change history' };

export default function DashboardSettingsPage(props: DashboardSettingsPageProps) {
  const store = createSettingsStore(() => props.tr);
  onMount(() => store.mount());
  const tabClass = 'min-h-9 cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-3 text-xs text-muted aria-selected:border-ink aria-selected:font-semibold aria-selected:text-ink';

  return <div class="grid min-w-0 gap-4.5">
    <header class="-translate-y-1.5 mb-2 grid gap-1 max-[720px]:mb-0">
      <h1 class="m-0 text-[26px] font-semibold tracking-[-0.02em] text-ink">{props.tr('Settings')}</h1>
      <p class="m-0 max-w-[620px] text-[15px] leading-relaxed text-muted">{props.tr('Configure the gateway, resource limits, output styles, appearance and local database backup.')}</p>
    </header>
    <div class="flex max-w-full flex-wrap gap-1 border-b border-rule" role="tablist" aria-label={props.tr('Settings groups')}>
      <For each={SETTINGS_TABS}>{(tab) => <button class={tabClass} type="button" role="tab" aria-selected={store.activeTab === tab} aria-controls={`panel-${tab}`} onClick={() => store.selectTab(tab)}>{props.tr(TAB_LABELS[tab])}</button>}</For>
    </div>
    <Show when={store.error}>
      <div class="notice-fail" role="alert"><p class="m-0">{store.error}</p><button class="min-h-8 rounded-lg border border-rule bg-surface px-3 text-xs text-ink" type="button" onClick={() => void store.loadPublicSettings()}>{props.tr('Retry')}</button></div>
    </Show>
    <Show when={store.loading && !store.error}>
      <p class="m-0 text-xs text-muted" role="status">{props.tr('Loading…')}</p>
    </Show>
    <Show when={!store.loading && !store.error}>
      <section class="grid gap-4.5" id={`panel-${store.activeTab}`} role="tabpanel" aria-label={props.tr(TAB_LABELS[store.activeTab])}>
        <Switch>
          <Match when={store.activeTab === 'general'}><SettingsGeneralPanel tr={props.tr} /></Match>
          <Match when={store.activeTab === 'limits'}><OperationalSettingsPanel tr={props.tr} refreshToken={store.panelRefreshToken} /></Match>
          <Match when={store.activeTab === 'history'}><SettingsHistoryPanel tr={props.tr} /></Match>
          <Match when={store.activeTab === 'styles'}><OutputStylesPanel tr={props.tr} refreshToken={store.panelRefreshToken} /></Match>
          <Match when={store.activeTab === 'alerts'}><AlertsPanel tr={props.tr} /></Match>
          <Match when={store.activeTab === 'appearance'}><AppearancePanel tr={props.tr} locale={props.locale} theme={props.theme} themePreference={props.themePreference} density={props.density} onThemePreferenceChange={props.onThemePreferenceChange} onLocaleChange={props.onLocaleChange} onDensityChange={props.onDensityChange} /></Match>
          <Match when={store.activeTab === 'database'}><DatabaseBackupPanel tr={props.tr} dbPath={store.dbPath} onAuthenticationReset={props.onAuthenticationReset} onImported={store.databaseImported} /></Match>
        </Switch>
      </section>
    </Show>
  </div>;
}
