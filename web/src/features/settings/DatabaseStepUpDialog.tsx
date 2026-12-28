import Dialog from '../../components/ui/Dialog';
import PasswordInput from '../../components/ui/PasswordInput';
import { Check, LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import { createStepUpStore, type AuthorizedOperation, type StepUpOperation } from './database-stepup.store';

export interface DatabaseStepUpDialogProps {
  open: boolean;
  operation: StepUpOperation;
  tr: Translate;
  onClose: () => void;
  onAuthorized: (operation: AuthorizedOperation, proof: string) => Promise<void>;
}

export default function DatabaseStepUpDialog(props: DatabaseStepUpDialogProps) {
  const store = createStepUpStore(() => props.tr, { getOperation: () => props.operation, onClose: () => props.onClose(), onAuthorized: (operation, proof) => props.onAuthorized(operation, proof) });
  const description = () => props.operation === 'export'
    ? props.tr('Enter your admin password to authorize one database export.')
    : props.operation === 'delete-logs'
      ? props.tr('Enter your admin password to authorize deleting all request logs.')
      : props.tr('Enter your admin password to authorize this database import.');
  const kicker = () => props.operation === 'export' ? props.tr('Database export') : props.operation === 'delete-logs' ? props.tr('Delete request logs') : props.tr('Database import');
  const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink disabled:cursor-not-allowed disabled:opacity-55';
  const solidButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-ink! px-3 text-xs font-medium text-surface! disabled:cursor-not-allowed disabled:opacity-55';
  return <Dialog copy={{ title: props.tr('Confirm admin password'), kicker: kicker(), closeLabel: props.tr('Close dialog') }} open={props.open} actions={{ onClose: store.close }}>
    <form class="grid gap-3.5 p-5 pt-4" onSubmit={store.verifyPassword}>
      <p class="m-0 text-[13px] text-muted">{description()}</p>
      <PasswordInput label={props.tr('Admin password')} value={store.password} input={{ required: true, disabled: store.busy, autocomplete: 'current-password' }} visibilityToggleLabel={props.tr('Toggle password visibility')} className="" ariaLabel={props.tr('Admin password')} errorText="" helperText="" onValueChange={(value) => { store.password = value; }} />
      {store.errorMessage && <div class="text-xs text-fail" role="alert">{store.errorMessage}</div>}
      <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3">
        <button class={button} type="button" disabled={store.busy} onClick={store.close}>{props.tr('Cancel')}</button>
        <button class={solidButton} type="submit" disabled={store.busy || !store.password}>{store.busy ? <LoaderCircle size={14} class="animate-spin" /> : <Check size={14} />}{store.busy ? props.tr('Verifying password…') : props.tr('Continue')}</button>
      </div>
    </form>
  </Dialog>;
}
