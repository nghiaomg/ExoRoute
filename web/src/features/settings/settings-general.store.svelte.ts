import { settingsApi } from '../../lib/api';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';

export function createSettingsGeneralStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  let host = $state('127.0.0.1');
  let port = $state(8686);
  let retention = $state(30);
  let maxRows = $state(100000);
  let revision = $state(0);
  let saved = $state({ retention: 30, maxRows: 100000 });
  let loading = $state(true);
  let saving = $state(false);
  let error = $state('');
  const dirty = $derived(retention !== saved.retention || maxRows !== saved.maxRows);

  async function load() {
    loading = true;
    error = '';
    try {
      const [publicSettings, operational] = await Promise.all([settingsApi.settings(), settingsApi.operationalSettings()]);
      host = String(publicSettings.host ?? '127.0.0.1');
      port = Number(publicSettings.port ?? 8686);
      retention = operational.settings.request_log_retention_days;
      maxRows = operational.settings.request_log_max_rows;
      saved = { retention, maxRows };
      revision = operational.revision;
    } catch {
      error = translate('Could not load settings.');
    } finally {
      loading = false;
    }
  }

  async function save() {
    if (saving || !dirty) return;
    saving = true;
    error = '';
    try {
      const current = await settingsApi.operationalSettings();
      const result = await settingsApi.updateOperationalSettings({ ...current.settings, request_log_retention_days: retention, request_log_max_rows: maxRows }, revision, false);
      revision = result.revision;
      saved = { retention, maxRows };
      showDashboardToast(translate('Settings saved'));
    } catch {
      error = translate('Could not save settings.');
    } finally {
      saving = false;
    }
  }

  function discard() {
    retention = saved.retention;
    maxRows = saved.maxRows;
  }

  return {
    load, save, discard,
    get host() { return host; }, set host(value: typeof host) { host = value; },
    get port() { return port; }, set port(value: typeof port) { port = value; },
    get retention() { return retention; }, set retention(value: typeof retention) { retention = value; },
    get maxRows() { return maxRows; }, set maxRows(value: typeof maxRows) { maxRows = value; },
    get loading() { return loading; }, get saving() { return saving; }, get error() { return error; }, get dirty() { return dirty; },
  };
}
