import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, requestApi } from '../../src/lib/api';
import type { GatewayCombo, Translate } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const combos: GatewayCombo[] = [
  {
    id: 'combo-1', name: 'smart-default', strategy: 'priority', enabled: true, description: 'Mô tả thử nghiệm',
    accepted_protocols: ['chat_completions'],
    targets: [{ provider_id: 'p1', model: 'gpt-4o', priority: 1, enabled: true, weight: 80 }],
  },
  {
    id: 'combo-2', name: 'coding-fast', strategy: 'round_robin', enabled: false,
    accepted_protocols: ['chat_completions'], targets: [],
  },
];

function setup() {
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], page_size: 6 });
  vi.spyOn(comboApi, 'combos').mockResolvedValue(combos);
  vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [{ id: 'p1', name: 'OpenAI', enabled: true }], next_cursor: null });
  return render(DashboardCombosPage, { props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {} } });
}

afterEach(() => vi.restoreAllMocks());

describe('v2 combos list', () => {
  test('renders sketch cards with chain items and combo counts', async () => {
    const { container } = setup();
    await screen.findByText('smart-default');
    const grid = container.querySelector('.combo-grid');
    expect(grid).not.toBeNull();
    expect(grid?.querySelectorAll('[data-combo-card]')).toHaveLength(2);
    expect(grid?.querySelectorAll('.combo-stats')).toHaveLength(0);
    const target = container.querySelector('.chain-item');
    expect(target?.querySelector('.chain-index')?.textContent).toBe('1');
    expect(target?.querySelector('.chain-labels .chain-provider')?.textContent).toBe('OpenAI');
    expect(target?.querySelector('.chain-labels .mono')?.textContent).toBe('gpt-4o');
    expect(container.querySelectorAll('dl.metrics > .metric').length).toBe(2);
  });

  test('status filter and clear filters narrow the list', async () => {
    const { container } = setup();
    await screen.findByText('smart-default');
    await fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'off' } });
    await waitFor(() => expect(screen.queryByText('smart-default')).toBeNull());
    expect(screen.getByText('coding-fast')).toBeTruthy();
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'mo ta' } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('smart-default')).toBeTruthy();
    expect(container.querySelectorAll('article[data-status]').length).toBe(2);
  });

  test('filters round robin combos', async () => {
    setup();
    await screen.findByText('smart-default');
    await fireEvent.change(screen.getByLabelText('Filter by strategy'), { target: { value: 'round_robin' } });
    expect(screen.queryByText('smart-default')).toBeNull();
    expect(screen.getByText('coding-fast')).toBeTruthy();
  });

  test('opens and closes the combo details', async () => {
    setup();
    await screen.findByText('smart-default');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(requestApi.requests).toHaveBeenCalledWith({ route_id: 'combo-1', route_alias: 'smart-default', limit: 6 }, expect.any(AbortSignal));
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('toggles a combo using the dedicated partial update', async () => {
    const update = vi.spyOn(comboApi, 'setComboEnabled').mockResolvedValue({ ok: true, updated_at: 'new' });
    setup();
    await screen.findByText('smart-default');
    await fireEvent.click(screen.getByRole('button', { name: 'Disable', exact: true }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('combo-1', false, undefined));
  });
  test('loads the selected combo routing preview and reruns it', async () => {
    const preview = vi.spyOn(comboApi, 'previewCombo')
      .mockResolvedValueOnce({ state: 'ready', strategy: 'priority', targets: [{ provider_id: 'p1', model: 'gpt-4o', weight: null }] })
      .mockResolvedValueOnce({ state: 'no_targets', strategy: 'priority', targets: [] });
    setup();
    await fireEvent.click((await screen.findAllByRole('button', { name: 'Test' }))[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('gpt-4o')).toBeTruthy();
    await fireEvent.click(dialog.getByRole('button', { name: 'Run again' }));
    expect(await dialog.findByText('No enabled targets for this protocol.')).toBeTruthy();
    expect(preview).toHaveBeenCalledTimes(2);
    expect(preview).toHaveBeenLastCalledWith('combo-1', 'chat_completions', expect.any(AbortSignal));
  });

  test('copies a combo with its description and targets in the disabled state', async () => {
    const create = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({ ok: true, id: 'copy', combo_id: 'copy' });
    setup();
    await fireEvent.click(await screen.findByRole('button', { name: 'Duplicate combo smart-default' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'smart-default-copy', enabled: false, description: 'Mô tả thử nghiệm', targets: combos[0].targets,
    })));
  });

});
