import { describe, expect, test } from 'vitest';
import { featureComponentLoader } from '../../src/app/feature-registry';
import DashboardApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage.svelte';

describe('feature registry route modules', () => {
  test('the parameterized key-detail route loads the api-keys shell that supplies detail actions', async () => {
    // ApiKeyDetailPage requires an `actions` prop that only the shell page
    // wires; loading it directly from the registry crashed at `actions.onBack`.
    const module = await featureComponentLoader('api-key-detail:key-1')();
    expect(module.default).toBe(DashboardApiKeysPage);
  });
});
