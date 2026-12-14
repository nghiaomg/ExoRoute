import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage.svelte';
import { apiKeyApi, providerApi, statisticsApi } from '../../src/lib/api';
import type { GatewayApiKey, Translate } from '../../src/lib/types';
import { statisticsFixture } from './support/statistics';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const keys: GatewayApiKey[] = [
  { id: 'key-alpha', name: 'cloud', enabled: true, created_at: '2026-11-01 00:00:00', last_used_at: '2026-11-01 00:00:00' },
];

function setup() {
  vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue(keys);
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: keys, next_cursor: null } as never);
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 10 }) as never);
  vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
  vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({ range: '1d', keys: ids.map((id) => ({ api_key_id: id, total_requests: 10, successes: 10, failures: 0, success_rate: 100, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })) }) as never);
  return render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: vi.fn() } });
}

afterEach(() => vi.restoreAllMocks());

describe('API key table action buttons', () => {
  test('CSV, JSON and Details use auto-width pill styling and preserve handlers', async () => {
    const exportKey = vi.spyOn(apiKeyApi, 'exportApiKey').mockResolvedValue(new Blob(['a,b'], { type: 'text/csv' }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    const onNavigate = vi.fn();
    vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue(keys);
  vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: keys, next_cursor: null } as never);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ total_requests: 10 }) as never);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(apiKeyApi, 'apiKeySummaries').mockImplementation(async (ids) => ({ range: '1d', keys: ids.map((id) => ({ api_key_id: id, total_requests: 10, successes: 10, failures: 0, success_rate: 100, input_tokens: 0, output_tokens: 0, cached_tokens: 0 })) }) as never);
    render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate } });

    const csv = await screen.findByRole('button', { name: 'Export CSV for cloud' });
    const json = screen.getByRole('button', { name: 'Export JSON for cloud' });
    const details = screen.getByRole('button', { name: 'Details' });

    for (const button of [csv, json, details]) {
      expect(button.classList.contains('key-action-pill')).toBe(true);
      expect(button.classList.contains('btn-xs-outline')).toBe(true);
      expect(button.className).not.toMatch(/\bw-7\b|\bw-8\b|icon-button/);
    }

    await fireEvent.click(csv);
    await waitFor(() => expect(exportKey).toHaveBeenCalledWith('key-alpha', 'csv', '24h'));

    await fireEvent.click(json);
    await waitFor(() => expect(exportKey).toHaveBeenCalledWith('key-alpha', 'json', '24h'));

    await fireEvent.click(details);
    expect(onNavigate).toHaveBeenCalledWith('api-key-detail:key-alpha');
  }, 20000);
});
