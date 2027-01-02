import { chooseOption } from '../support/select-helpers';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import OperationalSettingsPanel from '../../../src/features/settings/OperationalSettingsPanel';
import OutputStylesPanel from '../../../src/features/settings/OutputStylesPanel';
import SettingsGeneralPanel from '../../../src/features/settings/SettingsGeneralPanel';
import { createDatabaseBackupStore } from '../../../src/features/settings/database-backup.store';
import { defaults } from '../../../src/features/settings/operational-settings.config';
import { settingsApi } from '../../../src/lib/api';
import * as browser from '../../../src/lib/browser/browser';
import type { OperationalSettingsSnapshot, OutputStylesSnapshot } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const snapshot: OperationalSettingsSnapshot = { settings: { ...defaults, upstream: { ...defaults.upstream } }, revision: 7, overridden: true, source: 'database' };
const styles: OutputStylesSnapshot = { styles: [], revision: 7, overridden: false, source: 'default' };

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('settings panels', () => {
  test('general log settings save the edited retention values', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({ host: '127.0.0.1', port: 8686 });
    vi.spyOn(settingsApi, 'operationalSettings').mockResolvedValue(snapshot);
    const update = vi.spyOn(settingsApi, 'updateOperationalSettings').mockResolvedValue({ ...snapshot, revision: 8 });
    render(SettingsGeneralPanel, { props: { tr } });

    const retention = await screen.findByLabelText(/Log retention \(days\)/);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    await fireEvent.input(retention, { target: { value: '45' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0]).toMatchObject({ request_log_retention_days: 45 });
    expect(update.mock.calls[0][1]).toBe(7);
  });

  test('operational timeout changes save through the versioned settings API', async () => {
    vi.spyOn(settingsApi, 'operationalSettings').mockResolvedValue(snapshot);
    const update = vi.spyOn(settingsApi, 'updateOperationalSettings').mockResolvedValue({ ...snapshot, settings: { ...snapshot.settings, connect_timeout_ms: 12000 }, revision: 8 });
    render(OperationalSettingsPanel, { props: { tr } });

    const timeout = await screen.findByLabelText(/Upstream connect timeout/);
    await fireEvent.input(timeout, { target: { value: '12000' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0].connect_timeout_ms).toBe(12000);
    expect(update.mock.calls[0][1]).toBe(7);
    expect(update.mock.calls[0][2]).toBe(false);
  });

  test('output style level is chosen through a disabled-until-enabled native select', async () => {
    vi.spyOn(settingsApi, 'outputStyles').mockResolvedValue(styles);
    const update = vi.spyOn(settingsApi, 'updateOutputStyles').mockResolvedValue({ ...styles, styles: [{ id: 'terse-prose', level: 'ultra' }], revision: 8, overridden: true, source: 'database' });
    render(OutputStylesPanel, { props: { tr } });

    const select = await screen.findByRole('combobox', { name: 'Terse prose style level' });
    expect(select.getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Terse prose' }));
    expect(select.getAttribute('aria-disabled')).toBeNull();
    chooseOption(select, 'Ultra');
    await fireEvent.click(screen.getByRole('button', { name: 'Save styles' }));

    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0]).toEqual([{ id: 'terse-prose', level: 'ultra' }]);
    expect(update.mock.calls[0][1]).toBe(7);
  });

  test('database export waits for step-up authorization and downloads the returned backup', async () => {
    const blob = new Blob(['backup']);
    const exportDatabase = vi.spyOn(settingsApi, 'exportDatabase').mockResolvedValue({ blob, filename: 'backup.exoroute' });
    const download = vi.spyOn(browser, 'downloadBlob').mockImplementation(() => {});
    const store = createDatabaseBackupStore(() => tr, { onAuthenticationReset: vi.fn(), onImported: vi.fn() });

    store.requestExport();
    expect(store.stepUpOperation).toBe('export');
    await store.runAuthorizedOperation('export', 'step-up-proof');

    expect(exportDatabase).toHaveBeenCalledWith(true, 'step-up-proof');
    expect(download).toHaveBeenCalledWith(blob, 'backup.exoroute');
    expect(store.successMessage).toBe('Database backup downloaded.');
    expect(store.busy).toBe('');
  });

  test('database import validates a selected file and refreshes after authorization', async () => {
    const imported = vi.fn();
    const file = new File(['backup'], 'backup.exoroute', { type: 'application/vnd.exoroute.lmdb-backup' });
    const importDatabase = vi.spyOn(settingsApi, 'importDatabase').mockResolvedValue({ ok: true, authentication_reset: false });
    const store = createDatabaseBackupStore(() => tr, { onAuthenticationReset: vi.fn(), onImported: imported });
    store.databaseFile = file;

    store.requestImport();
    expect(store.importDialogOpen).toBe(true);
    store.importDatabase();
    expect(store.importDialogOpen).toBe(false);
    expect(store.stepUpOperation).toBe('import');
    await store.runAuthorizedOperation('import', 'step-up-proof');

    expect(importDatabase).toHaveBeenCalledWith(file, 'step-up-proof', false);
    expect(imported).toHaveBeenCalledOnce();
    expect(store.databaseFile).toBeNull();
    expect(store.successMessage).toBe('Database imported successfully.');
  });
});
