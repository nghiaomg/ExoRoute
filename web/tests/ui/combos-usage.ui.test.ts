import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, statisticsApi } from '../../src/lib/api';
import type { GatewayCombo, Translate } from '../../src/lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function combo(name: string): GatewayCombo {
  return {
    id: `combo-${name}`,
    name,
    strategy: 'priority',
    accepted_protocols: ['chat_completions'],
    enabled: true,
    targets: [{ provider_id: 'provider-a', model: 'shared/model', priority: 1, enabled: true }],
  };
}

function renderPage() {
  return render(DashboardCombosPage, {
    props: {
      tr,
      locale: 'en',
      onNavigate: () => {},
      onConnectionChange: () => {},
      onProviderCountChange: () => {},
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLDialogElement.prototype as unknown as { showModal?: () => void }).showModal;
  delete (HTMLDialogElement.prototype as unknown as { close?: () => void }).close;
});

describe('combo dashboard', () => {
  test('opens the target provider options from inside the combo dialog', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [{ id: 'provider-a', name: 'OpenAI', enabled: true }], next_cursor: null });
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); } });

    renderPage();
    await fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
    await fireEvent.click(await screen.findByRole('button', { name: /Add target/ }));
    // The unified target picker is a searchable SelectSearch: the options are
    // listbox rows rendered inside the editor dialog, and provider entries
    // carry their id as the searchable keyword.
    const targetSelect = screen.getByRole('combobox', { name: /Search providers and combos/ }) as HTMLInputElement;
    await fireEvent.click(targetSelect);
    expect(await screen.findByRole('option', { name: 'OpenAI' })).toBeTruthy();
    expect(targetSelect.closest('dialog.modal')?.hasAttribute('open')).toBe(true);
  });

  test('submits a nested combo target chosen from the unified picker', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo('fallback-chain')]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    const createCombo = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({} as GatewayCombo);
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); } });

    renderPage();
    await fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
    await fireEvent.click(await screen.findByRole('button', { name: /Add target/ }));
    const targetSelect = screen.getByRole('combobox', { name: /Search providers and combos/ });
    await fireEvent.click(targetSelect);
    // Picking a combo entry turns the row into a nested-combo target without
    // any model field. The row carries the muted "combo" hint after the name.
    await fireEvent.click(await screen.findByRole('option', { name: /fallback-chain/ }));
    const form = targetSelect.closest('form') as HTMLFormElement;
    expect(form).toBeTruthy();
    const nameField = form.querySelector('input') as HTMLInputElement;
    await fireEvent.input(nameField, { target: { value: 'nested-test' } });
    await fireEvent.submit(form);
    await waitFor(() => expect(createCombo).toHaveBeenCalledTimes(1));
    const body = createCombo.mock.calls[0][0];
    expect(body.targets).toHaveLength(1);
    expect(body.targets[0].combo_id).toBe('combo-fallback-chain');
    expect(body.targets[0].provider_id).toBe('');
    expect(body.targets[0].model).toBe('');
    expect(body.targets[0].priority).toBe(1);
  });

  test('renders combos without loading or displaying route aggregates', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo('fallback-chain')]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    const statistics = vi.spyOn(statisticsApi, 'statistics');
    renderPage();
    await screen.findByText('fallback-chain');
    expect(screen.getByText('Total combos')).toBeTruthy();
    for (const label of ['Attempts', 'Attempts routed', 'Success', 'Success rate', 'Latency', 'Share']) {
      expect(screen.queryByText(label, { exact: true })).toBeNull();
    }
    expect(statistics).not.toHaveBeenCalled();
  });
});
