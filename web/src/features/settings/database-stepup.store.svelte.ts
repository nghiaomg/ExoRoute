import { authApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type StepUpOperation = '' | 'export' | 'import' | 'delete-logs';
export type AuthorizedOperation = 'export' | 'import' | 'delete-logs';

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
    if (operation !== 'export' && operation !== 'import' && operation !== 'delete-logs') return;
    if (busy || !password) return;
    const authorizedOperation = operation;
    errorMessage = '';
    busy = true;
    try {
      const result = await authApi.reauthenticateAdmin(password, authorizedOperation === 'export' ? 'database_export' : authorizedOperation === 'delete-logs' ? 'request_log_deletion' : 'database_import');
      password = '';
      options.onClose();
      await options.onAuthorized(authorizedOperation, result.step_up_token);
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
