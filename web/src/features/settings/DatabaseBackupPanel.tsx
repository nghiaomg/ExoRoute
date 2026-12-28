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
  const panel = 'rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]';
  const button = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-ink! px-3 text-xs font-medium text-surface! disabled:cursor-not-allowed disabled:opacity-55';
  const databasePath = () => props.dbPath ?? '~/.exoroute/exoroute.lmdb';
  const operation = () => store.stepUpOperation as BackupOperation;
  return <div class="grid gap-[18px]">
    {store.errorMessage && <div class="rounded-lg border border-fail/30 bg-fail/10 p-3 text-xs text-fail" role="alert">{store.errorMessage}</div>}
    {store.successMessage && <div class="rounded-lg border border-ok/30 bg-ok/10 p-3 text-xs text-ok" role="status">{store.successMessage}</div>}
    <section class={panel}>
      <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Storage location & status')}</h2><p class="mt-1 text-[13px] text-muted">{props.tr('ExoRoute owns one local LMDB environment; only one process may write at a time.')}</p></header>
      <dl class="grid gap-0 [&>div]:items-baseline [&>div]:border-b [&>div]:border-[var(--rule)] [&>div]:py-2 [&>div:last-child]:border-b-0 [&_dt]:text-[12px] [&_dt]:text-muted [&_dd]:m-0 [&_dd]:text-[13px] [&_dd]:text-ink"><div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-[6px] max-[480px]:grid-cols-1"><dt>{props.tr('Database path')}</dt><dd class="break-all text-right font-mono max-[480px]:text-left">{databasePath()}</dd></div><div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-[6px]"><dt>{props.tr('Status')}</dt><dd class="text-right">{props.tr('Local')}</dd></div></dl>
    </section>

    <div class="grid grid-cols-2 gap-4 max-[820px]:grid-cols-1">
      <section class={`${panel} grid content-start gap-3`}>
        <h3 class="m-0 text-base font-semibold text-ink">{props.tr('Export backup')}</h3>
        <p class="m-0 text-sm text-muted">{props.tr('Create a JSON backup of providers, combos, proxies, API keys and settings.')}</p>
        <div class="rounded-lg border border-warn/30 bg-warn/10 p-3 text-[12.5px] leading-[1.5] text-warn"><strong class="text-[13px] font-semibold">{props.tr('Keep the master key separate.')}</strong><p class="mb-0 mt-1"><code>EXOROUTE_MASTER_KEY</code> {props.tr('is not included in exports and cannot be restored from a backup.')}</p></div>
        <div class="grid gap-2"><span class="text-xs text-muted">{props.tr('Include request logs in export')}</span><Checkbox checked={store.includeRequestLogs} disabled={store.busy !== ''} label={props.tr('Include request logs')} description="" className="text-[13px]" ariaLabel={props.tr('Include request logs')} onCheckedChange={(checked) => { store.includeRequestLogs = checked === true; }} /></div>
        <button class={solidButton} type="button" disabled={store.busy !== ''} onClick={store.requestExport}><Download size={14} aria-hidden="true" />{props.tr('Export backup')}</button>
      </section>

      <section class={`${panel} grid content-start gap-3`}>
        <h3 class="m-0 text-base font-semibold text-ink">{props.tr('Import backup')}</h3>
        <p class="m-0 text-sm text-muted">{props.tr('Validate structure and version before replacing application data.')}</p>
        <div class="grid gap-2 rounded-[9px] border border-dashed border-[var(--rule-strong)] bg-surface-sunken p-3"><label class="grid gap-1.5 text-xs text-muted"><span>{props.tr('Backup file')} *</span><input class="h-[34px] max-w-full rounded-lg border border-[var(--rule)] bg-surface px-[10px] text-xs text-ink file:me-2 file:rounded-md file:border file:border-[var(--rule)] file:bg-surface file:px-2 file:py-1" type="file" accept="application/json,.json" aria-label={props.tr('Backup file')} onChange={store.handleFileSelection} /></label></div>
        {store.databaseFile && <div class="flex justify-between gap-3 rounded-[7px] border border-[var(--rule)] bg-surface-sunken px-2.5 py-[7px] text-[12.5px] text-ink"><span class="min-w-0 break-all">{store.databaseFile.name}</span><span class="shrink-0">{formatFileSize(store.databaseFile.size)}</span></div>}
        <button class={solidButton} type="button" disabled={!store.databaseFile || store.busy !== ''} onClick={store.requestImport}><Upload size={14} aria-hidden="true" />{props.tr('Import backup')}</button>
      </section>
    </div>

    <Dialog copy={{ title: props.tr('Confirm database import'), closeLabel: props.tr('Close dialog') }} open={store.importDialogOpen} actions={{ onClose: () => { store.importDialogOpen = false; } }}>
      <div class="grid gap-3 p-5 pt-4"><div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{props.tr('Importing this backup replaces all current gateway data. This cannot be undone.')}</div><div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3"><button class={button} type="button" onClick={() => { store.importDialogOpen = false; }}>{props.tr('Cancel')}</button><button class={solidButton} type="button" disabled={store.busy !== ''} onClick={store.importDatabase}>{props.tr('Import backup')}</button></div></div>
    </Dialog>
    <DatabaseStepUpDialog open={Boolean(operation())} operation={operation()} tr={props.tr} onClose={store.cancelStepUp} onAuthorized={store.runAuthorizedOperation} />
  </div>;
}
