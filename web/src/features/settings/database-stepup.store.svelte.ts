import { authApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type StepUpOperation = '' | 'export' | 'import' | 'delete-logs' | 'operational-settings' | 'resource-limits' | 'api-key-management';
export type AuthorizedOperation = 'export' | 'import' | 'delete-logs' | 'operational-settings' | 'resource-limits' | 'api-key-management';

export interface StepUpOptions {
  getOperation: () => StepUpOperation;
  onClose: () => void;
  onAuthorized: (operation: AuthorizedOperation, proof: string) => Promise<void>;
}

export function createStepUpStore(getTr: () => Translate, options: StepUpOptions) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let password = $state('');
  let busy = $state(false);
  let errorMessage = $state('');

  async function verifyPassword(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const operation = options.getOperation();
    if (operation !== 'export' && operation !== 'import' && operation !== 'delete-logs' && operation !== 'operational-settings' && operation !== 'resource-limits' && operation !== 'api-key-management') return;
    if (busy || !password) return;
    const authorizedOperation = operation;
    errorMessage = '';
    busy = true;
    try {
      const result = await authApi.reauthenticateAdmin(password, authorizedOperation === 'export' ? 'database_export' : authorizedOperation === 'delete-logs' ? 'request_log_deletion' : authorizedOperation === 'operational-settings' ? 'operational_settings' : authorizedOperation === 'resource-limits' ? 'resource_limits' : authorizedOperation === 'api-key-management' ? 'api_key_management' : 'database_import');
      password = '';
      // Authorize BEFORE closing: the API-keys page wires `onClose` to a
      // cancel that clears and rejects the pending action, so closing first
      // would cancel the very action this proof is about to run. Other
      // callers only reset their dialog-open flags on close, which the
      // authorized handler also does, so this order is safe for them too.
      await options.onAuthorized(authorizedOperation, result.step_up_token);
      options.onClose();
    } catch (error) {
      errorMessage = localizedError(error, 'Could not reach the ExoRoute API. Check that the gateway is running and try again.', tr);
    } finally {
      busy = false;
    }
  }

  function close(): void {
    if (busy) return;
    password = '';
    errorMessage = '';
    options.onClose();
  }

  return {
    verifyPassword, close,
    get password() { return password; }, set password(v: typeof password) { password = v; },
    get busy() { return busy; }, set busy(v: typeof busy) { busy = v; },
    get errorMessage() { return errorMessage; }, set errorMessage(v: typeof errorMessage) { errorMessage = v; },
  };
}
export type StepUpStore = ReturnType<typeof createStepUpStore>;
