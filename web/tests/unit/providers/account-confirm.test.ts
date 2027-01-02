import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideHeldProviderAccount, type HeldAccountIo } from '../../../src/features/providers/oauth/provider-account-confirm';

const tr = (key: string, vars?: Record<string, string | number>) =>
  vars ? key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name])) : key;

function recordingIo(accepted: boolean, outcome: 'connected' | 'failed') {
  const calls: Array<{ providerId: string; flowId: string; accept: boolean }> = [];
  const prompts: string[] = [];
  const io: HeldAccountIo = {
    ask: (message) => {
      prompts.push(message);
      return accepted;
    },
    decide: async (providerId, flowId, accept) => {
      calls.push({ providerId, flowId, accept });
      return { status: outcome };
    },
  };
  return { io, calls, prompts };
}

test('an accepted prompt sends the decision and names the account', async () => {
  const { io, calls, prompts } = recordingIo(true, 'connected');
  const status = await decideHeldProviderAccount(tr, 'cline-provider', 'flow-1', 'operator@example.test', io);
  assert.equal(status, 'connected');
  assert.deepEqual(calls, [{ providerId: 'cline-provider', flowId: 'flow-1', accept: true }]);
  assert.match(prompts[0], /operator@example\.test/);
});

test('a dismissed prompt is sent as a rejection, never as a confirmation', async () => {
  const { io, calls } = recordingIo(false, 'failed');
  const status = await decideHeldProviderAccount(tr, 'cline-provider', 'flow-1', 'operator@example.test', io);
  assert.equal(status, 'failed');
  assert.deepEqual(calls, [{ providerId: 'cline-provider', flowId: 'flow-1', accept: false }]);
});
