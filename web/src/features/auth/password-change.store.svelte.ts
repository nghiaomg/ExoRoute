import { settingsApi, type AdminAccessResult } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export interface PasswordChangeOptions {
  getForced: () => boolean;
  getInitialCurrentPassword: () => string;
  onComplete: (result: AdminAccessResult) => void;
}

export function createPasswordChangeStore(getTr: () => Translate, options: PasswordChangeOptions) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let currentPassword = $state('');
  let seededPassword = $state<string | null>(null);
  let newPassword = $state('');
  let confirmPassword = $state('');
  let saving = $state(false);
  let errorMessage = $state('');

  $effect(() => { if (options.getForced() && seededPassword !== options.getInitialCurrentPassword()) { seededPassword = options.getInitialCurrentPassword(); currentPassword = seededPassword; } });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    errorMessage = '';
    if (newPassword !== confirmPassword) {
      errorMessage = tr('The new passwords do not match.');
      return;
    }
    saving = true;
    try {
      const result = await settingsApi.changeAdminPassword(currentPassword, newPassword);
      currentPassword = '';
      newPassword = '';
      confirmPassword = '';
      options.onComplete(result);
    } catch (error) {
      errorMessage = localizedError(error, 'Could not change the admin password.', tr);
    } finally {
      saving = false;
    }
  }

  return {
    submit,
    get currentPassword() { return currentPassword; }, set currentPassword(v: typeof currentPassword) { currentPassword = v; },
    get newPassword() { return newPassword; }, set newPassword(v: typeof newPassword) { newPassword = v; },
    get confirmPassword() { return confirmPassword; }, set confirmPassword(v: typeof confirmPassword) { confirmPassword = v; },
    get saving() { return saving; }, set saving(v: typeof saving) { saving = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type PasswordChangeStore = ReturnType<typeof createPasswordChangeStore>;
