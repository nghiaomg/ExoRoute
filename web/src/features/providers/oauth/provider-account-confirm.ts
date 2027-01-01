import { providerApi } from '../../../lib/api';
import type { Translate } from '../../../lib/format';

export interface HeldAccountIo {
  ask: (message: string) => boolean;
  decide: (providerId: string, flowId: string, accept: boolean) => Promise<{ status: 'connected' | 'failed' }>;
}

const browserIo: HeldAccountIo = {
  ask: (message) => window.confirm(message),
  decide: (providerId, flowId, accept) => providerApi.confirmProviderAuthAccount(providerId, flowId, accept),
};

/**
 * Asks the operator to confirm an account that a state-less sign-in produced,
 * then tells the backend the decision. Dismissing the prompt counts as a
 * rejection, so nothing is stored without an explicit confirmation.
 * Returns the flow's final status.
 */
export async function decideHeldProviderAccount(
  tr: Translate,
  providerId: string,
  flowId: string,
  accountName: string | null | undefined,
  io: HeldAccountIo = browserIo,
): Promise<'connected' | 'failed'> {
  const accepted = io.ask(tr('Connect the account "{account}"? Nothing is saved until you confirm.', { account: accountName || '—' }));
  const result = await io.decide(providerId, flowId, accepted);
  return result.status;
}
