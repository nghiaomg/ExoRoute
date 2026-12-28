import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { Check, Command, Copy, ExternalLink, LoaderCircle, X } from 'lucide-solid';
import { copyText } from '../../lib/clipboard';
import { openPopup } from '../../lib/browser';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import { modalLayer } from '../../lib/modal-layer';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';

type OAuthState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type NoticeTone = 'info' | 'success' | 'error';

interface CodexOAuthPanelSolidProps {
  getProviderId: () => string;
  getProviderAdapterId: () => string;
  getProviderName: () => string;
  getOpen: () => boolean;
  tr: Translate;
  onConnected: () => void;
}

const buttonBase = 'shared-button button-control button-size-compact';
const callbackTextareaClass = 'w-full resize-y';

export default function CodexOAuthPanelSolid(props: CodexOAuthPanelSolidProps) {
  const [panelState, setPanelState] = createSignal<OAuthState>('idle');
  const [flowId, setFlowId] = createSignal('');
  const [authorizationUrl, setAuthorizationUrl] = createSignal('');
  const [oauthStateValue, setOauthStateValue] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [noticeTone, setNoticeTone] = createSignal<NoticeTone>('info');
  const [callbackDialogOpen, setCallbackDialogOpen] = createSignal(false);
  const [callbackInput, setCallbackInput] = createSignal('');
  const [callbackSubmitting, setCallbackSubmitting] = createSignal(false);
  const [callbackError, setCallbackError] = createSignal('');
  const [authUrlCopied, setAuthUrlCopied] = createSignal(false);
  const [cliImportOpen, setCliImportOpen] = createSignal(false);
  const [cliImportContent, setCliImportContent] = createSignal('');
  const [cliImportBusy, setCliImportBusy] = createSignal(false);
  const [cliImportError, setCliImportError] = createSignal('');
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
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
    const element = dialog();
    if (!element) return;
    const options = { open: callbackDialogOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
  });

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
    layer?.destroy();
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

  function handleDialogClick(event: MouseEvent): void {
    if (event.target === dialog() && !callbackSubmitting()) closeCallbackDialog();
  }

  function handleDialogCancel(event: Event): void {
    event.preventDefault();
    closeCallbackDialog();
  }

  return (
    <section class="grid gap-[10px]" data-adapter={props.getProviderAdapterId()}>
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-[10px]">
        <div><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('{provider} account', { provider: props.getProviderName() })}</h3></div>
        <div class="flex flex-wrap items-center gap-2">
          <button class={`${buttonBase} primary-button`} type="button" disabled={isPending() || !props.getProviderId()} onClick={() => void connect()}>
            <Show when={isPending()} fallback={<><Command size={14} />{props.tr('Connect account')}</>}>
              <LoaderCircle size={13} class="spin" />{props.tr('Waiting for authorization…')}
            </Show>
          </button>
          <Show when={isPending() && flowId()}>
            <button class={`${buttonBase} secondary-button`} type="button" onClick={openCallbackDialog}>{props.tr('Paste callback URL or authorization code')}</button>
            <Show when={authorizationUrl()}>
              <a class="inline-flex items-center gap-1.5 text-[11.5px] text-muted underline-offset-2 hover:underline" href={authorizationUrl()} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={13} />{props.tr('Open authorization page')}
              </a>
            </Show>
          </Show>
        </div>
      </div>

      <Show when={notice() && noticeTone() !== 'success'}>
        <div class={`text-[11.5px] leading-normal ${noticeTone() === 'error' ? 'text-fail' : 'text-muted'}`} role={noticeTone() === 'error' ? 'alert' : 'status'}>{notice()}</div>
      </Show>

      <Show when={isAntigravityProvider()}>
        <div class="grid gap-2 rounded-[var(--radius-sm)] border border-[var(--rule)] bg-surface-sunken px-3 py-[10px]">
          <button class={`${buttonBase} secondary-button w-fit`} type="button" aria-expanded={cliImportOpen()} onClick={() => setCliImportOpen((open) => !open)}>{props.tr('Import Antigravity CLI login')}</button>
          <Show when={cliImportOpen()}>
            <p class="m-0 text-[11.5px] leading-normal text-muted">{props.tr('Paste the agy token file JSON, or auto-detect a local CLI login on this machine.')}</p>
            <textarea class={callbackTextareaClass} value={cliImportContent()} rows="4" maxLength={262144} autocomplete="off" autoCapitalize="off" spellcheck={false} disabled={cliImportBusy()} placeholder={'{"token":{"access_token":"…","refresh_token":"…","expiry":"…"}}'} onInput={(event) => setCliImportContent(event.currentTarget.value)} />
            <div class="flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
              <button class={`${buttonBase} secondary-button`} type="button" disabled={cliImportBusy() || !cliImportContent().trim()} onClick={() => void importCliLogin(false)}>
                <Show when={cliImportBusy()}><LoaderCircle size={13} class="spin" /></Show>{props.tr('Import CLI login')}
              </button>
              <button class={`${buttonBase} secondary-button`} type="button" disabled={cliImportBusy()} onClick={() => void importCliLogin(true)}>{props.tr('Auto-detect local login')}</button>
            </div>
            <Show when={cliImportError()}><div class="text-xs text-fail" role="alert">{cliImportError()}</div></Show>
          </Show>
        </div>
      </Show>

      <dialog
        ref={setDialog}
        role="dialog"
        class="modal modal--drawer modal--drawer-overlay max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!"
        aria-labelledby="provider-oauth-dialog-title"
        data-drawer="true"
        data-prevent-close={callbackSubmitting() ? 'true' : undefined}
        onClose={() => setCallbackDialogOpen(false)}
        onClick={handleDialogClick}
        onCancel={handleDialogCancel}
      >
        <div class="modal-card drawer-card">
          <div class="modal-heading drawer-header">
            <div class="grid gap-1">
              <span class="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{props.tr('{provider} sign-in', { provider: props.getProviderName() })}</span>
              <h2 class="m-0 text-[17px] font-semibold text-ink" id="provider-oauth-dialog-title">{props.tr('Connect account')}</h2>
            </div>
            <button class="shared-button button-control button-icon app-toast-dismiss" type="button" aria-label={props.tr('Close dialog')} disabled={callbackSubmitting()} onClick={closeCallbackDialog}><X size={14} /></button>
          </div>
          <div class="drawer-body">
            <form class="grid min-w-0 gap-[14px]" onSubmit={(event) => void submitCallback(event)}>
              <div class="grid gap-2" aria-label={props.tr('OAuth steps')}>
                <div class="grid gap-2 text-[11.5px] text-muted">
                  <strong class="text-ink">{props.tr('Step 1: Open this URL in your browser')}</strong>
                  <Show when={authorizationUrl()} fallback={<div class="flex items-center gap-2"><LoaderCircle size={14} class="spin" /><span>{props.tr('Waiting for authorization…')}</span></div>}>
                    <div class="flex flex-wrap items-center gap-2">
                      <a class="primary-button compact inline-flex items-center gap-1.5 no-underline" href={authorizationUrl()} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={13} /><span>{props.tr('Open authorization page')}</span>
                      </a>
                      <button class={`${buttonBase} secondary-button compact`} type="button" onClick={() => void copyAuthUrl()}>
                        <Show when={authUrlCopied()} fallback={<><Copy size={13} /><span>{props.tr('Copy URL')}</span></>}><Check size={13} /><span>{props.tr('Copied!')}</span></Show>
                      </button>
                    </div>
                  </Show>
                </div>
                <div class="grid gap-2 text-[11.5px] text-muted">
                  <label class="grid gap-2" for="provider-oauth-callback-url">
                    <strong class="text-ink">{props.tr('Step 2: Paste callback URL or authorization code here')}</strong>
                    <div class="grid gap-1.5">
                      <span class="text-[11.5px] text-muted">{props.tr('OAuth callback URL')}:</span>
                      <code class="font-mono text-[11px] text-muted">http://localhost:1455/auth/callback?code=...</code>
                    </div>
                    <textarea
                      id="provider-oauth-callback-url"
                      class={callbackTextareaClass}
                      value={callbackInput()}
                      rows="3"
                      maxLength={16384}
                      autocomplete="off"
                      autoCapitalize="off"
                      spellcheck={false}
                      required
                      disabled={callbackSubmitting()}
                      placeholder={props.tr('Paste the callback URL or authorization code')}
                      onInput={(event) => setCallbackInput(event.currentTarget.value)}
                    />
                  </label>
                </div>
              </div>
              <Show when={callbackError()}><div class="text-xs text-fail" role="alert">{callbackError()}</div></Show>
              <div class="modal-actions">
                <button class={`${buttonBase} secondary-button`} type="button" disabled={callbackSubmitting()} onClick={closeCallbackDialog}>{props.tr('Cancel')}</button>
                <button class={`${buttonBase} primary-button`} type="submit" disabled={callbackSubmitting() || !callbackInput().trim()}>
                  <Show when={callbackSubmitting()} fallback={props.tr('Complete sign-in')}>
                    <LoaderCircle size={14} class="spin" />{props.tr('Completing sign-in…')}
                  </Show>
                </button>
              </div>
            </form>
          </div>
        </div>
      </dialog>
    </section>
  );
}
