import { createEffect, createSignal } from 'solid-js';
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
  const [currentPassword, setCurrentPassword] = createSignal('');
  const [seededPassword, setSeededPassword] = createSignal<string | null>(null);
  const [newPassword, setNewPassword] = createSignal('');
  const [confirmPassword, setConfirmPassword] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');

  createEffect(() => {
    const initial = options.getInitialCurrentPassword();
    if (options.getForced() && seededPassword() !== initial) {
      setSeededPassword(initial);
      setCurrentPassword(initial);
    }
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage('');
    if (newPassword() !== confirmPassword()) {
      setErrorMessage(tr('The new passwords do not match.'));
      return;
    }
    setSaving(true);
    try {
      const result = await settingsApi.changeAdminPassword(currentPassword(), newPassword());
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      options.onComplete(result);
    } catch (error) {
      setErrorMessage(localizedError(error, 'Could not change the admin password.', tr));
    } finally {
      setSaving(false);
    }
  }

  return {
    submit,
    get currentPassword() { return currentPassword(); },
    set currentPassword(value: string) { setCurrentPassword(value); },
    get newPassword() { return newPassword(); },
    set newPassword(value: string) { setNewPassword(value); },
    get confirmPassword() { return confirmPassword(); },
    set confirmPassword(value: string) { setConfirmPassword(value); },
    get saving() { return saving(); },
    get errorMessage() { return errorMessage(); },
  };
}

export type PasswordChangeStore = ReturnType<typeof createPasswordChangeStore>;
