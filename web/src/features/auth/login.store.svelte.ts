import { authApi, type AdminLoginResult } from '../../lib/api';
import { keyPortalApi, KeyPortalError, type KeyPortalSession } from '../../lib/api/keyPortal';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type LoginMode = 'admin' | 'key';

export function createLoginStore(getTr: () => Translate, onLogin: (result: AdminLoginResult, enteredPassword: string) => void, onKeyPortalLogin: (session: KeyPortalSession) => void) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let passwordDraft = $state('');
  let apiKeyDraft = $state('');
  let loginMode = $state<LoginMode>('admin');
  let saving = $state(false);
  let errorMessage = $state('');

  function switchMode(mode: LoginMode): void {
    loginMode = mode;
    errorMessage = '';
  }

  async function signInWithKey(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    errorMessage = '';
    saving = true;
    try {
      const session = await keyPortalApi.login(apiKeyDraft);
      onKeyPortalLogin(session);
    } catch (error) {
      errorMessage = error instanceof KeyPortalError && error.status === 401
        ? tr('The API key was not accepted. Check the key and try again.')
        : localizedError(error, 'Could not open the key portal. Try again.', tr);
    } finally {
      apiKeyDraft = '';
      saving = false;
    }
  }

  async function signIn(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    errorMessage = '';
    saving = true;
    try {
      const enteredPassword = passwordDraft;
      const result = await authApi.adminLogin(enteredPassword);
      passwordDraft = '';
      onLogin(result, enteredPassword);
    } catch (error) {
      errorMessage = localizedError(error, 'Admin access was denied. Check the password and try again.', tr);
    } finally {
      saving = false;
    }
  }

  return {
    signIn, signInWithKey, switchMode,
    get passwordDraft() { return passwordDraft; }, set passwordDraft(v: typeof passwordDraft) { passwordDraft = v; },
    get apiKeyDraft() { return apiKeyDraft; }, set apiKeyDraft(v: typeof apiKeyDraft) { apiKeyDraft = v; },
    get loginMode() { return loginMode; }, set loginMode(v: typeof loginMode) { loginMode = v; },
    get saving() { return saving; }, set saving(v: typeof saving) { saving = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type LoginStore = ReturnType<typeof createLoginStore>;

