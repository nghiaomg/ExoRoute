import { request } from './core';

export type WebhookProvider = 'generic' | 'discord' | 'telegram';
export type WebhookEvent = 'circuit_breaker_open' | 'budget_threshold' | 'provider_auth_error';
export type WebhookEventMap = Record<WebhookEvent, boolean>;

export interface WebhookSettings {
  enabled: boolean;
  provider: WebhookProvider;
  url: string;
  
  telegram_chat_id: string;
  events: WebhookEventMap;
}

export interface WebhookTestResult {
  ok: boolean;
  status_code?: number;
  
  message?: string;
}

export const WEBHOOK_EVENTS: WebhookEvent[] = ['circuit_breaker_open', 'budget_threshold', 'provider_auth_error'];

const PROVIDERS: WebhookProvider[] = ['generic', 'discord', 'telegram'];

export function defaultWebhookSettings(): WebhookSettings {
  return {
    enabled: false,
    provider: 'generic',
    url: '',
    telegram_chat_id: '',
    events: { circuit_breaker_open: true, budget_threshold: false, provider_auth_error: true },
  };
}

type WebhookWire = {
  enabled?: unknown;
  provider?: unknown;
  url?: unknown;
  telegram_chat_id?: unknown;
  chat_id?: unknown;
  events?: unknown;
};

function normalizeEvents(raw: unknown): WebhookEventMap {
  const events = { circuit_breaker_open: false, budget_threshold: false, provider_auth_error: false };
  if (Array.isArray(raw)) {
    for (const name of raw) {
      if (WEBHOOK_EVENTS.includes(name as WebhookEvent)) events[name as WebhookEvent] = true;
    }
  } else if (raw && typeof raw === 'object') {
    const map = raw as Record<string, unknown>;
    for (const name of WEBHOOK_EVENTS) events[name] = map[name] === true;

    if (map.budget_threshold !== true && map.key_budget_threshold === true) events.budget_threshold = true;
  }
  return events;
}

function normalizeSettings(raw: WebhookWire): WebhookSettings {
  return {
    enabled: raw.enabled === true,
    provider: PROVIDERS.includes(raw.provider as WebhookProvider) ? raw.provider as WebhookProvider : 'generic',
    url: typeof raw.url === 'string' ? raw.url : '',
    telegram_chat_id: typeof raw.telegram_chat_id === 'string'
      ? raw.telegram_chat_id
      : typeof raw.chat_id === 'string' ? raw.chat_id : '',
    events: normalizeEvents(raw.events),
  };
}

function payload(settings: WebhookSettings) {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    url: settings.url.trim(),
    telegram_chat_id: settings.telegram_chat_id.trim(),
    events: settings.events,
  };
}

export const webhookApi = {
  webhooks: async () => normalizeSettings(await request<WebhookWire>('/webhooks')),
  
  updateWebhooks: async (settings: WebhookSettings): Promise<WebhookSettings> => {
    await request<{ ok: boolean }>('/webhooks', { method: 'PUT', body: JSON.stringify(payload(settings)) });
    return settings;
  },
  
  testWebhook: () => request<WebhookTestResult>('/webhooks/test', { method: 'POST' }),
};
