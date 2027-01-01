import { Check, LoaderCircle } from 'lucide-solid';
import { createPasswordChangeStore } from './password-change.store';
import PasswordInputSolid from '../../components/ui/PasswordInput';
import type { PasswordInputAttrs } from '../../components/ui/PasswordInput';
import type { AdminAccessResult } from '../../lib/api';
import type { Translate } from '../../lib/format';

const sharedButton = 'inline-flex items-center justify-center min-h-[var(--control-height)] px-2.5 border border-transparent rounded-control bg-transparent text-ink text-[12px] font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:not-disabled:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0';
const formError = 'm-0 px-[11px] py-[9px] rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg text-[12px] leading-[1.45] text-fail';
const spinIcon = '[animation:spin_900ms_linear_infinite]';

export interface AdminPasswordChangeFormSolidProps {
  tr: Translate;
  forced: boolean;
  initialCurrentPassword: string;
  onComplete: (result: AdminAccessResult) => void;
  onCancel: () => void;
}

export default function AdminPasswordChangeFormSolid(props: AdminPasswordChangeFormSolidProps) {
  const store = createPasswordChangeStore(
    () => props.tr,
    {
      getForced: () => props.forced,
      getInitialCurrentPassword: () => props.initialCurrentPassword,
      onComplete: (result) => props.onComplete(result),
    },
  );

  function passwordField(label: string, value: string, onValueChange: (value: string) => void, autocomplete: PasswordInputAttrs['autocomplete']) {
    return (
      <PasswordInputSolid
        label={props.tr(label)}
        value={value}
        input={{ required: true, autocomplete, minlength: autocomplete === 'new-password' ? 12 : undefined, maxlength: autocomplete === 'new-password' ? 128 : undefined }}
        visibilityToggleLabel={props.tr('Toggle password visibility')}
        className=""
        errorText=""
        helperText=""
        onValueChange={onValueChange}
      />
    );
  }

  return (
    <form class="block min-w-0" onSubmit={store.submit}>
      <p class="text-sm leading-[1.55] text-ink">{props.tr(props.forced ? 'Your current admin password is a default or weak value. Choose a new password now to unlock ExoRoute.' : 'The new password is stored as a salted hash in the database and included in database backups. Use at least 12 characters and choose a unique phrase.')}</p>
      {!props.forced && passwordField('Current password', store.currentPassword, (value) => { store.currentPassword = value; }, 'current-password')}
      {passwordField('New password', store.newPassword, (value) => { store.newPassword = value; }, 'new-password')}
      {passwordField('Confirm new password', store.confirmPassword, (value) => { store.confirmPassword = value; }, 'new-password')}
      {store.errorMessage && <div class={formError} role="alert">{store.errorMessage}</div>}
      <div class="action-row mt-3 pb-3.5">
        {!props.forced && <button type="button" class={`${sharedButton} gap-[7px]`} onClick={props.onCancel}>{props.tr('Cancel')}</button>}
        <button class={`${sharedButton} gap-[7px]`} disabled={store.saving}>
          {store.saving ? <LoaderCircle size={15} class={spinIcon} /> : <Check size={15} />}
          {props.tr(props.forced ? 'Set new password' : 'Save password')}
        </button>
      </div>
    </form>
  );
}
