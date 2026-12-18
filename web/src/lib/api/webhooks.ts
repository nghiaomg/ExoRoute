import { request } from './core';

/**
 * Alerting destination settings for the admin webhook endpoints. Field names
 * mirror the admin API wire format (snake_case), so no remapping is needed on
 * the write path; reads normalize a couple of legacy spellings.
 */
export type WebhookProvider = 'generic' | 'discord' | 'telegram';
export type WebhookEvent = 'circuit_breaker_open' | 'budget_threshold' | 'provider_auth_error';
export type WebhookEventMap = Record<WebhookEvent, boolean>;

export interface WebhookSettings {
  enabled: boolean;
  provider: WebhookProvider;
  url: string;
  /** Only used by the Telegram provider. */
  telegram_chat_id: string;
  events: WebhookEventMap;
  /** CAS revision from the last GET/PUT; always sent back on PUT. */
  revision: number;
}

export interface WebhookTestResult {
  ok: boolean;
  status_code?: number;
  /** Optional human-readable detail for servers that provide one. */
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
    revision: 0,
  };
}

type WebhookWire = {
  enabled?: unknown;
  provider?: unknown;
  url?: unknown;
  telegram_chat_id?: unknown;
  chat_id?: unknown;
  events?: unknown;
  revision?: unknown;
};

/** Accept both an event map and an array of enabled event names. */
function normalizeEvents(raw: unknown): WebhookEventMap {
  const events = { circuit_breaker_open: false, budget_threshold: false, provider_auth_error: false };
  if (Array.isArray(raw)) {
    for (const name of raw) {
      if (WEBHOOK_EVENTS.includes(name as WebhookEvent)) events[name as WebhookEvent] = true;
    }
  } else if (raw && typeof raw === 'object') {
    const map = raw as Record<string, unknown>;
    for (const name of WEBHOOK_EVENTS) events[name] = map[name] === true;
    // Tolerate the longer legacy name used by early drafts of the settings UI.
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
    revision: typeof raw.revision === 'number' && Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0,
  };
}

function payload(settings: WebhookSettings) {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    url: settings.url.trim(),
    telegram_chat_id: settings.telegram_chat_id.trim(),
    events: settings.events,
    revision: settings.revision,
  };
}

export const webhookApi = {
  webhooks: async () => normalizeSettings(await request<WebhookWire>('/webhooks')),
  /** PUT acknowledges with `{ ok, revision }`; adopt the new revision so the next save does not 409. */
  updateWebhooks: async (settings: WebhookSettings): Promise<WebhookSettings> => {
    const result = await request<{ ok: boolean; revision?: number }>('/webhooks', { method: 'PUT', body: JSON.stringify(payload(settings)) });
    const revision = typeof result.revision === 'number' && Number.isSafeInteger(result.revision) && result.revision >= 0
      ? result.revision
      : settings.revision + 1;
    return { ...settings, revision };
  },
  /** The server tests its saved configuration, so Save first when changing it. */
  testWebhook: () => request<WebhookTestResult>('/webhooks/test', { method: 'POST' }),
};
