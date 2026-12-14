<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { Check, LoaderCircle } from '@lucide/svelte';
  import PasswordInput from '../../components/ui/PasswordInput.svelte';
  import { type AdminAccessResult } from '../../lib/api';
  import { type Translate } from '../../lib/format';
  import { createPasswordChangeStore } from './password-change.store.svelte';

  let { tr, forced = false, initialCurrentPassword = '', onComplete, onCancel = () => {} }: { tr: Translate; forced?: boolean; initialCurrentPassword?: string; onComplete: (result: AdminAccessResult) => void; onCancel?: () => void } = $props();
  const store = createPasswordChangeStore(() => tr, { getForced: () => forced, getInitialCurrentPassword: () => initialCurrentPassword, onComplete: (r) => onComplete(r) });
</script>

<form class:login-form={forced} class="modal-form" onsubmit={store.submit}>
  <p class="modal-description">{tr(forced ? 'Your current admin password is a default or weak value. Choose a new password now to unlock ExoRoute.' : 'The new password is stored as a salted hash in the database and included in database backups. Use at least 12 characters and choose a unique phrase.')}</p>
  {#if !forced}<PasswordInput label={tr('Current password')} bind:value={store.currentPassword} visibilityToggleLabel={tr('Toggle password visibility')} input={{ required: true, autocomplete: 'current-password' }} />{/if}
  <PasswordInput label={tr('New password')} bind:value={store.newPassword} visibilityToggleLabel={tr('Toggle password visibility')} input={{ required: true, autocomplete: 'new-password', minlength: 12, maxlength: 128 }} />
  <PasswordInput label={tr('Confirm new password')} bind:value={store.confirmPassword} visibilityToggleLabel={tr('Toggle password visibility')} input={{ required: true, autocomplete: 'new-password', minlength: 12, maxlength: 128 }} />
  {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}</div>{/if}
  <div class="modal-actions">
    {#if !forced}<Button type="button" class="secondary-button" onclick={onCancel}>{tr('Cancel')}</Button>{/if}
    <Button class="primary-button" disabled={store.saving}>{#if store.saving}<LoaderCircle size={15} class="spin" />{:else}<Check size={15} />{/if}{tr(forced ? 'Set new password' : 'Save password')}</Button>
  </div>
</form>
