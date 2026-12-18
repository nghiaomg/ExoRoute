import { render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { get } from 'svelte/store';
import OverviewTopModels from '../../src/features/overview/OverviewTopModels.svelte';
import { dashboardToast, pendingRequestFilter } from '../../src/lib/dashboard-ui';
import type { Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import type { RequestStatistics } from '../../lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const stats: RequestStatistics = {
  model_breakdown: [
    { model: 'gpt-6-luna', provider: 'opencode-go', requests: 120, input_tokens: 600, output_tokens: 400, average_latency_ms: 812, cache_hit_rate: 20, successes: 118, success_rate: 98 },
    { model: 'beam-free', provider: 'openai-codex', requests: 80, input_tokens: 400, output_tokens: 200, average_latency_ms: 240, cache_hit_rate: 0, successes: 80, success_rate: 100 },
  ],
  status: { rows: [] },
  series: { points: [] },
} as unknown as RequestStatistics;

afterEach(() => {
  dashboardToast.set(null);
  pendingRequestFilter.set(null);
  vi.restoreAllMocks();
});

describe('overview top models', () => {
  test('rows carry real latency from the model breakdown, not a 50-row sample', async () => {
    const onNavigate = vi.fn();
    render(OverviewTopModels, { props: { tr, locale: 'en' as Locale, stats, onNavigate } });
    expect(screen.getByText('812 ms')).toBeTruthy();
    expect(screen.getByText('240 ms')).toBeTruthy();
  });

  test('renders rank, left-aligned model, horizontal share bar, tabular metrics, and flat action', async () => {
    const onNavigate = vi.fn();
    render(OverviewTopModels, { props: { tr, locale: 'en' as Locale, stats, onNavigate } });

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

    const viewRequests = screen.getByRole('button', { name: 'View requests' });
    expect(viewRequests.className).toContain('top-models-action');
  });

  test('row click drills into requests filtered by model and serving provider', async () => {
    const onNavigate = vi.fn();
    render(OverviewTopModels, { props: { tr, locale: 'en' as Locale, stats, onNavigate } });

    screen.getByRole('button', { name: /Open requests for gpt-6-luna/ }).click();
    expect(onNavigate).toHaveBeenCalledWith('requests');
    expect(get(pendingRequestFilter)).toEqual({ model: 'gpt-6-luna', providerId: 'opencode-go' });
  });
});
