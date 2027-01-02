import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildComboTargets, targetsFromCombo } from '../../../src/features/combos/combos.targets';

test('weighted nested combo does not acquire an unsupported weight', () => {
  const drafts = targetsFromCombo([{ combo_id: 'nested', provider_id: '', model: '', priority: 1, enabled: true }], () => 1);
  assert.deepEqual(buildComboTargets(drafts, 'weighted'), [{ combo_id: 'nested', provider_id: '', model: '', priority: 1, enabled: true }]);
});

test('editing a provider target preserves its protocol', () => {
  const drafts = targetsFromCombo([{ provider_id: 'p', model: 'm', priority: 1, enabled: true, protocol: 'responses' }], () => 1);
  assert.equal(buildComboTargets(drafts, 'priority')[0].protocol, 'responses');
});
