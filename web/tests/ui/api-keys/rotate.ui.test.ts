import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../../src/features/api-keys/DashboardApiKeysPage';
import { apiKeyApi, providerApi, statisticsApi } from '../../../src/lib/api';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const keys: GatewayApiKey[] = [
  { id: 'key-alpha', name: 'hao', enabled: true, created_at: '2026-11-01 00:00:00', last_used_at: '2026-11-01 00:00:00', allowed_models: ['gpt-4o'] },
  { id: 'key-bravo', name: 'exc', enabled: true, created_at: '2026-10-01 00:00:00', last_used_at: '2026-10-01 00:00:00' },
];

function setup() {
  vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue(keys);
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: keys, next_cursor: null } as never);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 100 }) as never);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({ range: '1d', keys: ids.map((id) => ({ api_key_id: id, total_requests: 10, successes: 10, failures: 0, success_rate: 100, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })) }) as never);
  return render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('API key rotation and card view alignment', () => {
  test('rotate asks for confirmation and shows the new one-time secret', async () => {
    const rotate = vi.spyOn(apiKeyApi, 'rotateApiKey').mockResolvedValue({
      id: 'key-alpha', name: 'hao', prefix: 'exo_key-a', enabled: true,
      created_at: '2026-11-01 00:00:00', last_used_at: null,
      key: 'exo_rotated_secret_123', warning: '',
    } as never);
    setup();
    await screen.findByRole('button', { name: 'hao' });
    const [rotateButton] = screen.getAllByRole('button', { name: 'More actions for hao' });
    expect(rotateButton.getAttribute('aria-haspopup')).toBe('menu');
    await fireEvent.click(rotateButton);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Regenerate key' }));
    expect(await screen.findByRole('heading', { name: 'Rotate API key?' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Rotate key' }));
    await waitFor(() => expect(rotate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('exo_rotated_secret_123')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Key created' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'I saved the key' }));
  }, 20_000);

  test('row menu exposes regenerate and toggle actions', async () => {
    setup();
    await screen.findByRole('button', { name: 'hao' });
    await fireEvent.click(screen.getByRole('button', { name: 'More actions for hao' }));
    expect(screen.getByRole('menuitem', { name: 'Regenerate key' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Disable key' })).toBeTruthy();
  });
});
