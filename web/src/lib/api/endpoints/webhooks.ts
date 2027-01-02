import type { WebhookSettings } from '../../types';
import { request } from '../core';

export const webhookApi = {
  settings: () => request<WebhookSettings>('/webhooks'),
  save: (settings: WebhookSettings) => request<{ ok: boolean; revision: number }>('/webhooks', { method: 'PUT', body: JSON.stringify(settings) }),
  test: () => request<{ ok: boolean; status_code: number }>('/webhooks/test', { method: 'POST' }),
};
