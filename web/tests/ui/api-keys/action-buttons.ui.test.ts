import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../../src/features/api-keys/DashboardApiKeysPage';
import { apiKeyApi, providerApi, statisticsApi } from '../../../src/lib/api';
import type { GatewayApiKey } from '../../../src/lib/types';
import type { Translate } from '../../../src/lib/format';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const keys: GatewayApiKey[] = [
  { id: 'key-alpha', name: 'cloud', enabled: true, created_at: '2026-11-01 00:00:00', last_used_at: '2026-11-01 00:00:00' },
];

function setup(onNavigate = vi.fn()) {
  vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue(keys);
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: keys, next_cursor: null } as never);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 10 }) as never);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({ range: '1d', keys: ids.map((id) => ({ api_key_id: id, total_requests: 10, successes: 10, failures: 0, success_rate: 100, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })) }) as never);
  return render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate } });
}

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('API key table action buttons', () => {
  test('details is an accessible icon button that opens the key', async () => {
    const onNavigate = vi.fn();
    setup(onNavigate);
    const details = await screen.findByRole('button', { name: 'Details' });
    expect(details.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(details.getAttribute('title')).toBe('Details');
    expect(details.textContent?.trim()).toBe('');
    await fireEvent.click(details);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('api-key-detail:key-alpha');
  });
});
