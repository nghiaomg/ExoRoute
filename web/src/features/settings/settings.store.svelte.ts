import { settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { PublicSettings } from '../../lib/types';

export type SettingsTab = 'server' | 'operational' | 'resources' | 'output-styles' | 'appearance' | 'backup';

export const SETTINGS_TABS: readonly SettingsTab[] = ['server', 'operational', 'resources', 'output-styles', 'appearance', 'backup'];

export function createSettingsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let activeTab: SettingsTab = $state('server');
    let settings = $state<PublicSettings>({});
    let loading = $state(true);
    let error = $state('');
    // Bumped after a database import so mounted panels reload values that may
    // have been replaced by the restored backup.
    let panelRefreshToken = $state(0);

    let pwOpen = $state(false);
    let deleteLogsStepUpOpen = $state(false);
    let pwCurrent = $state('');
    let pwNew = $state('');

    async function loadPublicSettings(): Promise<void> {
      loading = true;
      error = '';
      try {
        settings = await settingsApi.settings();
      } catch (cause) {
        error = localizedError(cause, 'Could not load settings.', tr);
      } finally {
        loading = false;
      }
    }

    function selectTab(tab: SettingsTab): void {
      activeTab = tab;
      try {
        window.history.replaceState(null, '', `#${tab}`);
      } catch {
        // Ignore in sandboxed contexts
      }
    }

    function databaseImported(): void {
      panelRefreshToken += 1;
      void loadPublicSettings();
    }

    async function submitPassword(event: SubmitEvent) {
      event.preventDefault();
      try {
        await settingsApi.changeAdminPassword(pwCurrent, pwNew);
        pwOpen = false;
        pwCurrent = pwNew = '';
        showDashboardToast(translate('Admin password changed'));
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not change password.', tr));
      }
    }

    function deleteLogs() {
      deleteLogsStepUpOpen = true;
    }

    async function runDeleteLogsAuthorized(_operation: 'export' | 'import' | 'delete-logs', proof: string) {
      try {
        const result = await settingsApi.deleteRequestLogs(proof);
        showDashboardToast(translate('Deleted {count} request logs', { count: result.deleted_count }));
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not delete request logs.', tr));
      }
    }


    const host = $derived(String(settings.host ?? '127.0.0.1'));
    const port = $derived(String(settings.port ?? '—'));
    const dbPath = $derived(String(settings.database_path ?? '~/.exoroute/exoroute.lmdb'));
    const authState = $derived(settings.admin_password_configured ? translate('On') : '—');
  function mount() { try { const hash = locationHash(); if (SETTINGS_TABS.some((tab) => tab === hash)) activeTab = hash as SettingsTab; } catch {} void loadPublicSettings(); }
  function dispose() {}
  function locationHash(): string { return typeof window !== "undefined" ? window.location.hash.replace("#", "") : ""; }
  return { mount, dispose, selectTab, databaseImported, submitPassword, deleteLogs, runDeleteLogsAuthorized, loadPublicSettings, get activeTab() { return activeTab; }, set activeTab(value: typeof activeTab) { activeTab = value; }, get settings() { return settings; }, set settings(value: typeof settings) { settings = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get error() { return error; }, set error(value: typeof error) { error = value; }, get panelRefreshToken() { return panelRefreshToken; }, set panelRefreshToken(value: typeof panelRefreshToken) { panelRefreshToken = value; }, get pwOpen() { return pwOpen; }, set pwOpen(value: typeof pwOpen) { pwOpen = value; }, get deleteLogsStepUpOpen() { return deleteLogsStepUpOpen; }, set deleteLogsStepUpOpen(value: typeof deleteLogsStepUpOpen) { deleteLogsStepUpOpen = value; }, get pwCurrent() { return pwCurrent; }, set pwCurrent(value: typeof pwCurrent) { pwCurrent = value; }, get pwNew() { return pwNew; }, set pwNew(value: typeof pwNew) { pwNew = value; }, get host() { return host; }, get port() { return port; }, get dbPath() { return dbPath; }, get authState() { return authState; } };
}

export type SettingsStore = ReturnType<typeof createSettingsStore>;
