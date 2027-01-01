import { getAdminAccessToken, providerApi } from '../../../lib/api';
import { pagePaths, type DashboardPage } from '../../../lib/navigation';
import { replacePath } from '../../../lib/router';
import type { Translate } from '../../../lib/format';
import { decideHeldProviderAccount } from './provider-account-confirm';

export function createOAuthCallbackStore(
  getTr: () => Translate,
  getMustChangePassword: () => boolean,
  getAuthVersion: () => number,
  onNavigate: (page: DashboardPage, updatePath?: boolean) => void,
  onRefresh: () => void,
  getNotice: () => string,
  setNotice: (value: string) => void,
  getNoticeTone: () => 'info' | 'success' | 'error',
  setNoticeTone: (value: 'info' | 'success' | 'error') => void,
) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  let pendingCallback: string | null = null;
  let submitting = false;
  let timer: number | null = null;
  let observedAuthVersion: number | null = getAuthVersion();

  function showNotice(message: string, tone: 'info' | 'success' | 'error'): void {
    setNotice(message);
    setNoticeTone(tone);
    onNavigate('providers', false);
    onRefresh();
  }

  function clearTimer(): void {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  }

  async function poll(providerId: string, flowId: string, deadline: number): Promise<void> {
    clearTimer();
    if (Date.now() >= deadline) {
      showNotice(translate('The callback is being processed. You can continue to the Providers page.'), 'info');
      return;
    }
    try {
      const result = await providerApi.providerAuthStatus(providerId, flowId);
      if (result.status === 'awaiting_confirmation') {
        await decideHeldProviderAccount(translate, providerId, flowId, result.account_name);
        void poll(providerId, flowId, deadline);
        return;
      }
      if (result.status === 'connected') {
        showNotice(translate('Provider sign-in completed and the account is connected.'), 'success');
        return;
      }
      if (result.status === 'failed' || result.status === 'expired') {
        showNotice(translate('The callback was rejected or expired. Start a new sign-in.'), 'error');
        return;
      }
      timer = window.setTimeout(() => void poll(providerId, flowId, deadline), 1200);
    } catch {
      showNotice(translate('Could not process the OAuth callback. Start a new sign-in and try again.'), 'error');
    }
  }

  async function complete(): Promise<void> {
    const callbackUrl = pendingCallback;
    if (!callbackUrl || submitting || getMustChangePassword() || !getAdminAccessToken()) return;
    submitting = true;
    try {
      const result = await providerApi.completeProviderAuthCallback(callbackUrl);
      pendingCallback = null;
      if (result.status === 'connected') {
        showNotice(translate('Provider sign-in completed and the account is connected.'), 'success');
      } else if (result.status === 'failed' || result.status === 'expired') {
        showNotice(translate('The callback was rejected or expired. Start a new sign-in.'), 'error');
      } else {
        showNotice(translate('The callback is being processed. You can continue to the Providers page.'), 'info');
        void poll(result.provider_id, result.flow_id, Date.now() + 5 * 60 * 1000);
      }
    } catch {
      pendingCallback = null;
      showNotice(translate('Could not process the OAuth callback. Start a new sign-in and try again.'), 'error');
    } finally {
      submitting = false;
    }
  }

  function callbackFromMessage(data: unknown): string | null {
    if (!data || typeof data !== 'object') return null;
    const message = data as { type?: unknown; callback_url?: unknown };
    if (message.type !== 'exoroute-provider-oauth-callback' || typeof message.callback_url !== 'string') return null;
    const callbackUrl = message.callback_url.trim();
    if (!callbackUrl) return null;
    try {
      const parsed = new URL(callbackUrl);
      if (parsed.origin !== window.location.origin || parsed.pathname.replace(/\/+$/, '') !== '/callback') return null;
    } catch {
      return null;
    }
    return callbackUrl;
  }

  function handleMessage(event: MessageEvent<unknown>): void {
    if (event.origin !== window.location.origin || event.source === window) return;
    const callbackUrl = callbackFromMessage(event.data);
    if (!callbackUrl) return;
    pendingCallback = callbackUrl;
    void complete();
  }

  function syncAuthVersion(): void {
    const next = getAuthVersion();
    if (observedAuthVersion !== null && next !== observedAuthVersion) {
      observedAuthVersion = next;
      void complete();
    }
  }

  function mount(): () => void {
    if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/callback') {
      const query = new URLSearchParams(window.location.search);
      if (query.has('code') || query.has('state') || query.has('error')) {
        if (window.opener && window.opener !== window) {
          window.opener.postMessage({ type: 'exoroute-provider-oauth-callback', callback_url: window.location.href }, window.location.origin);
          window.close();
          return () => dispose();
        }
        pendingCallback = window.location.href;
        replacePath(pagePaths.providers);
      }
    }
    window.addEventListener('message', handleMessage);
    void complete();
    return () => dispose();
  }

  function dispose(): void {
    clearTimer();
    if (typeof window !== 'undefined') window.removeEventListener('message', handleMessage);
  }

  return {
    mount,
    dispose,
    syncAuthVersion,
    showNotice,
    clearTimer,
    poll,
    complete,
    callbackFromMessage,
    handleMessage,
    get pendingCallback() { return pendingCallback; },
    set pendingCallback(value: string | null) { pendingCallback = value; },
    get notice() { return getNotice(); },
    get noticeTone() { return getNoticeTone(); },
  };
}

export type OAuthCallbackStore = ReturnType<typeof createOAuthCallbackStore>;
