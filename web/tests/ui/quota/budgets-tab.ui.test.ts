import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardQuotaPage from '../../../src/features/quota/DashboardQuotaPage';
import { providerApi } from '../../../src/lib/api';
import { apiKeyApi } from '../../../src/lib/api/endpoints/api-keys';
import { quotaApi } from '../../../src/lib/api/endpoints/quota';
import { tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('quota budgets tab', () => {
  test('lists API key budgets and saves a new cap', async () => {
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(quotaApi, 'providerQuotaOverview').mockResolvedValue({ providers: [], next_cursor: null } as never);
    vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({
      api_keys: [{ id: 'k1', name: 'staging', enabled: true, created_at: '', max_cost_micro_usd: 2_000_000, spent_cost_micro_usd: 500_000 }],
      next_cursor: null,
    } as never);
    const update = vi.spyOn(apiKeyApi, 'updateApiKey').mockResolvedValue({} as never);
    render(DashboardQuotaPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });

    await fireEvent.click(screen.getByRole('tab', { name: 'Budgets' }));
    const input = await screen.findByRole('spinbutton', { name: 'Budget for staging' });
    expect((input as HTMLInputElement).value).toBe('2');
    expect(screen.getByText(/25%/)).toBeTruthy();
    await fireEvent.input(input, { target: { value: '5' } });
    await fireEvent.submit(input.closest('form') as HTMLFormElement);
    await waitFor(() => expect(update).toHaveBeenCalledWith('k1', { max_cost_micro_usd: 5_000_000 }));
  });
});
