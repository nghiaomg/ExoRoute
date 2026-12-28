import { createMutable } from 'solid-js/store';
import { settingsApi } from '../../lib/api';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';

export function createSettingsGeneralStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    host: '127.0.0.1',
    port: 8686,
    retention: 30,
    maxRows: 100000,
    revision: 0,
    saved: { retention: 30, maxRows: 100000 },
    loading: true,
    saving: false,
    error: '',
  });
  const dirty = () => state.retention !== state.saved.retention || state.maxRows !== state.saved.maxRows;

  async function load(): Promise<void> {
    state.loading = true;
    state.error = '';
    try {
      const [publicSettings, operational] = await Promise.all([settingsApi.settings(), settingsApi.operationalSettings()]);
      state.host = String(publicSettings.host ?? '127.0.0.1');
      state.port = Number(publicSettings.port ?? 8686);
      state.retention = operational.settings.request_log_retention_days;
      state.maxRows = operational.settings.request_log_max_rows;
      state.saved = { retention: state.retention, maxRows: state.maxRows };
      state.revision = operational.revision;
    } catch {
      state.error = translate('Could not load settings.');
    } finally {
      state.loading = false;
    }
  }

  async function save(): Promise<void> {
    if (state.saving || !dirty()) return;
    state.saving = true;
    state.error = '';
    try {
      const current = await settingsApi.operationalSettings();
      const result = await settingsApi.updateOperationalSettings({
        ...current.settings,
        request_log_retention_days: state.retention,
        request_log_max_rows: state.maxRows,
      }, state.revision, false);
      state.revision = result.revision;
      state.saved = { retention: state.retention, maxRows: state.maxRows };
      showDashboardToast(translate('Settings saved'));
    } catch {
      state.error = translate('Could not save settings.');
    } finally {
      state.saving = false;
    }
  }

  function discard(): void {
    state.retention = state.saved.retention;
    state.maxRows = state.saved.maxRows;
  }

  return {
    load, save, discard,
    get host() { return state.host; },
    get port() { return state.port; },
    get retention() { return state.retention; }, set retention(value: number) { state.retention = value; },
    get maxRows() { return state.maxRows; }, set maxRows(value: number) { state.maxRows = value; },
    get loading() { return state.loading; }, get saving() { return state.saving; }, get error() { return state.error; }, get dirty() { return dirty(); },
  };
}

export type SettingsGeneralStore = ReturnType<typeof createSettingsGeneralStore>;
