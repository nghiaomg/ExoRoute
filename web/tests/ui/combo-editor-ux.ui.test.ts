import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, providerApi, statisticsApi } from '../../src/lib/api';
import type { GatewayCombo, Translate } from '../../src/lib/types';
import { statisticsFixture } from './support/statistics';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const combo: GatewayCombo = {
  id: 'combo-1', name: 'smart-default', strategy: 'priority', enabled: true,
  accepted_protocols: ['chat_completions'],
  targets: [
    { provider_id: 'p1', model: 'gpt-4o', priority: 1, enabled: true },
    { provider_id: '', model: '', priority: 2, enabled: true },
  ],
};

function setup() {
  vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
  vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [{ id: 'p1', name: 'OpenAI', enabled: true }], next_cursor: null });
  vi.spyOn(providerApi, 'searchProviderModels').mockResolvedValue({ models: ['gpt-4o'], has_more: false });
  vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture({ route_breakdown: [] }));
  return render(DashboardCombosPage, { props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {} } });
}

afterEach(() => vi.restoreAllMocks());

describe('combo editor UX', () => {
  test('opens with only meaningful target rows and labelled fields', async () => {
    setup();
    await screen.findByText('smart-default');
    await fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelectorAll('.combo-target-row').length).toBe(1);
    expect(dialog.querySelector('.target-add-btn')).not.toBeNull();
    expect(dialog.getAttribute('data-drawer')).toBe('true');
    expect(dialog.querySelector('.combo-editor-body')?.classList.contains('overflow-x-auto')).toBe(false);
    expect(dialog.querySelector('.combo-retry-setting input')).not.toBeNull();
    expect(screen.getByLabelText('Description')).toBeTruthy();
    expect(screen.getByLabelText('Priority')).toBeTruthy();
    const removeTarget = dialog.querySelector('[aria-label="Remove target"]');
    expect(removeTarget?.querySelector('svg')).not.toBeNull();
    expect(removeTarget?.querySelector('use[href="#i-trash"]')).toBeNull();
    expect(dialog.querySelector('.combo-char-count')?.textContent).toContain('/60');
    expect(dialog.textContent).toContain('Provider');
    expect(dialog.textContent).toContain('Model');
  });

  test('shows inline validation for a newly added empty target', async () => {
    setup();
    await screen.findByText('smart-default');
    await fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.click(dialog.querySelector('.target-add-btn') as HTMLElement);
    await waitFor(() => expect(dialog.querySelectorAll('.combo-target-row').length).toBe(2));
    expect(dialog.querySelectorAll('[role="alert"].target-row-error').length).toBe(1);
  });

  test('asks before discarding dirty edits', async () => {
    setup();
    await screen.findByText('smart-default');
    await fireEvent.click(screen.getByRole('button', { name: 'Edit combo smart-default' }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.input(screen.getByPlaceholderText('e.g. smart-default'), { target: { value: 'renamed combo' } });
    await fireEvent.click(dialog.querySelector('.combo-editor-cancel') as HTMLElement);
    expect(await screen.findByText('Discard unsaved changes?')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByPlaceholderText('e.g. smart-default')).toBeTruthy();
  });
});
