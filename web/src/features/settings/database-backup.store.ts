import { createMutable } from 'solid-js/store';
import { settingsApi } from '../../lib/api';
import { ApiError } from '../../lib/api/errors';
import { downloadBlob } from '../../lib/browser';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type BackupOperation = '' | 'export' | 'import';
export type AuthorizedOperation = 'export' | 'import' | 'delete-logs';
export const MAX_DATABASE_BYTES = 512 * 1024 * 1024;

export interface DatabaseBackupOptions {
  onAuthenticationReset: () => void;
  onImported: () => void;
}

export function createDatabaseBackupStore(getTr: () => Translate, options: DatabaseBackupOptions) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    databaseFile: null as File | null,
    busy: '' as '' | 'export' | 'import',
    includeRequestLogs: true,
    errorMessage: '',
    successMessage: '',
    importDialogOpen: false,
    confirmUnlimitedImport: false,
    stepUpOperation: '' as BackupOperation,
  });

  function handleFileSelection(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const selectedFile = input.files?.[0] ?? null;
    state.errorMessage = '';
    state.successMessage = '';
    state.confirmUnlimitedImport = false;
    if (selectedFile && selectedFile.size > MAX_DATABASE_BYTES) {
      state.databaseFile = null;
      state.errorMessage = tr('The database file exceeds the 512 MB upload limit.');
      input.value = '';
      return;
    }
    state.databaseFile = selectedFile;
  }

  function requestExport(): void { state.errorMessage = ''; state.successMessage = ''; state.stepUpOperation = 'export'; }
  function requestImport(): void { if (!state.databaseFile || state.busy) return; state.errorMessage = ''; state.successMessage = ''; state.importDialogOpen = true; }
  function importDatabase(): void { if (!state.databaseFile || state.busy) return; state.importDialogOpen = false; state.errorMessage = ''; state.successMessage = ''; state.stepUpOperation = 'import'; }

  async function runAuthorizedOperation(operation: AuthorizedOperation, proof: string): Promise<void> {
    state.busy = operation === 'delete-logs' ? '' : operation;
    try {
      state.stepUpOperation = '';
      if (operation === 'export') {
        const { blob, filename } = await settingsApi.exportDatabase(state.includeRequestLogs, proof);
        downloadBlob(blob, filename);
        state.successMessage = tr('Database backup downloaded.');
      } else {
        if (!state.databaseFile) throw new ApiError(tr('Choose a database backup before importing.'), 400);
        const result = await settingsApi.importDatabase(state.databaseFile, proof, state.confirmUnlimitedImport);
        if (!result.ok) throw new ApiError(tr('Could not import the database.'), 500);
        state.databaseFile = null;
        state.confirmUnlimitedImport = false;
        state.successMessage = tr('Database imported successfully.');
        if (result.authentication_reset) options.onAuthenticationReset();
        else options.onImported();
      }
    } catch (error) {
      state.errorMessage = localizedError(error, operation === 'export' ? 'Could not export the database.' : 'Could not import the database.', tr);
    } finally { state.busy = ''; }
  }

  function cancelStepUp(): void { state.stepUpOperation = ''; }
  function clearFileInput(input: HTMLInputElement | undefined): void { if (input) input.value = ''; }
  return {
    handleFileSelection, requestExport, requestImport, importDatabase, runAuthorizedOperation, cancelStepUp, clearFileInput,
    get databaseFile() { return state.databaseFile; }, set databaseFile(value: File | null) { state.databaseFile = value; },
    get busy() { return state.busy; }, set busy(value: typeof state.busy) { state.busy = value; },
    get includeRequestLogs() { return state.includeRequestLogs; }, set includeRequestLogs(value: boolean) { state.includeRequestLogs = value; },
    get errorMessage() { return state.errorMessage; }, set errorMessage(value: string) { state.errorMessage = value; },
    get successMessage() { return state.successMessage; }, set successMessage(value: string) { state.successMessage = value; },
    get importDialogOpen() { return state.importDialogOpen; }, set importDialogOpen(value: boolean) { state.importDialogOpen = value; },
    get confirmUnlimitedImport() { return state.confirmUnlimitedImport; }, set confirmUnlimitedImport(value: boolean) { state.confirmUnlimitedImport = value; },
    get stepUpOperation() { return state.stepUpOperation; }, set stepUpOperation(value: BackupOperation) { state.stepUpOperation = value; },
  };
}

export type DatabaseBackupStore = ReturnType<typeof createDatabaseBackupStore>;
