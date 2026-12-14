<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { Check, Database, Download, LoaderCircle, Upload } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import Input from '../../components/ui/Input.svelte';
  import DatabaseStepUpDialog from './DatabaseStepUpDialog.svelte';
  import { formatFileSize, type Translate } from '../../lib/format';
  import { createDatabaseBackupStore } from './database-backup.store.svelte';

  let { tr, onAuthenticationReset, onImported }: { tr: Translate; onAuthenticationReset: () => void; onImported: () => void } = $props();
  const store = createDatabaseBackupStore(() => tr, { onAuthenticationReset: () => onAuthenticationReset(), onImported: () => onImported() });
  let fileInput: HTMLInputElement | undefined = $state(undefined);
</script>

<section class="settings-panel settings-wide database-panel">
  <div class="panel-heading"><span class="panel-icon violet-panel"><Database size={17} /></span><div><h2>{tr('Database backup')}</h2><p>{tr('Database backups are ExoRoute LMDB archives that include configuration, API keys, optionally request logs, and encrypted provider secrets.')}</p></div></div>
  <div class="database-content">
    <div class="database-log-option"><Checkbox checked={store.includeRequestLogs} disabled={store.busy !== ''} label={tr('Include request logs in export')} description={tr('When unchecked, request logs and traffic statistics are omitted, and lifetime API key counts reset in the exported backup.')} onCheckedChange={(checked) => (store.includeRequestLogs = checked === true)} /></div>
    <div class="database-actions">
      <Button class="secondary-button" disabled={store.busy !== ''} onclick={store.requestExport}>{#if store.busy === 'export'}<LoaderCircle size={14} class="spin" />{tr('Exporting database…')}{:else}<Download size={14} />{tr('Export database')}{/if}</Button>
      <label class="secondary-button database-file-label" class:has-file={store.databaseFile !== null}><Upload size={14} />{tr('Choose database file')}<Input class="database-file-input" type="file" accept=".exoroute,application/vnd.exoroute.lmdb-backup" aria-label={tr('Choose database file')} disabled={store.busy !== ''} onchange={store.handleFileSelection} bind:element={fileInput} /></label>
      <Button class="primary-button" disabled={!store.databaseFile || store.busy !== ''} onclick={store.requestImport}>{#if store.busy === 'import'}<LoaderCircle size={14} class="spin" />{tr('Importing database…')}{:else}<Upload size={14} />{tr('Import database')}{/if}</Button>
    </div>
    <div class="database-feedback" aria-live="polite">
      {#if store.busy}<span class="database-progress"><LoaderCircle size={13} class="spin" />{tr(store.busy === 'export' ? 'Exporting database…' : 'Importing database…')}</span>
      {:else if store.errorMessage}<span class="database-error" role="alert">{store.errorMessage}</span>
      {:else if store.successMessage}<span class="database-success" role="status"><Check size={13} />{store.successMessage}</span>
      {:else if store.databaseFile}<span>{tr('Selected file: {name} ({size})', { name: store.databaseFile.name, size: formatFileSize(store.databaseFile.size) })}</span>
      {:else}<span>{tr('No database file selected')}</span>{/if}
    </div>
  </div>
</section>

<Dialog copy={{ title: tr('Confirm database import'), kicker: tr('Database backup'), closeLabel: tr('Close dialog') }} 
  open={store.importDialogOpen}
 
 
 
  actions={{ onClose: () => (store.importDialogOpen = false) }}
>
  <div class="modal-form">
    <div class="resource-limits-notice" role="alert">{tr('Importing this backup replaces all current gateway data. This cannot be undone.')}</div>
    <div class="resource-limits-notice" role="alert">{tr('Imported settings may enable unlimited total gateway or per-provider concurrency, which can exhaust RAM, CPU, or file descriptors.')}</div>
    <Checkbox
      checked={store.confirmUnlimitedImport}
      label={tr('I accept the unlimited-concurrency resource risk if this backup enables it.')}
      disabled={store.busy !== ''}
      onCheckedChange={(checked) => (store.confirmUnlimitedImport = checked === true)}
    />
    <div class="modal-actions">
      <Button type="button" class="secondary-button" onclick={() => (store.importDialogOpen = false)}>{tr('Cancel')}</Button>
      <Button type="button" class="primary-button" disabled={store.busy !== ''} onclick={store.importDatabase}>{#if store.busy === 'import'}<LoaderCircle size={14} class="spin" />{tr('Importing database…')}{:else}<Upload size={14} />{tr('Import database')}{/if}</Button>
    </div>
  </div>
</Dialog>

<DatabaseStepUpDialog
  open={store.stepUpOperation !== ''}
  operation={store.stepUpOperation}
  {tr}
  onClose={store.cancelStepUp}
  onAuthorized={store.runAuthorizedOperation}
/>
