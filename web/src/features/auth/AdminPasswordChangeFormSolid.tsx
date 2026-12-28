import { Check, LoaderCircle } from 'lucide-solid';
import { createPasswordChangeStore } from './password-change.store';
import PasswordInputSolid from '../../components/ui/PasswordInputSolid';
import type { PasswordInputAttrs } from '../../components/ui/PasswordInputSolid';
import type { AdminAccessResult } from '../../lib/api';
import type { Translate } from '../../lib/format';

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
      <p class="text-[14px]! leading-[1.55]! text-ink">{props.tr(props.forced ? 'Your current admin password is a default or weak value. Choose a new password now to unlock ExoRoute.' : 'The new password is stored as a salted hash in the database and included in database backups. Use at least 12 characters and choose a unique phrase.')}</p>
      {!props.forced && passwordField('Current password', store.currentPassword, (value) => { store.currentPassword = value; }, 'current-password')}
      {passwordField('New password', store.newPassword, (value) => { store.newPassword = value; }, 'new-password')}
      {passwordField('Confirm new password', store.confirmPassword, (value) => { store.confirmPassword = value; }, 'new-password')}
      {store.errorMessage && <div class="rounded-lg border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-[var(--fail-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-fail" role="alert">{store.errorMessage}</div>}
      <div class="mt-3 flex flex-wrap justify-end gap-[8px] border-t border-[var(--rule)] px-5 py-[14px]">
        {!props.forced && <button type="button" class="shared-button button-control button-secondary button-size-default secondary-button" onClick={props.onCancel}>{props.tr('Cancel')}</button>}
        <button class="shared-button button-control button-primary button-size-default primary-button" disabled={store.saving}>
          {store.saving ? <LoaderCircle size={15} class="spin" /> : <Check size={15} />}
          {props.tr(props.forced ? 'Set new password' : 'Save password')}
        </button>
      </div>
    </form>
  );
}
