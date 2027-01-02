import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import AlertsPanel from '../../../src/features/settings/AlertsPanel';
import { webhookApi } from '../../../src/lib/api/endpoints/webhooks';
import type { Translate } from '../../../src/lib/format';
import type { WebhookSettings } from '../../../src/lib/types';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key) => key;
const saved: WebhookSettings = {
  enabled: false,
  provider: 'generic',
  url: '',
  telegram_chat_id: '',
  events: { circuit_breaker_open: true, budget_threshold: true, provider_auth_error: true },
  revision: 3,
};

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('alert settings', () => {
  test('saves the edited settings against the loaded revision, then allows a test', async () => {
    vi.spyOn(webhookApi, 'settings').mockResolvedValue(saved);
    const save = vi.spyOn(webhookApi, 'save').mockResolvedValue({ ok: true, revision: 4 });
    const send = vi.spyOn(webhookApi, 'test').mockResolvedValue({ ok: true, status_code: 204 });
    const { container } = render(AlertsPanel, { props: { tr } });
    await screen.findByText('Send alerts');
    const testButton = screen.getByText('Send test alert') as HTMLButtonElement;
    expect(testButton.disabled).toBe(true);

    fireEvent.click(screen.getByText('Send alerts'));
    fireEvent.input(container.querySelector('input[type="url"]')!, { target: { value: ' https://hooks.example.com/a ' } });
    fireEvent.click(screen.getByText('API key near its budget'));
    fireEvent.click(screen.getByText('Save changes'));

    await screen.findByText('Alert settings saved.');
    expect(save).toHaveBeenCalledWith({
      ...saved,
      enabled: true,
      url: 'https://hooks.example.com/a',
      events: { circuit_breaker_open: true, budget_threshold: false, provider_auth_error: true },
    });
    await waitFor(() => expect(testButton.disabled).toBe(false));
    fireEvent.click(testButton);
    await screen.findByText('Test alert sent.');
    expect(send).toHaveBeenCalledOnce();
  });
});
