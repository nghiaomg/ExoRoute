import { createEffect, createSignal, onCleanup } from 'solid-js';
import { copyText } from '../../../lib/browser/clipboard';
import { openPopup } from '../../../lib/browser/browser';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';

type DeviceState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type DeviceNoticeTone = 'info' | 'success' | 'error';

export interface DeviceCodeOAuthPanelSolidProps {
  getProviderId: () => string;
  getProviderAdapterId: () => string;
  getProviderName: () => string;
  getOpen: () => boolean;
  tr: Translate;
  onConnected: () => void;
}

export type DeviceCodeOAuthFlow = ReturnType<typeof createDeviceCodeOAuthFlow>;

export function createDeviceCodeOAuthFlow(props: DeviceCodeOAuthPanelSolidProps) {
  const [panelState, setPanelState] = createSignal<DeviceState>('idle');
  const [flowId, setFlowId] = createSignal('');
  const [verificationUrl, setVerificationUrl] = createSignal('');
  const [userCode, setUserCode] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [noticeTone, setNoticeTone] = createSignal<DeviceNoticeTone>('info');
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

  return {
    panelState,
    verificationUrl,
    userCode,
    notice,
    noticeTone,
    codeCopied,
    kiroToken,
    kiroImporting,
    isPending,
    isKiro,
    setKiroToken,
    connect,
    copyCode,
    importKiroToken,
  };
}
