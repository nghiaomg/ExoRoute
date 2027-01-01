import { createSignal } from 'solid-js';
import { authApi, type AdminLoginResult } from '../../lib/api';
import { keyPortalApi, KeyPortalError, type KeyPortalSession } from '../../lib/api/keyPortal';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type LoginMode = 'admin' | 'key';

export function createLoginStore(getTr: () => Translate, onLogin: (result: AdminLoginResult, enteredPassword: string) => void, onKeyPortalLogin: (session: KeyPortalSession) => void) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  const [passwordDraft, setPasswordDraft] = createSignal('');
  const [apiKeyDraft, setApiKeyDraft] = createSignal('');
  const [loginMode, setLoginMode] = createSignal<LoginMode>('admin');
  const [saving, setSaving] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal('');

  function switchMode(mode: LoginMode): void {
    setLoginMode(mode);
    setErrorMessage('');
  }

  async function signInWithKey(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage('');
    setSaving(true);
    try {
      const session = await keyPortalApi.login(apiKeyDraft());
      onKeyPortalLogin(session);
    } catch (error) {
      setErrorMessage(error instanceof KeyPortalError && error.status === 401
        ? tr('The API key was not accepted. Check the key and try again.')
        : localizedError(error, 'Could not open the key portal. Try again.', tr));
    } finally {
      setApiKeyDraft('');
      setSaving(false);
    }
  }

  async function signIn(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage('');
    setSaving(true);
    try {
      const enteredPassword = passwordDraft();
      const result = await authApi.adminLogin(enteredPassword);
      setPasswordDraft('');
      onLogin(result, enteredPassword);
    } catch (error) {
      setErrorMessage(localizedError(error, 'Admin access was denied. Check the password and try again.', tr));
    } finally {
      setSaving(false);
    }
  }

  return {
    signIn,
    signInWithKey,
    switchMode,
    get passwordDraft() { return passwordDraft(); },
    set passwordDraft(value: string) { setPasswordDraft(value); },
    get apiKeyDraft() { return apiKeyDraft(); },
    set apiKeyDraft(value: string) { setApiKeyDraft(value); },
    get loginMode() { return loginMode(); },
    get saving() { return saving(); },
    get errorMessage() { return errorMessage(); },
  };
}

export type LoginStore = ReturnType<typeof createLoginStore>;
