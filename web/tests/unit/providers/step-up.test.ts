import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../../../src/lib/api/core/errors.ts';
import { runWithEndpointStepUp } from '../../../src/features/providers/oauth/provider-step-up';

const reauthRequired = () => new ApiError('step-up required', 403, false, false, 'admin_reauth_required');

test('an update that needs no step-up runs once and never asks for the password', async () => {
  let asked = 0;
  const result = await runWithEndpointStepUp(
    async () => 'saved',
    async () => { asked += 1; return 'unused'; },
  );
  assert.equal(result, 'saved');
  assert.equal(asked, 0);
});

test('a step-up refusal asks once, re-reads with the single-use proof, and retries', async () => {
  const tokens: Array<string | undefined> = [];
  const scopes: string[] = [];
  const result = await runWithEndpointStepUp(
    async (token) => {
      tokens.push(token);
      if (token === undefined) throw reauthRequired();
      return 'saved';
    },
    async () => 'correct-password',
    async (password) => {
      assert.equal(password, 'correct-password');
      scopes.push('provider_endpoint_change');
      return { step_up_token: 'proof-1' };
    },
  );
  assert.equal(result, 'saved');
  assert.deepEqual(tokens, [undefined, 'proof-1']);
  assert.deepEqual(scopes, ['provider_endpoint_change']);
});

test('a cancelled prompt rethrows the original refusal and sends no proof', async () => {
  let reauthCalls = 0;
  await assert.rejects(
    runWithEndpointStepUp(
      async () => { throw reauthRequired(); },
      async () => null,
      async () => { reauthCalls += 1; return { step_up_token: 'x' }; },
    ),
    (error: unknown) => error instanceof ApiError && error.code === 'admin_reauth_required',
  );
  assert.equal(reauthCalls, 0);
});

test('other failures are rethrown without asking for the password', async () => {
  let asked = 0;
  await assert.rejects(
    runWithEndpointStepUp(
      async () => { throw new ApiError('provider host is private', 400, false, false, 'validation'); },
      async () => { asked += 1; return 'pw'; },
    ),
    (error: unknown) => error instanceof ApiError && error.status === 400,
  );
  assert.equal(asked, 0);
});
