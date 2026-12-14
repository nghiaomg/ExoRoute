import { copyText } from '../../lib/clipboard';
import { openPopup } from '../../lib/browser';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

type OAuthState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type NoticeTone = 'info' | 'success' | 'error';
interface OAuthToast { tone: 'success' | 'error'; title: string; message: string }

export function createCodexOAuthStore(getTr: () => Translate, getProviderId: () => string, getProviderAdapterId: () => string, getProviderName: () => string, getOpen: () => boolean, onConnected: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const providerId = (): string => getProviderId();
  const providerAdapterId = (): string => getProviderAdapterId();
  const providerName = (): string => getProviderName();
  const open = (): boolean => getOpen();
    let panelState = $state<OAuthState>('idle');
    let flowId = $state('');
    let authorizationUrl = $state('');
    let oauthStateValue = $state('');
    let notice = $state('');
    let noticeTone = $state<NoticeTone>('info');
    let callbackDialogOpen = $state(false);
    let callbackInput = $state('');
    let callbackSubmitting = $state(false);
    let callbackError = $state('');
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let copyAuthTimer: ReturnType<typeof setTimeout> | undefined;
    let authUrlCopied = $state(false);
    let toast = $state<OAuthToast | null>(null);
    let generation = 0;
    let wasOpen = false;
    let activeProviderId = '';
    const isAntigravityProvider = $derived(providerAdapterId().toLowerCase() === 'antigravity');
    const dashboardUsesRemoteHost = typeof window !== 'undefined'
      && !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname.replace(/^\[|\]$/g, '').toLowerCase());


    function clearTimer(): void {
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = undefined;
    }

    function stopPolling(): void {
      generation += 1;
      clearTimer();
    }

    function showToast(tone: OAuthToast['tone'], title: string, message: string): void {
      if (toastTimer) clearTimeout(toastTimer);
      toast = { tone, title, message };
      toastTimer = setTimeout(() => {
        toast = null;
        toastTimer = undefined;
      }, 4000);
    }

    function dismissToast(): void {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = undefined;
      toast = null;
    }

    async function copyAuthUrl(): Promise<void> {
      if (!authorizationUrl) return;
      await copyText(authorizationUrl);
      authUrlCopied = true;
      if (copyAuthTimer) clearTimeout(copyAuthTimer);
      copyAuthTimer = setTimeout(() => { authUrlCopied = false; }, 2500);
    }

    function openCallbackDialog(): void {
      callbackInput = '';
      callbackError = '';
      callbackDialogOpen = true;
    }

    function closeCallbackDialog(): void {
      if (callbackSubmitting) return;
      callbackInput = '';
      callbackError = '';
      callbackDialogOpen = false;
    }

    function callbackUrlForSubmission(value: string): string {
      const trimmed = value.trim();
      if (trimmed.includes('://') || !oauthStateValue) return trimmed;
      const callbackUrl = new URL('http://localhost:1455/auth/callback');
      callbackUrl.searchParams.set('code', trimmed);
      callbackUrl.searchParams.set('state', oauthStateValue);
      return callbackUrl.toString();
    }

    async function submitCallback(event: SubmitEvent): Promise<void> {
      event.preventDefault();
      if (!providerId() || !flowId || !callbackInput.trim() || callbackSubmitting) return;
      callbackSubmitting = true;
      callbackError = '';
      try {
        const result = await providerApi.completeProviderAuthCallbackForFlow(providerId(), flowId, callbackUrlForSubmission(callbackInput));
        callbackInput = '';
        if (result.status === 'connected') {
          panelState = 'connected';
          callbackDialogOpen = false;
          callbackError = '';
          notice = '';
          noticeTone = 'success';
          authorizationUrl = '';
          clearTimer();
          showToast(
            'success',
            translate('Successful'),
            translate('{provider} account connected successfully.', { provider: providerName() })
          );
          onConnected();
          return;
        }
        callbackDialogOpen = false;
        notice = translate('{provider} callback was received. Finishing sign-in…', { provider: providerName() });
        noticeTone = 'info';
      } catch (error) {
        callbackError = localizedError(error, 'This OAuth callback could not be completed. Start a new sign-in and try again.', tr);
      } finally {
        callbackSubmitting = false;
      }
    }

    async function connect(): Promise<void> {
      if (!providerId() || panelState === 'pending') return;
      clearTimer();
      const currentGeneration = ++generation;
      panelState = 'pending';
      flowId = '';
      authorizationUrl = '';
      callbackInput = '';
      callbackError = '';
      callbackDialogOpen = true;
      notice = translate('{provider} sign-in is starting…', { provider: providerName() });
      noticeTone = 'info';

      let popup: Window | null = null;
      try {
        popup = openPopup('about:blank', `exoroute-${providerId()}-oauth`, 'width=560,height=740');
        if (popup && providerAdapterId().toLowerCase() !== 'antigravity') popup.opener = null;
      } catch {
        popup = null;
      }

      try {
        const flow = await providerApi.startProviderAuth(providerId());
        if (currentGeneration !== generation) {
          popup?.close();
          return;
        }
        flowId = flow.flow_id;
        authorizationUrl = flow.authorization_url;
        try {
          oauthStateValue = new URL(flow.authorization_url).searchParams.get('state') ?? '';
        } catch {
          oauthStateValue = '';
        }
        if (popup && !popup.closed) popup.location.href = flow.authorization_url;
        else {
          notice = translate('The sign-in popup was blocked. Use the link below to continue.');
          noticeTone = 'info';
        }
        await pollStatus(providerId(), flow.flow_id, currentGeneration, Date.now() + 5 * 60 * 1000);
      } catch (error) {
        popup?.close();
        if (currentGeneration !== generation) return;
        panelState = 'failed';
        callbackError = localizedError(error, `Could not start ${providerName()} authorization.`, tr);
        notice = callbackError;
        noticeTone = 'error';
      }
    }

    async function pollStatus(id: string, currentFlowId: string, currentGeneration: number, deadline: number): Promise<void> {
      if (currentGeneration !== generation) return;
      if (Date.now() >= deadline) {
        panelState = 'expired';
        notice = translate('{provider} authorization expired. Start again to reconnect.', { provider: providerName() });
        noticeTone = 'error';
        authorizationUrl = '';
        return;
      }

      try {
        const result = await providerApi.providerAuthStatus(id, currentFlowId);
        if (currentGeneration !== generation) return;
        if (result.status === 'connected') {
          panelState = 'connected';
          callbackDialogOpen = false;
          callbackInput = '';
          callbackError = '';
          notice = '';
          noticeTone = 'success';
          authorizationUrl = '';
          clearTimer();
          showToast(
            'success',
            translate('Successful'),
            translate('{provider} account connected successfully.', { provider: providerName() })
          );
          onConnected();
          return;
        }
        if (result.status === 'failed' || result.status === 'expired') {
          panelState = result.status;
          callbackDialogOpen = false;
          callbackInput = '';
          callbackError = '';
          notice = translate(result.status === 'failed' ? '{provider} authorization failed.' : '{provider} authorization expired. Start again to reconnect.', { provider: providerName() });
          noticeTone = 'error';
          authorizationUrl = '';
          clearTimer();
          return;
        }
        panelState = 'pending';
        notice = translate('{provider} sign-in is still pending. Complete it in the popup or use the link below.', { provider: providerName() });
        noticeTone = 'info';
        pollTimer = setTimeout(() => void pollStatus(id, currentFlowId, currentGeneration, deadline), 1500);
      } catch (error) {
        if (currentGeneration !== generation) return;
        panelState = 'failed';
        notice = localizedError(error, `Could not load ${providerName()} status.`, tr);
        noticeTone = 'error';
        authorizationUrl = '';
        clearTimer();
      }
    }

    let cliImportOpen = $state(false);
    let cliImportContent = $state('');
    let cliImportBusy = $state(false);
    let cliImportError = $state('');

    async function importCliLogin(autoDetect: boolean): Promise<void> {
      if (cliImportBusy) return;
      const content = autoDetect ? undefined : cliImportContent.trim();
      if (!autoDetect && !content) {
        cliImportError = translate('Paste the agy token file contents first.');
        return;
      }
      cliImportBusy = true;
      cliImportError = '';
      try {
        await providerApi.importAntigravityCliLogin(providerId(), content);
        cliImportContent = '';
        cliImportOpen = false;
        showToast(
          'success',
          translate('Successful'),
          translate('{provider} account connected successfully.', { provider: providerName() })
        );
        onConnected();
      } catch (error) {
        cliImportError = localizedError(error, 'Could not import the Antigravity CLI login.', tr);
      } finally {
        cliImportBusy = false;
      }
    }
  function syncOpen(): void { if (open() && (!wasOpen || activeProviderId !== providerId())) { wasOpen = true; activeProviderId = providerId(); stopPolling(); panelState = 'idle'; flowId = ''; authorizationUrl = ''; oauthStateValue = ''; notice = ''; callbackDialogOpen = false; callbackInput = ''; callbackError = ''; } else if (!open()) { wasOpen = false; callbackDialogOpen = false; callbackInput = ''; callbackError = ''; stopPolling(); } }
  function mount() { syncOpen(); return () => dispose(); }
  function dispose() { generation += 1; clearTimer(); if (toastTimer) clearTimeout(toastTimer); if (copyAuthTimer) clearTimeout(copyAuthTimer); }
  return { mount, dispose, syncOpen, clearTimer, stopPolling, showToast, dismissToast, copyAuthUrl, openCallbackDialog, closeCallbackDialog, callbackUrlForSubmission, submitCallback, connect, pollStatus, importCliLogin, get panelState() { return panelState; }, set panelState(value: typeof panelState) { panelState = value; }, get flowId() { return flowId; }, set flowId(value: typeof flowId) { flowId = value; }, get authorizationUrl() { return authorizationUrl; }, set authorizationUrl(value: typeof authorizationUrl) { authorizationUrl = value; }, get oauthStateValue() { return oauthStateValue; }, set oauthStateValue(value: typeof oauthStateValue) { oauthStateValue = value; }, get notice() { return notice; }, set notice(value: typeof notice) { notice = value; }, get noticeTone() { return noticeTone; }, set noticeTone(value: typeof noticeTone) { noticeTone = value; }, get callbackDialogOpen() { return callbackDialogOpen; }, set callbackDialogOpen(value: typeof callbackDialogOpen) { callbackDialogOpen = value; }, get callbackInput() { return callbackInput; }, set callbackInput(value: typeof callbackInput) { callbackInput = value; }, get callbackSubmitting() { return callbackSubmitting; }, set callbackSubmitting(value: typeof callbackSubmitting) { callbackSubmitting = value; }, get callbackError() { return callbackError; }, set callbackError(value: typeof callbackError) { callbackError = value; }, get authUrlCopied() { return authUrlCopied; }, set authUrlCopied(value: typeof authUrlCopied) { authUrlCopied = value; }, get toast() { return toast; }, set toast(value: typeof toast) { toast = value; }, get isAntigravityProvider() { return isAntigravityProvider; }, dashboardUsesRemoteHost, get cliImportOpen() { return cliImportOpen; }, set cliImportOpen(value: typeof cliImportOpen) { cliImportOpen = value; }, get cliImportContent() { return cliImportContent; }, set cliImportContent(value: typeof cliImportContent) { cliImportContent = value; }, get cliImportBusy() { return cliImportBusy; }, set cliImportBusy(value: typeof cliImportBusy) { cliImportBusy = value; }, get cliImportError() { return cliImportError; }, set cliImportError(value: typeof cliImportError) { cliImportError = value; } };
}

export type CodexOAuthStore = ReturnType<typeof createCodexOAuthStore>;
