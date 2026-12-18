import { webhookApi, type WebhookProvider, type WebhookSettings } from '../../lib/api/webhooks';
import { ApiError } from '../../lib/api/errors';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

export function createWebhookSettingsStore(getTr: () => Translate) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  let settings = $state<WebhookSettings | null>(null);
  let reloadConflict = $state(false);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let status = $state('');
  let controller: AbortController | null = null;

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try { settings = await webhookApi.webhooks(); }
    catch (cause) { error = localizedError(cause, 'Could not load webhook settings.', tr); }
    finally { loading = false; }
  }

  async function save(event?: SubmitEvent): Promise<void> {
    event?.preventDefault();
    if (!settings || busy) return;
    busy = true; error = ''; status = ''; reloadConflict = false;
    try {
      settings = await webhookApi.updateWebhooks(settings);
      status = tr('Webhook settings saved');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        reloadConflict = true;
        error = tr('Webhook settings changed in another session. Reload the latest values before saving.');
      } else {
        error = localizedError(cause, 'Could not save webhook settings.', tr);
      }
    }
    finally { busy = false; }
  }

  async function reloadLatest(): Promise<void> {
    await load();
    reloadConflict = false;
  }

  async function testAlert(): Promise<void> {
    if (busy) return;
    busy = true; error = ''; status = '';
    try {
      const result = await webhookApi.testWebhook();
      status = result.message || tr('Delivered');
    } catch (cause) { error = localizedError(cause, 'Could not send test alert.', tr); }
    finally { busy = false; }
  }

  function setProvider(provider: string): void {
    if (!settings) return;
    settings = { ...settings, provider: provider as WebhookProvider };
  }

  function mount(): () => void { controller = new AbortController(); void load(); return () => dispose(); }
  function dispose(): void { controller?.abort(); }

  return { mount, dispose, load, reloadLatest, save, testAlert, setProvider, get reloadConflict() { return reloadConflict; }, get settings() { return settings; }, set settings(v: typeof settings) { settings = v; }, get loading() { return loading; }, get busy() { return busy; }, get error() { return error; }, get status() { return status; } };
}

export type WebhookSettingsStore = ReturnType<typeof createWebhookSettingsStore>;
