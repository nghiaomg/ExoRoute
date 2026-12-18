import { webhookApi } from '../../lib/api';
import {
  defaultWebhookSettings,
  type WebhookEvent,
  type WebhookProvider,
  type WebhookSettings,
} from '../../lib/api/webhooks';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export type WebhookBusy = '' | 'loading' | 'saving' | 'testing';

export interface WebhookEventChoice {
  key: WebhookEvent;
  label: string;
}

export const WEBHOOK_EVENT_CHOICES: readonly WebhookEventChoice[] = [
  { key: 'circuit_breaker_open', label: 'Circuit breaker open' },
  { key: 'budget_threshold', label: 'Key budget threshold' },
  { key: 'provider_auth_error', label: 'Provider auth error' },
];

function cloneSettings(settings: WebhookSettings): WebhookSettings {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    url: settings.url,
    telegram_chat_id: settings.telegram_chat_id,
    events: { ...settings.events },
    revision: settings.revision,
  };
}

function sameSettings(left: WebhookSettings, right: WebhookSettings): boolean {
  return left.enabled === right.enabled
    && left.provider === right.provider
    && left.url.trim() === right.url.trim()
    && left.telegram_chat_id.trim() === right.telegram_chat_id.trim()
    && left.events.circuit_breaker_open === right.events.circuit_breaker_open
    && left.events.budget_threshold === right.events.budget_threshold
    && left.events.provider_auth_error === right.events.provider_auth_error;
}

export function isValidWebhookUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createWebhookAlertStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  let draft = $state<WebhookSettings>(defaultWebhookSettings());
  let saved = $state<WebhookSettings | null>(null);
  let loaded = $state(false);
  let busy = $state<WebhookBusy>('loading');
  let errorMessage = $state('');
  let successMessage = $state('');
  let testMessage = $state<{ ok: boolean; text: string } | null>(null);
  let active = true;
  let generation = 0;

  const hasChanges = $derived(saved !== null && !sameSettings(draft, saved));

  async function load(): Promise<void> {
    const current = ++generation;
    busy = 'loading';
    errorMessage = '';
    successMessage = '';
    testMessage = null;
    try {
      const result = await webhookApi.webhooks();
      if (!active || current !== generation) return;
      draft = cloneSettings(result);
      saved = cloneSettings(result);
      loaded = true;
    } catch (error) {
      if (!active || current !== generation) return;
      errorMessage = localizedError(error, 'Could not load webhook settings.', translate);
    } finally {
      if (active && current === generation) busy = '';
    }
  }

  async function save(): Promise<void> {
    if (busy !== '' || !loaded) return;
    errorMessage = '';
    successMessage = '';
    testMessage = null;
    const url = draft.url.trim();
    if (!isValidWebhookUrl(url)) {
      errorMessage = translate('Webhook URL must be a valid http(s) URL.');
      return;
    }
    busy = 'saving';
    const payload: WebhookSettings = {
      ...draft,
      url,
      telegram_chat_id: draft.telegram_chat_id.trim(),
      events: { ...draft.events },
    };
    try {
      const result = await webhookApi.updateWebhooks(payload);
      if (!active) return;
      draft = cloneSettings(result);
      saved = cloneSettings(result);
      successMessage = translate('Webhook settings saved.');
    } catch (error) {
      if (!active) return;
      errorMessage = localizedError(error, 'Could not save webhook settings.', translate);
    } finally {
      if (active) busy = '';
    }
  }

  async function sendTest(): Promise<void> {
    if (busy !== '') return;
    errorMessage = '';
    successMessage = '';
    testMessage = null;
    busy = 'testing';
    try {
      const result = await webhookApi.testWebhook();
      if (!active) return;
      const fallback = result.ok ? translate('Test alert sent.') : translate('The test alert was not delivered.');
      const message = result.message?.trim() || fallback;
      testMessage = {
        ok: result.ok,
        text: result.ok ? translate('Test alert: {message}', { message }) : message,
      };
    } catch (error) {
      if (!active) return;
      errorMessage = localizedError(error, 'Could not send the test alert.', translate);
    } finally {
      if (active) busy = '';
    }
  }

  function setProvider(provider: WebhookProvider): void {
    draft.provider = provider;
  }

  function setEnabled(enabled: boolean): void {
    draft.enabled = enabled;
  }

  function setEvent(event: WebhookEvent, enabled: boolean): void {
    draft.events[event] = enabled;
  }

  function mount(): () => void {
    active = true;
    void load();
    return () => {
      active = false;
      generation += 1;
    };
  }

  return {
    mount,
    load,
    save,
    sendTest,
    setProvider,
    setEnabled,
    setEvent,
    get draft() { return draft; },
    set draft(value: WebhookSettings) { draft = value; },
    get saved() { return saved; },
    get loaded() { return loaded; },
    get loading() { return busy === 'loading' && !loaded; },
    get busy() { return busy; },
    get errorMessage() { return errorMessage; },
    get successMessage() { return successMessage; },
    get testMessage() { return testMessage; },
    get hasChanges() { return hasChanges; },
  };
}

export type WebhookAlertStore = ReturnType<typeof createWebhookAlertStore>;
