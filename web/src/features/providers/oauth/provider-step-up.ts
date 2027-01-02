import { authApi } from '../../../lib/api/endpoints/auth';
import { ApiError } from '../../../lib/api/core/errors';

const PROVIDER_ENDPOINT_STEP_UP_SCOPE = 'provider_endpoint_change';

/**
 * Runs a provider update that may need a fresh admin password. The backend
 * answers `admin_reauth_required` when the update would send stored provider
 * credentials to a new origin or proxy. Then the user is asked for the
 * password once, and the update is retried with the single-use proof.
 * Any other failure, or a cancelled prompt, is rethrown unchanged.
 */
export async function runWithEndpointStepUp<T>(
  run: (stepUpToken?: string) => Promise<T>,
  askPassword: () => Promise<string | null>,
  reauthenticate: (password: string) => Promise<{ step_up_token: string }> = (password) =>
    authApi.reauthenticateAdmin(password, PROVIDER_ENDPOINT_STEP_UP_SCOPE),
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'admin_reauth_required') throw error;
    const password = await askPassword();
    if (!password) throw error;
    const proof = await reauthenticate(password);
    return run(proof.step_up_token);
  }
}
