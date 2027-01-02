import { screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import RequestAnalysisPanel from '../../../src/features/requests/RequestAnalysisPanel';
import { requestApi } from '../../../src/lib/api';
import { tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('request analysis panel', () => {
  test('loads when opened and shows percentiles, costs and errors', async () => {
    const analysis = vi.spyOn(requestApi, 'analysis').mockResolvedValue({
      requests: 4, failures: 2, partial: false,
      duration_ms: { p50: 50, p95: 800, p99: 900, samples: 4 },
      first_output_ms: null,
      models: [{ id: 'sample-model', name: null, requests: 4, cost_micro_usd: 400 }],
      providers: [{ id: 'p1', name: 'Primary', requests: 4, cost_micro_usd: 400 }],
      api_keys: [],
      errors: [{ status: 502, message: 'timeout after # s', count: 2 }],
    });
    const { container } = render(RequestAnalysisPanel, { props: { range: '7d', tr, locale: 'en' } });
    expect(analysis).not.toHaveBeenCalled();

    const details = container.querySelector('details') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));

    await waitFor(() => expect(screen.getByText('Primary')).toBeTruthy());
    expect(analysis).toHaveBeenCalledWith('7d', expect.anything());
    expect(screen.getByText('800 ms')).toBeTruthy();
    expect(screen.getByText('Not measured')).toBeTruthy();
    expect(screen.getByText(/timeout after # s/)).toBeTruthy();
  });
});
