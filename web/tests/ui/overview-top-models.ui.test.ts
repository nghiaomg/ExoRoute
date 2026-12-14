import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import OverviewTopModels from '../../src/features/overview/OverviewTopModels.svelte';
import { dashboardToast } from '../../src/lib/dashboard-ui';
import type { Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import type { RequestLog, RequestStatistics } from '../../lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const stats: RequestStatistics = {
  model_breakdown: [
    { model: 'gpt-6-luna', provider: 'opencode-go', requests: 120, input_tokens: 600, output_tokens: 400 },
    { model: 'beam-free', provider: 'openai-codex', requests: 80, input_tokens: 400, output_tokens: 200 },
  ],
  status: { rows: [] },
  series: { points: [] },
} as unknown as RequestStatistics;

const recent: RequestLog[] = [];

afterEach(() => {
  dashboardToast.set(null);
  vi.restoreAllMocks();
});

describe('overview top models', () => {
  test('renders rank, left-aligned model, horizontal share bar, tabular metrics, and flat action', async () => {
    const onNavigate = vi.fn();
    render(OverviewTopModels, { props: { tr, locale: 'en' as Locale, stats, recent, onNavigate } });

    const rows = screen.getAllByRole('button');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('gpt-6-luna')).toBeTruthy();
    expect(screen.getByText('opencode-go')).toBeTruthy();
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.getByText('Avg latency')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View requests' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Open requests for/ }).length).toBeGreaterThanOrEqual(2);

    await fireEvent.click(screen.getByRole('button', { name: /Open requests for gpt-6-luna/ }));
    expect(onNavigate).toHaveBeenCalledWith('requests');

    const viewRequests = screen.getByRole('button', { name: 'View requests' });
    expect(viewRequests.className).toContain('top-models-action');
  });
});
