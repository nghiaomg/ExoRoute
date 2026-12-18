/**
 * Regression coverage for the combo editor's searchable target/model fields:
 * typing and focusing must actually filter the dropdown in the real dialog,
 * where focus moves between the pickers as the user types across rows.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { get } from 'svelte/store';
import { comboApi, modelTestApi, providerApi, statisticsApi } from '../../src/lib/api';
import { dashboardToast, dismissDashboardToast } from '../../src/lib/dashboard-ui';
import type { Translate } from '../../src/lib/types';
import type { GatewayCombo } from '../../src/lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => {
  dismissDashboardToast();
  dashboardToast.set(null);
  vi.restoreAllMocks();
  delete (HTMLDialogElement.prototype as unknown as { showModal?: () => void }).showModal;
  delete (HTMLDialogElement.prototype as unknown as { close?: () => void }).close;
});

function stubDialog(): void {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); },
  });
}

async function renderDialog(providers: { id: string; name: string; enabled: boolean }[]): Promise<void> {
  stubDialog();
  vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
  vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers, next_cursor: null });
  vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
  render(DashboardCombosPage, {
    props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {}, onProviderCountChange: () => {} },
  });
  await fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
}

/** Type one key at a time on the focused element, like a real user. */
async function typeText(element: HTMLElement, text: string): Promise<void> {
  element.focus();
  for (const ch of text) {
    await fireEvent.keyDown(element, { key: ch });
    await fireEvent.input(element, { target: { value: (element as HTMLInputElement).value + ch } });
    await fireEvent.keyUp(element, { key: ch });
  }
}

describe('combo editor searchable fields', () => {
  test('typing in the provider search filters the dropdown', async () => {
    await renderDialog([
      { id: 'provider-a', name: 'OpenAI', enabled: true },
      { id: 'provider-b', name: 'Anthropic', enabled: true },
    ]);
    const targetSelect = screen.getByRole('combobox', { name: /Search providers and combos/ }) as HTMLInputElement;
    await typeText(targetSelect, 'anth');
    expect(targetSelect.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('option', { name: 'Anthropic' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'OpenAI' })).toBeNull();
  });

  test('typing in the model search loads and filters saved models', async () => {
    await renderDialog([{ id: 'provider-a', name: 'OpenAI', enabled: true }]);
    const testModels = vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({
      results: [{ provider_id: 'provider-a', model: 'gpt-4o-mini', test_passed: true, status: 200, latency_ms: 42, message: null }],
    } as never);
    const searchModels = vi.spyOn(providerApi, 'searchProviderModels').mockResolvedValue({
      models: ['gpt-4o-mini', 'gpt-4o'], has_more: false,
    } as never);
    const targetSelect = screen.getByRole('combobox', { name: /Search providers and combos/ });
    await fireEvent.click(targetSelect);
    await fireEvent.click(await screen.findByRole('option', { name: 'OpenAI' }));
    // SelectSearch names the input from its `ariaLabel` prop; here that is
    // "Target model", while the placeholder carries the search copy.
    const modelSelect = screen.getByRole('combobox', { name: 'Target model' }) as HTMLInputElement;
    await typeText(modelSelect, 'gpt');
    expect(modelSelect.getAttribute('aria-expanded')).toBe('true');
    // The catalog load is debounced (200ms); wait for the API round-trip
    // before looking for rows so jsdom scheduling cannot race it.
    await waitFor(() => expect(searchModels).toHaveBeenCalled());
    await fireEvent.click(await screen.findByRole('option', { name: 'gpt-4o-mini' }));
    // The row probe posts the provider/model pair and reports the outcome in
    // a toast without closing the editor dialog.
    await fireEvent.click(await screen.findByRole('button', { name: 'Test model gpt-4o-mini' }));
    await waitFor(() => expect(testModels).toHaveBeenCalledWith([{ provider_id: 'provider-a', model: 'gpt-4o-mini' }]));
    await waitFor(() => expect(get(dashboardToast)?.message).toContain('Model test passed'));
    expect(document.querySelector('dialog.modal')).toBeTruthy();
  });

  test('probes model from the target row and reports failure', async () => {
    await renderDialog([{ id: 'provider-a', name: 'OpenAI', enabled: true }]);
    vi.spyOn(providerApi, 'searchProviderModels').mockResolvedValue({
      models: ['gpt-4o-mini', 'gpt-4o'], has_more: false,
    } as never);
    const testModels = vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({
      results: [{ provider_id: 'provider-a', model: 'gpt-4o-mini', test_passed: false, status: 429, latency_ms: 12, message: 'rate limited' }],
    } as never);
    const targetSelect = screen.getByRole('combobox', { name: /Search providers and combos/ });
    await fireEvent.click(targetSelect);
    await fireEvent.click(await screen.findByRole('option', { name: 'OpenAI' }));
    const modelSelect = screen.getByRole('combobox', { name: 'Target model' }) as HTMLInputElement;
    await typeText(modelSelect, 'gpt');
    await vi.waitFor(() => expect(screen.getByRole('option', { name: 'gpt-4o-mini' })).toBeTruthy());
    await fireEvent.click(screen.getByRole('option', { name: 'gpt-4o-mini' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Test model gpt-4o-mini' }));
    await waitFor(() => expect(testModels).toHaveBeenCalledWith([{ provider_id: 'provider-a', model: 'gpt-4o-mini' }]));
    await waitFor(() => expect(get(dashboardToast)?.message).toContain('rate limited'));
  });
});

describe('combo enable toggle', () => {
  test('uses the PATCH enabled endpoint with the CAS token, not a full PUT', async () => {
    stubDialog();
    const combo: GatewayCombo = {
      id: 'coding',
      name: 'Coding',
      strategy: 'priority',
      accepted_protocols: ['chat_completions'],
      enabled: true,
      updated_at: '2026-01-01T00:00:00Z',
      retry_until_success: false,
      targets: [{ provider_id: 'provider-a', model: 'gpt-4o', priority: 1, enabled: true }],
    };
    vi.spyOn(comboApi, 'combosWithSkipped').mockResolvedValue({ combos: [combo], skippedIds: [] });
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
    const setEnabled = vi.spyOn(comboApi, 'setComboEnabled').mockResolvedValue({ ok: true, updated_at: '2026-01-01T00:01:00Z' } as never);
    const update = vi.spyOn(comboApi, 'updateCombo').mockRejectedValue(new Error('PUT must not be used for the toggle'));

    render(DashboardCombosPage, {
      props: { tr, locale: 'en', onNavigate: () => {}, onConnectionChange: () => {}, onProviderCountChange: () => {} },
    });

    const toggle = await screen.findByRole('checkbox', { name: 'Enable combo' });
    await fireEvent.click(toggle);

    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith('coding', false, '2026-01-01T00:00:00Z'));
    expect(update).not.toHaveBeenCalled();
  });
});
