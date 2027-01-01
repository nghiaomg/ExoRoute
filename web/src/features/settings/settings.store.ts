import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { PublicSettings } from '../../lib/types';

export type SettingsTab = 'general' | 'limits' | 'styles' | 'appearance' | 'database' | 'history';
export const SETTINGS_TABS: readonly SettingsTab[] = ['general', 'limits', 'styles', 'appearance', 'database', 'history'];

export function createSettingsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    activeTab: 'general' as SettingsTab,
    settings: {} as PublicSettings,
    loading: true,
    error: '',
    panelRefreshToken: 0,
    pwOpen: false,
    deleteLogsStepUpOpen: false,
    pwCurrent: '',
    pwNew: '',
  });

  const host = createMemo(() => String(state.settings.host ?? '127.0.0.1'));
  const port = createMemo(() => String(state.settings.port ?? '—'));
  const dbPath = createMemo(() => String(state.settings.database_path ?? '~/.exoroute/exoroute.sqlite3'));
  const authState = createMemo(() => state.settings.admin_password_configured ? translate('On') : '—');

  async function loadPublicSettings(): Promise<void> {
    state.loading = true;
    state.error = '';
    try {
      state.settings = await settingsApi.settings();
    } catch (cause) {
      state.error = localizedError(cause, 'Could not load settings.', translate);
    } finally {
      state.loading = false;
    }
  }

  function selectTab(tab: SettingsTab): void {
    state.activeTab = tab;
    try { window.history.replaceState(null, '', `#${tab}`); } catch { /* embedded browser */ }
  }

  function databaseImported(): void {
    state.panelRefreshToken += 1;
    void loadPublicSettings();
  }

  async function submitPassword(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    try {
      await settingsApi.changeAdminPassword(state.pwCurrent, state.pwNew);
      state.pwOpen = false;
      state.pwCurrent = '';
      state.pwNew = '';
      showDashboardToast(translate('Admin password changed'));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not change password.', translate));
    }
  }

  function deleteLogs(): void { state.deleteLogsStepUpOpen = true; }

  async function runDeleteLogsAuthorized(_operation: 'export' | 'import' | 'delete-logs', proof: string): Promise<void> {
    try {
      const result = await settingsApi.deleteRequestLogs(proof);
      showDashboardToast(translate('Deleted {count} request logs', { count: result.deleted_count }));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not delete request logs.', translate));
    }
  }

  function mount(): void {
    const hash = typeof window === 'undefined' ? '' : window.location.hash.replace('#', '');
    if (SETTINGS_TABS.some((tab) => tab === hash)) state.activeTab = hash as SettingsTab;
    void loadPublicSettings();
  }

  return {
    mount, selectTab, databaseImported, submitPassword, deleteLogs, runDeleteLogsAuthorized, loadPublicSettings,
    get activeTab() { return state.activeTab; }, set activeTab(value: SettingsTab) { state.activeTab = value; },
    get settings() { return state.settings; }, set settings(value: PublicSettings) { state.settings = value; },
    get loading() { return state.loading; }, set loading(value: boolean) { state.loading = value; },
    get error() { return state.error; }, set error(value: string) { state.error = value; },
    get panelRefreshToken() { return state.panelRefreshToken; },
    get pwOpen() { return state.pwOpen; }, set pwOpen(value: boolean) { state.pwOpen = value; },
    get deleteLogsStepUpOpen() { return state.deleteLogsStepUpOpen; }, set deleteLogsStepUpOpen(value: boolean) { state.deleteLogsStepUpOpen = value; },
    get pwCurrent() { return state.pwCurrent; }, set pwCurrent(value: string) { state.pwCurrent = value; },
    get pwNew() { return state.pwNew; }, set pwNew(value: string) { state.pwNew = value; },
    get host() { return host(); }, get port() { return port(); }, get dbPath() { return dbPath(); }, get authState() { return authState(); },
  };
}

export type SettingsStore = ReturnType<typeof createSettingsStore>;
