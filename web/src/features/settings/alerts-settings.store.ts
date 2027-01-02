import { createMutable, unwrap } from 'solid-js/store';
import { ApiError } from '../../lib/api';
import { webhookApi } from '../../lib/api/endpoints/webhooks';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { WebhookEventName, WebhookProvider, WebhookSettings } from '../../lib/types';

export function createAlertsSettingsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    saved: null as WebhookSettings | null,
    draft: null as WebhookSettings | null,
    busy: 'loading' as '' | 'loading' | 'saving' | 'testing',
    error: '',
    success: '',
    conflict: false,
  });
  let active = true;

  const copy = (settings: WebhookSettings): WebhookSettings => ({ ...settings, events: { ...settings.events } });
  const dirty = () => state.saved !== null && JSON.stringify(state.saved) !== JSON.stringify(state.draft);

  function apply(settings: WebhookSettings): void {
    state.saved = copy(settings);
    state.draft = copy(settings);
  }

  function edit(change: Partial<WebhookSettings>): void {
    if (!state.draft) return;
    state.draft = { ...state.draft, ...change };
    state.error = '';
    state.success = '';
  }

  async function run(busy: typeof state.busy, fallback: string, task: () => Promise<void>): Promise<void> {
    state.busy = busy;
    state.error = '';
    state.success = '';
    try {
      await task();
    } catch (error) {
      if (!active) return;
      state.conflict = error instanceof ApiError && error.status === 409;
      state.error = localizedError(error, fallback, translate);
    } finally {
      if (active) state.busy = '';
    }
  }

  const load = () => run('loading', 'Could not load alert settings.', async () => {
    const settings = await webhookApi.settings();
    if (!active) return;
    apply(settings);
    state.conflict = false;
  });

  const save = () => run('saving', 'Could not save alert settings.', async () => {
    if (!state.draft) return;
    const next = copy(unwrap(state.draft));
    next.url = next.url.trim();
    next.telegram_chat_id = next.telegram_chat_id.trim();
    const result = await webhookApi.save(next);
    if (!active) return;
    apply({ ...next, revision: result.revision });
    state.success = translate('Alert settings saved.');
  });

  const sendTest = () => run('testing', 'Could not send the test alert.', async () => {
    await webhookApi.test();
    if (active) state.success = translate('Test alert sent.');
  });

  return {
    load,
    save,
    sendTest,
    discard: () => { if (state.saved) apply(unwrap(state.saved)); state.error = ''; state.success = ''; },
    setEnabled: (enabled: boolean) => edit({ enabled }),
    setProvider: (provider: string) => edit({ provider: provider as WebhookProvider }),
    setUrl: (url: string) => edit({ url }),
    setChatId: (telegram_chat_id: string) => edit({ telegram_chat_id }),
    setEvent: (name: WebhookEventName, enabled: boolean) => {
      if (state.draft) edit({ events: { ...state.draft.events, [name]: enabled } });
    },
    dispose: () => { active = false; },
    get draft() { return state.draft; },
    get busy() { return state.busy; },
    get error() { return state.error; },
    get success() { return state.success; },
    get conflict() { return state.conflict; },
    get dirty() { return dirty(); },
    get canTest() { return Boolean(state.saved?.url) && !dirty() && state.busy === ''; },
  };
}
