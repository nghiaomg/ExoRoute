import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import WebhookAlertPanel from '../../src/features/settings/WebhookAlertPanel.svelte';
import { type WebhookSettings, settingsApi, webhookApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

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

function renderSettings() {
  return render(WebhookAlertPanel, { props: { tr } });
}

describe('M69 smart routing and webhook alerting', () => {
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
