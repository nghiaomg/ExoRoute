import { createEffect, createSignal, Show, onCleanup } from 'solid-js';
import { Check, Copy, ExternalLink, Link, LoaderCircle } from 'lucide-solid';
import { copyText } from '../../lib/clipboard';
import { openPopup } from '../../lib/browser';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

type DeviceState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type NoticeTone = 'info' | 'success' | 'error';

interface DeviceCodeOAuthPanelSolidProps {
  getProviderId: () => string;
  getProviderAdapterId: () => string;
  getProviderName: () => string;
  getOpen: () => boolean;
  tr: Translate;
  onConnected: () => void;
}

const buttonBase = 'shared-button button-control button-size-compact inline-flex items-center gap-1.5';
const textareaClass = 'w-full resize-y';

export default function DeviceCodeOAuthPanelSolid(props: DeviceCodeOAuthPanelSolidProps) {
  const [panelState, setPanelState] = createSignal<DeviceState>('idle');
  const [flowId, setFlowId] = createSignal('');
  const [verificationUrl, setVerificationUrl] = createSignal('');
  const [userCode, setUserCode] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [noticeTone, setNoticeTone] = createSignal<NoticeTone>('info');
  const [codeCopied, setCodeCopied] = createSignal(false);
  const [kiroToken, setKiroToken] = createSignal('');
  const [kiroImporting, setKiroImporting] = createSignal(false);
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let wasOpen = false;
  let activeProviderId = '';
  let pollDeadline = 0;

  const isPending = () => panelState() === 'pending';
  const isKiro = () => props.getProviderAdapterId() === 'kiro';

  function clearTimer(): void {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  function stopPolling(): void {
    generation += 1;
    clearTimer();
  }

  onCleanup(() => {
    generation += 1;
    clearTimer();
    if (copyTimer) clearTimeout(copyTimer);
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
      setVerificationUrl('');
      setUserCode('');
      setNotice('');
      setNoticeTone('info');
      setKiroToken('');
      setKiroImporting(false);
    } else if (!open) {
      wasOpen = false;
      stopPolling();
    }
  });

  async function copyCode(): Promise<void> {
    const code = userCode();
    if (!code) return;
    try {
      if (!(await copyText(code))) throw new Error('clipboard unavailable');
    } catch {
      // The panel still confirms the attempted copy when clipboard access is unavailable.
    }
    setCodeCopied(true);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCodeCopied(false), 2500);
  }

  async function connect(): Promise<void> {
    const providerId = props.getProviderId();
    if (!providerId || isPending()) return;
    clearTimer();
    const currentGeneration = ++generation;
    setPanelState('pending');
    setFlowId('');
    setVerificationUrl('');
    setUserCode('');
    setNotice(props.tr('Waiting for authorization…'));
    setNoticeTone('info');

    let popup: Window | null = null;
    try {
      popup = openPopup('about:blank', `exoroute-device-${providerId}`, 'width=560,height=740');
      if (popup) popup.opener = null;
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
      setVerificationUrl(flow.authorization_url);
      setUserCode(flow.user_code ?? '');
      if (popup && !popup.closed) popup.location.href = flow.authorization_url;
      else {
        setNotice(props.tr('The sign-in popup was blocked. Use the link below to continue.'));
        setNoticeTone('info');
      }
      const interval = Math.max(1, flow.interval ?? 3);
      pollDeadline = Date.now() + Math.max(60, flow.expires_in ?? 300) * 1000;
      schedulePoll(currentGeneration, interval);
    } catch (error) {
      popup?.close();
      if (currentGeneration !== generation) return;
      setPanelState('failed');
      setNotice(localizedError(error, 'Could not start device sign-in.', props.tr));
      setNoticeTone('error');
    }
  }

  function schedulePoll(currentGeneration: number, intervalSeconds: number): void {
    clearTimer();
    pollTimer = setTimeout(() => {
      if (currentGeneration === generation) void pollOnce(currentGeneration, intervalSeconds);
    }, intervalSeconds * 1000);
  }

  async function pollOnce(currentGeneration: number, intervalSeconds: number): Promise<void> {
    const flow = flowId();
    if (currentGeneration !== generation || !flow) return;
    if (Date.now() >= pollDeadline) {
      expireSignIn();
      return;
    }
    try {
      const result = await providerApi.pollProviderAuth(props.getProviderId(), flow);
      if (currentGeneration !== generation) return;
      if (result.status === 'connected') {
        stopPolling();
        setPanelState('connected');
        setNotice(props.tr('Provider sign-in completed and the account is connected.'));
        setNoticeTone('success');
        setVerificationUrl('');
        setUserCode('');
        props.onConnected();
        return;
      }
      if (result.status === 'failed') {
        setPanelState('failed');
        setNotice(result.message || props.tr('Device sign-in was denied. Start again.'));
        setNoticeTone('error');
        return;
      }
      if (result.status === 'expired') {
        expireSignIn();
        return;
      }
      if (result.message) {
        setNotice(result.message);
        setNoticeTone('info');
      }
    } catch (error) {
      if (currentGeneration !== generation) return;
      setNotice(localizedError(error, 'Could not check the sign-in status.', props.tr));
      setNoticeTone('error');
    }
    schedulePoll(currentGeneration, intervalSeconds);
  }

  async function importKiroToken(): Promise<void> {
    const token = kiroToken().trim();
    const providerId = props.getProviderId();
    if (!token || kiroImporting() || !providerId) return;
    setKiroImporting(true);
    try {
      await providerApi.importKiroLogin(providerId, token);
      setKiroToken('');
      setPanelState('connected');
      setNotice(props.tr('Kiro login imported; the account is connected.'));
      setNoticeTone('success');
      props.onConnected();
    } catch (error) {
      setNotice(localizedError(error, 'Could not import the Kiro login.', props.tr));
      setNoticeTone('error');
    } finally {
      setKiroImporting(false);
    }
  }

  function expireSignIn(): void {
    clearTimer();
    setPanelState('expired');
    setNotice(props.tr('Device sign-in expired. Start again.'));
    setNoticeTone('error');
    setVerificationUrl('');
    setUserCode('');
  }

  return (
    <section class="grid min-w-0 gap-[10px]" data-adapter={props.getProviderAdapterId()}>
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-[10px]">
        <div><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('{provider} account', { provider: props.getProviderName() })}</h3></div>
        <div class="flex flex-wrap items-center gap-2">
          <Show when={panelState() === 'idle' || panelState() === 'connected'}>
            <button class={`${buttonBase} button-primary primary-button`} type="button" disabled={!props.getProviderId()} onClick={() => void connect()}>
              <Link size={14} />{props.tr('Connect account')}
            </button>
          </Show>
          <Show when={isPending()}>
            <button class={`${buttonBase} button-secondary secondary-button`} type="button" disabled>
              <LoaderCircle size={13} class="animate-spin" />{props.tr('Waiting for authorization…')}
            </button>
          </Show>
          <Show when={panelState() === 'failed' || panelState() === 'expired'}>
            <button class={`${buttonBase} button-primary primary-button`} type="button" disabled={!props.getProviderId()} onClick={() => void connect()}>
              <Link size={14} />{props.tr('Start again')}
            </button>
          </Show>
        </div>
      </div>

      <div class="grid gap-2">
        <Show when={userCode()}>
          <p class="m-0 text-[11.5px] leading-normal text-muted">{props.tr('Enter this code on the {provider} page to finish sign-in.', { provider: props.getProviderName() })}</p>
          <div class="flex flex-wrap items-center gap-2 font-mono text-[11.5px] text-muted">
            <code class="min-w-0 text-ink">{userCode()}</code>
            <button class={`${buttonBase} button-secondary secondary-button`} type="button" onClick={() => void copyCode()}>
              <Show when={codeCopied()} fallback={<><Copy size={13} />{props.tr('Copy code')}</>}>
                <Check size={13} />{props.tr('Code copied')}
              </Show>
            </button>
          </div>
        </Show>
        <Show when={verificationUrl()}>
          <a class="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-accent underline-offset-2 hover:underline" href={verificationUrl()} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} />{props.tr('Open authorization page')}
          </a>
        </Show>

        <Show when={isKiro()}>
          <div class="grid gap-2 rounded-[var(--radius-sm)] border border-[var(--rule)] bg-surface-sunken px-3 py-[10px]">
            <p class="m-0 text-[11.5px] leading-normal text-muted">{props.tr('Paste a Kiro IDE or social refresh token to connect without the device flow.')}</p>
            <textarea class={textareaClass} value={kiroToken()} rows="3" placeholder={props.tr('Kiro refresh token')} disabled={kiroImporting()} onInput={(event) => setKiroToken(event.currentTarget.value)} />
            <button class={`${buttonBase} button-secondary secondary-button w-fit`} type="button" disabled={!kiroToken().trim() || kiroImporting() || !props.getProviderId()} onClick={() => void importKiroToken()}>
              <Show when={kiroImporting()}><LoaderCircle size={13} class="animate-spin" /></Show>{props.tr('Import token')}
            </button>
          </div>
        </Show>

        <Show when={notice()}>
          <div class={`text-[11.5px] leading-normal ${noticeTone() === 'error' ? 'text-fail' : noticeTone() === 'success' ? 'text-ok' : 'text-muted'}`} role={noticeTone() === 'error' ? 'alert' : 'status'}>
            {notice()}
          </div>
        </Show>
      </div>
    </section>
  );
}
