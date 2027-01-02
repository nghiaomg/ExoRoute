import { createEffect, createSignal, onCleanup } from 'solid-js';
import { copyText } from '../../../lib/browser/clipboard';
import { openPopup } from '../../../lib/browser/browser';
import { providerApi } from '../../../lib/api';
import { decideHeldProviderAccount } from './provider-account-confirm';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../../lib/ui/dashboard-ui';

type CodexOAuthState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type CodexNoticeTone = 'info' | 'success' | 'error';

export interface CodexOAuthPanelSolidProps {
  getProviderId: () => string;
  getProviderAdapterId: () => string;
  getProviderName: () => string;
  getOpen: () => boolean;
  tr: Translate;
  onConnected: () => void;
}

export type CodexOAuthFlow = ReturnType<typeof createCodexOAuthFlow>;

export function createCodexOAuthFlow(props: CodexOAuthPanelSolidProps) {
  const [panelState, setPanelState] = createSignal<CodexOAuthState>('idle');
  const [flowId, setFlowId] = createSignal('');
  const [authorizationUrl, setAuthorizationUrl] = createSignal('');
  const [oauthStateValue, setOauthStateValue] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [noticeTone, setNoticeTone] = createSignal<CodexNoticeTone>('info');
  const [callbackDialogOpen, setCallbackDialogOpen] = createSignal(false);
  const [callbackInput, setCallbackInput] = createSignal('');
  const [callbackSubmitting, setCallbackSubmitting] = createSignal(false);
  const [callbackError, setCallbackError] = createSignal('');
  const [authUrlCopied, setAuthUrlCopied] = createSignal(false);
  const [cliImportOpen, setCliImportOpen] = createSignal(false);
  const [cliImportContent, setCliImportContent] = createSignal('');
  const [cliImportBusy, setCliImportBusy] = createSignal(false);
  const [cliImportError, setCliImportError] = createSignal('');
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let copyAuthTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let wasOpen = false;
  let activeProviderId = '';
  let countedDialogOpen = false;

  const isPending = () => panelState() === 'pending';
  const isAntigravityProvider = () => props.getProviderAdapterId().toLowerCase() === 'antigravity';

  function clearTimer(): void {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  function stopPolling(): void {
    generation += 1;
    clearTimer();
  }

  function showConnectedToast(): void {
    showDashboardToast(
      props.tr('{provider} account connected successfully.', { provider: props.getProviderName() }),
      4000,
      'success',
    );
  }

  createEffect(() => {
    const open = callbackDialogOpen();
    if (open === countedDialogOpen) return;
    countedDialogOpen = open;
    if (open) noteDialogOpened();
    else noteDialogClosed();
  });

  createEffect(() => {
    const open = props.getOpen();
    const providerId = props.getProviderId();
    if (open && (!wasOpen || activeProviderId !== providerId)) {
      wasOpen = true;
      activeProviderId = providerId;
      stopPolling();
      setPanelState('idle');
      setFlowId('');
      setAuthorizationUrl('');
      setOauthStateValue('');
      setNotice('');
      setNoticeTone('info');
      setCallbackDialogOpen(false);
      setCallbackInput('');
      setCallbackError('');
      setCliImportOpen(false);
      setCliImportContent('');
      setCliImportError('');
    } else if (!open) {
      wasOpen = false;
      setCallbackDialogOpen(false);
      setCallbackInput('');
      setCallbackError('');
      stopPolling();
    }
  });

  onCleanup(() => {
    generation += 1;
    clearTimer();
    if (copyAuthTimer) clearTimeout(copyAuthTimer);
    if (countedDialogOpen) noteDialogClosed();
  });

  async function copyAuthUrl(): Promise<void> {
    const url = authorizationUrl();
    if (!url) return;
    await copyText(url);
    setAuthUrlCopied(true);
    if (copyAuthTimer) clearTimeout(copyAuthTimer);
    copyAuthTimer = setTimeout(() => setAuthUrlCopied(false), 2500);
  }

  function openCallbackDialog(): void {
    setCallbackInput('');
    setCallbackError('');
    setCallbackDialogOpen(true);
  }

  function closeCallbackDialog(): void {
    if (callbackSubmitting()) return;
    setCallbackInput('');
    setCallbackError('');
    setCallbackDialogOpen(false);
  }

  function dismissCallbackDialog(): void {
    setCallbackDialogOpen(false);
  }

  function callbackUrlForSubmission(value: string): string {
    const trimmed = value.trim();
    if (trimmed.includes('://') || !oauthStateValue()) return trimmed;
    const callbackUrl = new URL('http://localhost:1455/auth/callback');
    callbackUrl.searchParams.set('code', trimmed);
    callbackUrl.searchParams.set('state', oauthStateValue());
    return callbackUrl.toString();
  }

  async function submitCallback(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const providerId = props.getProviderId();
    const currentFlowId = flowId();
    const input = callbackInput().trim();
    if (!providerId || !currentFlowId || !input || callbackSubmitting()) return;
    setCallbackSubmitting(true);
    setCallbackError('');
    try {
      const result = await providerApi.completeProviderAuthCallbackForFlow(
        providerId,
        currentFlowId,
        callbackUrlForSubmission(input),
      );
      setCallbackInput('');
      if (result.status === 'connected') {
        setPanelState('connected');
        setCallbackDialogOpen(false);
        setCallbackError('');
        setNotice('');
        setNoticeTone('success');
        setAuthorizationUrl('');
        clearTimer();
        showConnectedToast();
        props.onConnected();
        return;
      }
      setCallbackDialogOpen(false);
      setNotice(props.tr('{provider} callback was received. Finishing sign-in…', { provider: props.getProviderName() }));
      setNoticeTone('info');
    } catch (error) {
      setCallbackError(localizedError(error, 'This OAuth callback could not be completed. Start a new sign-in and try again.', props.tr));
    } finally {
      setCallbackSubmitting(false);
    }
  }

  async function connect(): Promise<void> {
    const providerId = props.getProviderId();
    if (!providerId || isPending()) return;
    clearTimer();
    const currentGeneration = ++generation;
    setPanelState('pending');
    setFlowId('');
    setAuthorizationUrl('');
    setCallbackInput('');
    setCallbackError('');
    setCallbackDialogOpen(true);
    setNotice(props.tr('{provider} sign-in is starting…', { provider: props.getProviderName() }));
    setNoticeTone('info');

    let popup: Window | null = null;
    try {
      popup = openPopup('about:blank', `exoroute-${providerId}-oauth`, 'width=560,height=740');
      if (popup && !isAntigravityProvider()) popup.opener = null;
    } catch {
      popup = null;
    }

    try {
      const flow = await providerApi.startProviderAuth(providerId);
      if (currentGeneration !== generation) {
        popup?.close();
        return;
      }
      setFlowId(flow.flow_id);
      setAuthorizationUrl(flow.authorization_url);
      try {
        setOauthStateValue(new URL(flow.authorization_url).searchParams.get('state') ?? '');
      } catch {
        setOauthStateValue('');
      }
      if (popup && !popup.closed) popup.location.href = flow.authorization_url;
      else {
        setNotice(props.tr('The sign-in popup was blocked. Use the link below to continue.'));
        setNoticeTone('info');
      }
      void pollStatus(providerId, flow.flow_id, currentGeneration, Date.now() + 5 * 60 * 1000);
    } catch (error) {
      popup?.close();
      if (currentGeneration !== generation) return;
      setPanelState('failed');
      const message = localizedError(error, `Could not start ${props.getProviderName()} authorization.`, props.tr);
      setCallbackError(message);
      setNotice(message);
      setNoticeTone('error');
    }
  }

  async function pollStatus(id: string, currentFlowId: string, currentGeneration: number, deadline: number): Promise<void> {
    if (currentGeneration !== generation) return;
    if (Date.now() >= deadline) {
      setPanelState('expired');
      setNotice(props.tr('{provider} authorization expired. Start again to reconnect.', { provider: props.getProviderName() }));
      setNoticeTone('error');
      setAuthorizationUrl('');
      return;
    }

    try {
      const result = await providerApi.providerAuthStatus(id, currentFlowId);
      if (currentGeneration !== generation) return;
      if (result.status === 'awaiting_confirmation') {
        await decideHeldProviderAccount(props.tr, id, currentFlowId, result.account_name);
        if (currentGeneration !== generation) return;
        void pollStatus(id, currentFlowId, currentGeneration, deadline);
        return;
      }
      if (result.status === 'connected') {
        setPanelState('connected');
        setCallbackDialogOpen(false);
        setCallbackInput('');
        setCallbackError('');
        setNotice('');
        setNoticeTone('success');
        setAuthorizationUrl('');
        clearTimer();
        showConnectedToast();
        props.onConnected();
        return;
      }
      if (result.status === 'failed' || result.status === 'expired') {
        setPanelState(result.status);
        setCallbackDialogOpen(false);
        setCallbackInput('');
        setCallbackError('');
        setNotice(props.tr(result.status === 'failed' ? '{provider} authorization failed.' : '{provider} authorization expired. Start again to reconnect.', { provider: props.getProviderName() }));
        setNoticeTone('error');
        setAuthorizationUrl('');
        clearTimer();
        return;
      }
      setPanelState('pending');
      setNotice(props.tr('{provider} sign-in is still pending. Complete it in the popup or use the link below.', { provider: props.getProviderName() }));
      setNoticeTone('info');
      pollTimer = setTimeout(() => void pollStatus(id, currentFlowId, currentGeneration, deadline), 1500);
    } catch (error) {
      if (currentGeneration !== generation) return;
      setPanelState('failed');
      setNotice(localizedError(error, `Could not load ${props.getProviderName()} status.`, props.tr));
      setNoticeTone('error');
      setAuthorizationUrl('');
      clearTimer();
    }
  }

  async function importCliLogin(autoDetect: boolean): Promise<void> {
    if (cliImportBusy()) return;
    const providerId = props.getProviderId();
    const content = autoDetect ? undefined : cliImportContent().trim();
    if (!autoDetect && !content) {
      setCliImportError(props.tr('Paste the agy token file contents first.'));
      return;
    }
    if (!providerId) return;
    setCliImportBusy(true);
    setCliImportError('');
    try {
      await providerApi.importAntigravityCliLogin(providerId, content);
      setCliImportContent('');
      setCliImportOpen(false);
      showConnectedToast();
      props.onConnected();
    } catch (error) {
      setCliImportError(localizedError(error, 'Could not import the Antigravity CLI login.', props.tr));
    } finally {
      setCliImportBusy(false);
    }
  }

  return {
    panelState,
    flowId,
    authorizationUrl,
    notice,
    noticeTone,
    callbackDialogOpen,
    callbackInput,
    callbackSubmitting,
    callbackError,
    authUrlCopied,
    cliImportOpen,
    cliImportContent,
    cliImportBusy,
    cliImportError,
    isPending,
    isAntigravityProvider,
    providerName: () => props.getProviderName(),
    setCallbackInput,
    setCliImportContent,
    toggleCliImport: () => setCliImportOpen((open) => !open),
    connect,
    copyAuthUrl,
    openCallbackDialog,
    closeCallbackDialog,
    dismissCallbackDialog,
    submitCallback,
    importCliLogin,
  };
}
