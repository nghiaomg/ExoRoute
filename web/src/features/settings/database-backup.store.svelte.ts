import { settingsApi } from '../../lib/api';
import { downloadBlob } from '../../lib/browser';
import { ApiError } from '../../lib/api/errors';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type BackupOperation = '' | 'export' | 'import';
export type AuthorizedOperation = 'export' | 'import' | 'delete-logs' | 'operational-settings' | 'resource-limits' | 'api-key-management';
export const MAX_DATABASE_BYTES = 512 * 1024 * 1024;

export interface DatabaseBackupOptions {
  onAuthenticationReset: () => void;
  onImported: () => void;
}

export function createDatabaseBackupStore(getTr: () => Translate, options: DatabaseBackupOptions) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let databaseFile = $state<File | null>(null);
  let busy = $state<'' | 'export' | 'import'>('');
  let includeRequestLogs = $state(true);
  let errorMessage = $state('');
  let successMessage = $state('');
  let importDialogOpen = $state(false);
  let confirmUnlimitedImport = $state(false);
  let stepUpOperation = $state<BackupOperation>('');

  function handleFileSelection(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const selectedFile = input.files?.[0] ?? null;
    errorMessage = '';
    successMessage = '';
    confirmUnlimitedImport = false;
    if (selectedFile && selectedFile.size > MAX_DATABASE_BYTES) {
      databaseFile = null;
      errorMessage = tr('The database file exceeds the 512 MB upload limit.');
      input.value = '';
      return;
    }
    databaseFile = selectedFile;
  }

  function requestExport(): void { errorMessage = ''; successMessage = ''; stepUpOperation = 'export'; }
  function requestImport(): void { if (!databaseFile || busy) return; errorMessage = ''; successMessage = ''; importDialogOpen = true; }
  async function importDatabase(): Promise<void> { if (!databaseFile || busy) return; importDialogOpen = false; errorMessage = ''; successMessage = ''; stepUpOperation = 'import'; }

  async function runAuthorizedOperation(operation: string, proof: string): Promise<void> {
    busy = operation === 'export' || operation === 'import' ? operation : '';
    try {
      stepUpOperation = '';
      if (operation === 'export') {
        const { blob, filename } = await settingsApi.exportDatabase(includeRequestLogs, proof);
        downloadBlob(blob, filename);
        successMessage = tr('Database backup downloaded.');
      } else {
        if (!databaseFile) throw new ApiError(tr('Choose a database backup before importing.'), 400);
        const result = await settingsApi.importDatabase(databaseFile, proof, confirmUnlimitedImport);
        if (!result.ok) throw new ApiError(tr('Could not import the database.'), 500);
        databaseFile = null;
        confirmUnlimitedImport = false;
        successMessage = tr('Database imported successfully.');
        if (result.authentication_reset) options.onAuthenticationReset();
        else options.onImported();
      }
    } catch (error) {
      errorMessage = localizedError(error, operation === 'export' ? 'Could not export the database.' : 'Could not import the database.', tr);
    } finally {
      busy = '';
    }
  }

  function cancelStepUp(): void { stepUpOperation = ''; }
  function clearFileInput(input: HTMLInputElement | undefined): void { if (input) input.value = ''; }

  return {
    handleFileSelection, requestExport, requestImport, importDatabase, runAuthorizedOperation, cancelStepUp, clearFileInput,
    get databaseFile() { return databaseFile; }, set databaseFile(v: typeof databaseFile) { databaseFile = v; },
    get busy() { return busy; }, set busy(v: typeof busy) { busy = v; },
    get includeRequestLogs() { return includeRequestLogs; }, set includeRequestLogs(v: typeof includeRequestLogs) { includeRequestLogs = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
    get successMessage() { return successMessage; }, set successMessage(v: typeof successMessage) { successMessage = v; },
    get importDialogOpen() { return importDialogOpen; }, set importDialogOpen(v: typeof importDialogOpen) { importDialogOpen = v; },
    get confirmUnlimitedImport() { return confirmUnlimitedImport; }, set confirmUnlimitedImport(v: typeof confirmUnlimitedImport) { confirmUnlimitedImport = v; },
    get stepUpOperation() { return stepUpOperation; }, set stepUpOperation(v: typeof stepUpOperation) { stepUpOperation = v; },
  };
}
export type DatabaseBackupStore = ReturnType<typeof createDatabaseBackupStore>;
