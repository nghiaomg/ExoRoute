import { createMutable } from 'solid-js/store';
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
  const state = createMutable({ password: '', busy: false, errorMessage: '' });

  async function verifyPassword(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const operation = options.getOperation();
    if (operation !== 'export' && operation !== 'import' && operation !== 'delete-logs') return;
    if (state.busy || !state.password) return;
    state.errorMessage = '';
    state.busy = true;
    try {
      const purpose = operation === 'export' ? 'database_export' : operation === 'delete-logs' ? 'request_log_deletion' : 'database_import';
      const result = await authApi.reauthenticateAdmin(state.password, purpose);
      state.password = '';
      options.onClose();
      await options.onAuthorized(operation, result.step_up_token);
    } catch (error) {
      state.errorMessage = localizedError(error, 'Could not reach the ExoRoute API. Check that the gateway is running and try again.', tr);
    } finally { state.busy = false; }
  }

  function close(): void {
    if (state.busy) return;
    state.password = '';
    state.errorMessage = '';
    options.onClose();
  }

  return {
    verifyPassword, close,
    get password() { return state.password; }, set password(value: string) { state.password = value; },
    get busy() { return state.busy; }, get errorMessage() { return state.errorMessage; },
  };
}

export type StepUpStore = ReturnType<typeof createStepUpStore>;
