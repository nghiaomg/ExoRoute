import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPageSolid from '../../src/features/combos/DashboardCombosPageSolid';
import { comboApi, modelTestApi, providerApi, requestApi, statisticsApi } from '../../src/lib/api';
import { dashboardToast, dismissDashboardToast } from '../../src/lib/dashboard-ui';
import type { GatewayCombo, Translate } from '../../src/lib/types';
import { cleanupSolid, renderSolid } from './solid-test-utils';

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

function setup(providers = [{ id: 'p1', name: 'OpenAI', enabled: true }]) {
  vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], page_size: 6 });
  vi.spyOn(comboApi, 'combos').mockResolvedValue(combos);
  vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers, next_cursor: null });
  renderSolid(DashboardCombosPageSolid, { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {} });
}

afterEach(() => { cleanupSolid(); dismissDashboardToast(); dashboardToast.set(null); vi.restoreAllMocks(); });

describe('Solid combos route', () => {
  test('renders combo cards, target chains and summary metrics', async () => {
    const statistics = vi.spyOn(statisticsApi, 'statistics');
    setup();
    await screen.findByText('smart-default');
    const grid = document.querySelector('[data-combo-card]')?.parentElement;
    expect(grid?.querySelectorAll('[data-combo-card]')).toHaveLength(2);
    expect(document.querySelectorAll('dl.metrics > .metric')).toHaveLength(2);
    const target = document.querySelector('.font-mono');
    expect(target?.textContent).toContain('smart-default');
    expect(screen.getByText('OpenAI')).toBeTruthy();
    expect(screen.getByText('gpt-4o')).toBeTruthy();
    expect(statistics).not.toHaveBeenCalled();
    for (const label of ['Attempts', 'Attempts routed', 'Success rate', 'Latency', 'Share']) expect(screen.queryByText(label, { exact: true })).toBeNull();
  });

  test('filters by status, strategy and search and clears filters', async () => {
    setup();
    await screen.findByText('smart-default');
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'off' } });
    expect(screen.queryByText('smart-default')).toBeNull();
    expect(screen.getByText('coding-fast')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Filter by strategy'), { target: { value: 'round_robin' } });
    expect(screen.queryByText('smart-default')).toBeNull();
    expect(screen.getByText('coding-fast')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter by strategy'), { target: { value: 'all' } });
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'not a match' } });
    expect(screen.getByText('No combos match the current filters.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('smart-default')).toBeTruthy();
  });

  test('opens details with recent requests and closes the drawer', async () => {
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(requestApi.requests).toHaveBeenCalledWith({ route_id: 'combo-1', route_alias: 'smart-default', limit: 6 }, expect.any(AbortSignal));
    expect(within(dialog).getByText('Recent requests')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('loads preview, reruns it and toggles using the partial update API', async () => {
    const preview = vi.spyOn(comboApi, 'previewCombo')
      .mockResolvedValueOnce({ state: 'ready', strategy: 'priority', targets: [{ provider_id: 'p1', model: 'gpt-4o', weight: null }] })
      .mockResolvedValueOnce({ state: 'no_targets', strategy: 'priority', targets: [] });
    const toggle = vi.spyOn(comboApi, 'setComboEnabled').mockResolvedValue({ ok: true, updated_at: 'new' });
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getAllByRole('button', { name: 'Test' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('gpt-4o')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run again' }));
    expect(await within(dialog).findByText('No enabled targets for this protocol.')).toBeTruthy();
    expect(preview).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Disable', exact: true }));
    await waitFor(() => expect(toggle).toHaveBeenCalledWith('combo-1', false, undefined));
  });

  test('duplicates combos disabled with their description and targets', async () => {
    const create = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({ ok: true, id: 'copy', combo_id: 'copy' });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy combo ID smart-default' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('smart-default'));
    fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate combo smart-default' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'smart-default-copy', enabled: false, description: 'Mô tả thử nghiệm', targets: combos[0].targets })));
  });

  test('edits target rows, warns before discarding and saves weighted targets', async () => {
    vi.spyOn(providerApi, 'searchProviderModels').mockResolvedValue({ models: ['gpt-4o', 'gpt-4.1'], has_more: false });
    const update = vi.spyOn(comboApi, 'updateCombo').mockResolvedValue({ ok: true });
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit combo' });
    expect(dialog.querySelectorAll('[role="listitem"]')).toHaveLength(1);
    expect(dialog.getAttribute('data-drawer')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: /Add target/ }));
    expect(await within(dialog).findAllByRole('listitem')).toHaveLength(2);
    expect(within(dialog).getByText('Select a provider and model for this target.')).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Routing strategy' }), { target: { value: 'weighted' } });
    const weight = within(dialog).getByRole('spinbutton', { name: 'Weight for target 1' }) as HTMLInputElement;
    fireEvent.input(weight, { target: { value: '250' } });
    expect(weight.value).toBe('250');
    fireEvent.input(within(dialog).getByPlaceholderText('e.g. smart-default'), { target: { value: 'renamed combo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard unsaved changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Remove target' })[1]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save combo' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('combo-1', expect.objectContaining({ name: 'renamed combo', strategy: 'weighted', targets: [expect.objectContaining({ model: 'gpt-4o', weight: 250 })] })));
  });

  test('hides and omits target weight for non-weighted strategies', async () => {
    const update = vi.spyOn(comboApi, 'updateCombo').mockResolvedValue({ ok: true });
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit combo' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Routing strategy' }), { target: { value: 'lowest_cost' } });
    expect(within(dialog).queryByRole('spinbutton', { name: 'Weight for target 1' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save combo' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1].targets?.[0]).not.toHaveProperty('weight');
  });

  test('searches provider options and saves a nested combo target', async () => {
    const create = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({ ok: true, id: 'nested', combo_id: 'nested' });
    setup([{ id: 'p1', name: 'OpenAI', enabled: true }, { id: 'p2', name: 'Anthropic', enabled: true }]);
    await screen.findByText('smart-default');
    fireEvent.click(screen.getByRole('button', { name: 'New combo' }));
    const dialog = await screen.findByRole('dialog', { name: 'New combo' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add target/ }));
    const select = within(dialog).getByRole('combobox', { name: 'Search providers and combos' });
    fireEvent.click(select);
    fireEvent.input(select, { target: { value: 'anth' } });
    expect(await within(dialog).findByRole('option', { name: 'Anthropic' })).toBeTruthy();
    expect(within(dialog).queryByRole('option', { name: 'OpenAI' })).toBeNull();
    fireEvent.input(select, { target: { value: '' } });
    fireEvent.click(await within(dialog).findByRole('option', { name: /coding-fast/ }));
    fireEvent.input(within(dialog).getByPlaceholderText('e.g. smart-default'), { target: { value: 'nested-test' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save combo' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].targets).toMatchObject([{ combo_id: 'combo-2', provider_id: '', model: '', priority: 1 }]);
  });

  test('searches saved models and tests a provider target', async () => {
    vi.spyOn(providerApi, 'searchProviderModels').mockResolvedValue({ models: ['gpt-4o', 'gpt-4.1'], has_more: false });
    vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({ results: [{ test_passed: false, message: 'timeout' }] });
    setup();
    await screen.findByText('smart-default');
    fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit combo' });
    const modelInput = within(dialog).getByRole('combobox', { name: 'Target model' });
    fireEvent.focus(modelInput);
    fireEvent.input(modelInput, { target: { value: 'gpt-4' } });
    expect(await within(dialog).findByRole('option', { name: 'gpt-4o' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('option', { name: 'gpt-4o' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test model gpt-4o' }));
    await waitFor(() => expect(modelTestApi.testModels).toHaveBeenCalledWith([{ provider_id: 'p1', model: 'gpt-4o' }]));
  });

  test('opens a create dialog from the dashboard action request', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    renderSolid(DashboardCombosPageSolid, { tr, locale: 'en', actionRequest: { id: 1, page: 'combos' }, onNavigate: () => {}, onConnectionChange: () => {} });
    expect(await screen.findByRole('dialog', { name: 'New combo' })).toBeTruthy();
    const retry = screen.getByRole('checkbox', { name: 'Retry until success' }) as HTMLInputElement;
    expect(retry.checked).toBe(false);
    fireEvent.click(retry);
    expect(retry.checked).toBe(true);
  });
});
