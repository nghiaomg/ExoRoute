import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import DashboardSettingsPage from '../../src/features/settings/DashboardSettingsPage.svelte';
import { type WebhookSettings, comboApi, settingsApi, statisticsApi, webhookApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { GatewayCombo } from '../../src/lib/types';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const combo: GatewayCombo = {
  id: 'combo-smart',
  name: 'smart-default',
  strategy: 'priority',
  accepted_protocols: ['chat_completions'],
  enabled: true,
  targets: [{ provider_id: 'provider-a', model: 'fast/model', priority: 1, enabled: true }],
};

const savedWebhook: WebhookSettings = {
  enabled: false,
  provider: 'generic',
  url: 'https://old.example/alerts',
  telegram_chat_id: '',
  events: { circuit_breaker_open: true, budget_threshold: false, provider_auth_error: true },
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** SelectOptions is a native <select>, so a change event selects the option. */
async function chooseOption(select: HTMLSelectElement, value: string): Promise<void> {
  await fireEvent.change(select, { target: { value } });
}

function renderCombos() {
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

function renderSettings() {
  return render(DashboardSettingsPage, {
    props: {
      tr,
      theme: 'light',
      themePreference: 'system',
      onThemeChange: () => {},
      onThemePreferenceChange: () => {},
      onNavigate: () => {},
      onAuthenticationReset: () => {},
    },
  });
}

describe('M69 smart routing and webhook alerting', () => {
  test('a combo switched to Weighted shows per-target weights and saves them', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [{ id: 'provider-a', name: 'Provider A', enabled: true }], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
    const update = vi.spyOn(comboApi, 'updateCombo').mockResolvedValue({ ok: true });

    renderCombos();
    await fireEvent.click(await screen.findByRole('button', { name: 'Edit combo smart-default' }));

    const strategy = await screen.findByRole('combobox', { name: 'Routing strategy' }) as HTMLSelectElement;
    expect(strategy.value).toBe('priority');
    await chooseOption(strategy, 'weighted');
    expect((await screen.findAllByText('Weighted routing picks targets in proportion to their weight.')).length).toBeGreaterThanOrEqual(1);

    const weight = await screen.findByRole('spinbutton', { name: 'Weight for target 1' }) as HTMLInputElement;
    expect(weight.getAttribute('min')).toBe('1');
    expect(weight.getAttribute('max')).toBe('1000');
    expect(weight.value).toBe('100');
    await fireEvent.input(weight, { target: { value: '250' } });

    const form = strategy.closest('form') as HTMLFormElement;
    await fireEvent.submit(form);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({ strategy: 'weighted' });
    expect(update.mock.calls[0][1].targets[0]).toMatchObject({ provider_id: 'provider-a', model: 'fast/model', weight: 250 });
  });

  test('other strategies keep the weight input hidden and omit it on save', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
    const update = vi.spyOn(comboApi, 'updateCombo').mockResolvedValue({ ok: true });

    renderCombos();
    await fireEvent.click(await screen.findByRole('button', { name: 'Edit combo smart-default' }));
    const strategy = await screen.findByRole('combobox', { name: 'Routing strategy' }) as HTMLSelectElement;
    await chooseOption(strategy, 'lowest_cost');
    expect(screen.queryByRole('spinbutton', { name: 'Weight for target 1' })).toBeNull();

    await fireEvent.submit(strategy.closest('form') as HTMLFormElement);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1].targets[0]).not.toHaveProperty('weight');
  });

  test('webhook settings save the chosen provider, events and chat id, then test the alert', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({});
    vi.spyOn(webhookApi, 'webhooks').mockResolvedValue(savedWebhook);
    const update = vi.spyOn(webhookApi, 'updateWebhooks').mockImplementation(async (settings) => settings);
    const test = vi.spyOn(webhookApi, 'testWebhook').mockResolvedValue({ ok: true, message: 'Delivered' });

    renderSettings();
    const card = await screen.findByRole('region', { name: 'Alerting & webhooks' });
    // Guard the tab branch: only the active Server tab content is mounted.
    expect(screen.queryByRole('heading', { name: 'Operational settings' })).toBeNull();
    const scope = within(card);

    await fireEvent.click(scope.getByRole('checkbox', { name: 'Enable webhooks' }));
    await chooseOption(scope.getByRole('combobox', { name: 'Webhook provider' }) as HTMLSelectElement, 'telegram');
    await fireEvent.input(scope.getByRole('textbox', { name: 'Webhook URL' }), { target: { value: 'https://hooks.example/alerts' } });
    await fireEvent.input(scope.getByRole('textbox', { name: 'Telegram Chat ID' }), { target: { value: '-1001234567890' } });
    await fireEvent.click(scope.getByRole('checkbox', { name: 'Key budget threshold' }));

    await fireEvent.click(scope.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toMatchObject({
      enabled: true,
      provider: 'telegram',
      url: 'https://hooks.example/alerts',
      telegram_chat_id: '-1001234567890',
      events: { circuit_breaker_open: true, budget_threshold: true, provider_auth_error: true },
    });

    await fireEvent.click(scope.getByRole('button', { name: 'Send test alert' }));
    await waitFor(() => expect(test).toHaveBeenCalledTimes(1));
    expect(test.mock.calls[0]).toHaveLength(0);
    const status = await scope.findByRole('status');
    expect(status.textContent).toContain('Delivered');
  });

  test('the Telegram chat id field is hidden for other webhook providers', async () => {
    vi.spyOn(settingsApi, 'settings').mockResolvedValue({});
    vi.spyOn(webhookApi, 'webhooks').mockResolvedValue(savedWebhook);

    renderSettings();
    const card = await screen.findByRole('region', { name: 'Alerting & webhooks' });
    const scope = within(card);
    expect(scope.queryByRole('textbox', { name: 'Telegram Chat ID' })).toBeNull();

    await chooseOption(scope.getByRole('combobox', { name: 'Webhook provider' }) as HTMLSelectElement, 'discord');
    expect(scope.queryByRole('textbox', { name: 'Telegram Chat ID' })).toBeNull();
  });
});
