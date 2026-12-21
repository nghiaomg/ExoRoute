import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, statisticsApi } from '../../src/lib/api';
import type { GatewayCombo, Translate } from '../../src/lib/types';
import { statisticsFixture } from './support/statistics';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const combos: GatewayCombo[] = [
  {
    id: 'combo-1', name: 'smart-default', strategy: 'priority', enabled: true,
    accepted_protocols: ['chat_completions'],
    targets: [{ provider_id: 'p1', model: 'gpt-4o', priority: 1, enabled: true, weight: 80 }],
  },
  {
    id: 'combo-2', name: 'coding-fast', strategy: 'round_robin', enabled: false,
    accepted_protocols: ['chat_completions'], targets: [],
  },
];

function setup() {
  vi.spyOn(comboApi, 'combos').mockResolvedValue(combos);
  vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [{ id: 'p1', name: 'OpenAI', enabled: true }], next_cursor: null });
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ route_breakdown: [] }));
  return render(DashboardCombosPage, { props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {} } });
}

afterEach(() => vi.restoreAllMocks());

describe('v2 combos list', () => {
  test('renders sketch cards with chain items and combo stats', async () => {
    const { container } = setup();
    await screen.findByText('smart-default');
    expect(container.querySelector('.combo-grid')).not.toBeNull();
    expect(container.querySelector('.chain-item .chain-index')?.textContent).toBe('1');
    expect(container.querySelectorAll('dl.metrics > .metric').length).toBe(4);
  });

  test('status filter and clear filters narrow the list', async () => {
    const { container } = setup();
    await screen.findByText('smart-default');
    await fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'off' } });
    await waitFor(() => expect(screen.queryByText('smart-default')).toBeNull());
    expect(screen.getByText('coding-fast')).toBeTruthy();
    await fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('smart-default')).toBeTruthy();
    expect(container.querySelectorAll('article[data-status]').length).toBe(2);
  });
});
