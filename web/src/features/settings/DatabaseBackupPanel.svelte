<script lang="ts">
  import { Download, Upload } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import DatabaseStepUpDialog from './DatabaseStepUpDialog.svelte';
  import { formatFileSize, type Translate } from '../../lib/format';
  import { createDatabaseBackupStore } from './database-backup.store.svelte';

  interface Props { tr: Translate; dbPath?: string; onAuthenticationReset: () => void; onImported: () => void }
  let { tr, dbPath = '~/.exoroute/exoroute.lmdb', onAuthenticationReset, onImported }: Props = $props();
  const store = createDatabaseBackupStore(() => tr, { onAuthenticationReset: () => onAuthenticationReset(), onImported: () => onImported() });
</script>

<div class="grid gap-[18px]">
  <section class="rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
    <div class="sec-head"><div><h2>{tr('Storage location & status')}</h2><p>{tr('ExoRoute owns one local LMDB environment; only one process may write at a time.')}</p></div></div>
    <dl class="kv"><div><dt>{tr('Database path')}</dt><dd class="mono wrap">{dbPath}</dd></div><div><dt>{tr('Status')}</dt><dd>{tr('Local')}</dd></div></dl>
  </section>

  <div class="grid grid-cols-2 gap-4 max-[820px]:grid-cols-1">
    <section class="grid content-start gap-3 rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
      <h3>{tr('Export backup')}</h3>
      <p>{tr('Create a JSON backup of providers, combos, proxies, API keys and settings.')}</p>
      <div class="banner banner--warn"><div class="banner-body"><strong>{tr('Keep the master key separate.')}</strong><p><code>EXOROUTE_MASTER_KEY</code> {tr('is not included in exports and cannot be restored from a backup.')}</p></div></div>
      <label class="field"><span>{tr('Include request logs in export')}</span><Checkbox checked={store.includeRequestLogs} disabled={store.busy !== ''} label={tr('Include request logs')} onCheckedChange={(checked) => (store.includeRequestLogs = checked === true)} /></label>
      <button class="btn btn--solid" type="button" disabled={store.busy !== ''} onclick={store.requestExport}><Download size={14} />{tr('Export backup')}</button>
    </section>

    <section class="grid content-start gap-3 rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
      <h3>{tr('Import backup')}</h3>
      <p>{tr('Validate structure and version before replacing application data.')}</p>
      <div class="grid gap-2 rounded-[9px] border border-dashed border-[var(--rule-strong)] bg-surface-sunken p-3">
        <label class="field"><span>{tr('Backup file')} *</span><input class="max-w-full text-xs" type="file" accept="application/json,.json" aria-label={tr('Backup file')} onchange={store.handleFileSelection} /></label>
      </div>
      {#if store.databaseFile}<div class="grid gap-1.5"><div class="flex justify-between gap-3 rounded-[7px] border border-[var(--rule)] bg-surface-sunken px-2.5 py-[7px] text-[12.5px]"><span>{store.databaseFile.name}</span><span>{formatFileSize(store.databaseFile.size)}</span></div></div>{/if}
      {#if store.errorMessage}<p class="form-error" role="alert">{store.errorMessage}</p>{/if}
      <button class="btn btn--solid" type="button" disabled={!store.databaseFile || store.busy !== ''} onclick={store.requestImport}><Upload size={14} />{tr('Import backup')}</button>
    </section>
  </div>
</div>

<Dialog copy={{ title: tr('Confirm database import'), closeLabel: tr('Close dialog') }} open={store.importDialogOpen} actions={{ onClose: () => (store.importDialogOpen = false) }}>
  <div class="modal-form"><div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{tr('Importing this backup replaces all current gateway data. This cannot be undone.')}</div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.importDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="button" disabled={store.busy !== ''} onclick={store.importDatabase}>{tr('Import backup')}</button></div></div>
</Dialog>
<DatabaseStepUpDialog open={store.stepUpOperation !== ''} operation={store.stepUpOperation} {tr} onClose={store.cancelStepUp} onAuthorized={store.runAuthorizedOperation} />
