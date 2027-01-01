import { Download, Upload } from 'lucide-solid';
import Checkbox from '../../components/ui/Checkbox';
import Dialog from '../../components/ui/Dialog';
import { formatFileSize, type Translate } from '../../lib/format';
import type { BackupOperation } from './database-backup.store';
import { createDatabaseBackupStore } from './database-backup.store';
import DatabaseStepUpDialog from './DatabaseStepUpDialog';

export interface DatabaseBackupPanelProps {
  tr: Translate;
  dbPath?: string;
  onAuthenticationReset: () => void;
  onImported: () => void;
}

export default function DatabaseBackupPanel(props: DatabaseBackupPanelProps) {
  const store = createDatabaseBackupStore(() => props.tr, { onAuthenticationReset: () => props.onAuthenticationReset(), onImported: () => props.onImported() });
  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const card = `${panel} grid content-start gap-3`;
  const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-action px-3 text-xs font-medium text-action-contrast disabled:cursor-not-allowed disabled:opacity-55';
  const databasePath = () => props.dbPath ?? '~/.exoroute/exoroute.sqlite3';
  const operation = () => store.stepUpOperation as BackupOperation;
  return <div class="grid gap-4.5">
    {store.errorMessage && <div class="notice-fail" role="alert">{store.errorMessage}</div>}
    {store.successMessage && <div class="rounded-lg border border-ok/30 bg-ok/10 p-3 text-xs text-ok" role="status">{store.successMessage}</div>}
    <section class={panel}>
      <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Storage location & status')}</h2><p class="mt-1 text-body text-muted">{props.tr('ExoRoute owns one local SQLite database; only one process may write at a time.')}</p></header>
      <dl class="grid gap-0 [&>div]:items-baseline [&>div]:border-b [&>div]:border-rule [&>div]:py-2 [&>div:last-child]:border-b-0 [&_dt]:text-xs [&_dt]:text-muted [&_dd]:m-0 [&_dd]:text-body [&_dd]:text-ink"><div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5 max-[480px]:grid-cols-1"><dt>{props.tr('Database path')}</dt><dd class="break-all text-right font-mono max-[480px]:text-left">{databasePath()}</dd></div><div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5"><dt>{props.tr('Status')}</dt><dd class="text-right">{props.tr('Local')}</dd></div></dl>
    </section>

    <div class="grid grid-cols-2 gap-4 max-[820px]:grid-cols-1">
      <section class={card}>
        <h3 class="m-0 text-base font-semibold text-ink">{props.tr('Export backup')}</h3>
        <p class="m-0 text-sm text-muted">{props.tr('Create a backup file (.exoroute) of providers, combos, proxies, API keys and settings.')}</p>
        <div class="rounded-lg border border-warn/30 bg-warn/10 p-3 text-[12.5px] leading-[1.5] text-warn"><strong class="text-body font-semibold">{props.tr('Keep the master key separate.')}</strong><p class="mb-0 mt-1"><code>EXOROUTE_MASTER_KEY</code> {props.tr('is not included in exports and cannot be restored from a backup.')}</p></div>
        <div class="grid gap-1.5"><span class="text-xs text-muted">{props.tr('Include request logs in export')}</span><Checkbox checked={store.includeRequestLogs} disabled={store.busy !== ''} label={props.tr('Include request logs')} description="" className="text-body" ariaLabel={props.tr('Include request logs')} onCheckedChange={(checked) => { store.includeRequestLogs = checked === true; }} /></div>
        <button class={solidButton} type="button" disabled={store.busy !== ''} onClick={store.requestExport}><Download size={14} aria-hidden="true" />{props.tr('Export backup')}</button>
      </section>

      <section class={card}>
        <h3 class="m-0 text-base font-semibold text-ink">{props.tr('Import backup')}</h3>
        <p class="m-0 text-sm text-muted">{props.tr('Validate structure and version before replacing application data.')}</p>
        <div class="grid gap-1.5 rounded-[9px] border border-dashed border-rule-strong bg-surface-sunken p-3"><label class="grid gap-1.5 text-xs text-muted"><span>{props.tr('Backup file')} *</span><input class="h-[var(--control-height)] max-w-full rounded-lg border border-rule bg-surface px-2.5 text-xs text-ink file:me-2 file:rounded-md file:border file:border-rule file:bg-surface file:px-2 file:py-1" type="file" accept=".exoroute,application/octet-stream" aria-label={props.tr('Backup file')} onChange={store.handleFileSelection} /></label></div>
        {store.databaseFile && <div class="flex justify-between gap-3 rounded-control border border-rule bg-surface-sunken px-2.5 py-2 text-[12.5px] text-ink"><span class="min-w-0 break-all">{store.databaseFile.name}</span><span class="shrink-0">{formatFileSize(store.databaseFile.size)}</span></div>}
        <button class={solidButton} type="button" disabled={!store.databaseFile || store.busy !== ''} onClick={store.requestImport}><Upload size={14} aria-hidden="true" />{props.tr('Import backup')}</button>
      </section>
    </div>

    <Dialog copy={{ title: props.tr('Confirm database import'), closeLabel: props.tr('Close dialog') }} open={store.importDialogOpen} actions={{ onClose: () => { store.importDialogOpen = false; } }}>
      <div class="grid gap-3.5 p-5 pt-4"><div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{props.tr('Importing this backup replaces all current gateway data. This cannot be undone.')}</div><div class="action-row"><button class={button} type="button" onClick={() => { store.importDialogOpen = false; }}>{props.tr('Cancel')}</button><button class={solidButton} type="button" disabled={store.busy !== ''} onClick={store.importDatabase}>{props.tr('Import backup')}</button></div></div>
    </Dialog>
    <DatabaseStepUpDialog open={Boolean(operation())} operation={operation()} tr={props.tr} onClose={store.cancelStepUp} onAuthorized={store.runAuthorizedOperation} />
  </div>;
}
