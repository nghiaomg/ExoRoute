import { copyText } from '../../lib/clipboard';
import { openPopup } from '../../lib/browser';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

type DeviceState = 'idle' | 'pending' | 'connected' | 'failed' | 'expired';
type NoticeTone = 'info' | 'success' | 'error';

export function createDeviceCodeStore(getTr: () => Translate, getProviderId: () => string, getProviderName: () => string, getOpen: () => boolean, onConnected: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let panelState = $state<DeviceState>('idle');
    let flowId = $state('');
    let verificationUrl = $state('');
    let userCode = $state('');
    let notice = $state('');
    let noticeTone = $state<NoticeTone>('info');
    let codeCopied = $state(false);
    const isPending = $derived(panelState === 'pending');
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let copyTimer: ReturnType<typeof setTimeout> | undefined;
    let generation = 0;
    let wasOpen = false;
    let activeProviderId = '';
    let pollDeadline = 0;
    let kiroToken = $state('');
    let kiroImporting = $state(false);


    function clearTimer(): void {
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = undefined;
    }

    function stopPolling(): void {
      generation += 1;
      clearTimer();
    }

    async function copyCode(): Promise<void> {
      if (!userCode) return;
      try {
        if (!(await copyText(userCode))) throw new Error('clipboard unavailable');
      } catch {
        // copyText already exhausted the legacy fallback; keep the copied flag
        // behaviour of the previous implementation.
      }
      codeCopied = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        codeCopied = false;
      }, 2500);
    }

    async function connect(): Promise<void> {
      if (!providerId() || isPending) return;
      clearTimer();
      const currentGeneration = ++generation;
      panelState = 'pending';
      flowId = '';
      verificationUrl = '';
      userCode = '';
      notice = translate('Waiting for authorization…');
      noticeTone = 'info';
      let popup: Window | null = null;
      try {
        popup = openPopup('about:blank', `exoroute-device-${providerId()}`, 'width=560,height=740');
        if (popup) popup.opener = null;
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
        verificationUrl = flow.authorization_url;
        userCode = flow.user_code ?? '';
        if (popup && !popup.closed) popup.location.href = flow.authorization_url;
        else {
          notice = translate('The sign-in popup was blocked. Use the link below to continue.');
          noticeTone = 'info';
        }
        const interval = Math.max(1, flow.interval ?? 3);
        pollDeadline = Date.now() + Math.max(60, flow.expires_in ?? 300) * 1000;
        schedulePoll(currentGeneration, interval);
      } catch (error) {
        popup?.close();
        if (currentGeneration !== generation) return;
        panelState = 'failed';
        notice = localizedError(error, 'Could not start device sign-in.', tr);
        noticeTone = 'error';
      }
    }

    function schedulePoll(currentGeneration: number, intervalSeconds: number): void {
      clearTimer();
      pollTimer = setTimeout(() => {
        if (currentGeneration !== generation) return;
        void pollOnce(currentGeneration, intervalSeconds);
      }, intervalSeconds * 1000);
    }

    async function pollOnce(currentGeneration: number, intervalSeconds: number): Promise<void> {
      if (currentGeneration !== generation || !flowId) return;
      if (Date.now() >= pollDeadline) {
        expireSignIn();
        return;
      }
      try {
        const result = await providerApi.pollProviderAuth(providerId(), flowId);
        if (currentGeneration !== generation) return;
        if (result.status === 'connected') {
          stopPolling();
          panelState = 'connected';
          notice = translate('Provider sign-in completed and the account is connected.');
          noticeTone = 'success';
          verificationUrl = '';
          userCode = '';
          onConnected();
          return;
        }
        if (result.status === 'failed') {
          panelState = 'failed';
          notice = result.message || translate('Device sign-in was denied. Start again.');
          noticeTone = 'error';
          return;
        }
        if (result.status === 'expired') {
          expireSignIn();
          return;
        }
        if (result.message) {
          notice = result.message;
          noticeTone = 'info';
        }
      } catch (error) {
        if (currentGeneration !== generation) return;
        notice = localizedError(error, 'Could not check the sign-in status.', tr);
        noticeTone = 'error';
      }
      schedulePoll(currentGeneration, intervalSeconds);
    }

    async function importKiroToken(): Promise<void> {
      const token = kiroToken.trim();
      if (!token || kiroImporting || !providerId()) return;
      kiroImporting = true;
      try {
        await providerApi.importKiroLogin(providerId(), token);
        kiroToken = '';
        panelState = 'connected';
        notice = translate('Kiro login imported; the account is connected.');
        noticeTone = 'success';
        onConnected();
      } catch (error) {
        notice = localizedError(error, 'Could not import the Kiro login.', tr);
        noticeTone = 'error';
      } finally {
        kiroImporting = false;
      }
    }

    function expireSignIn(): void {
      clearTimer();
      panelState = 'expired';
      notice = translate('Device sign-in expired. Start again.');
      noticeTone = 'error';
      verificationUrl = '';
      userCode = '';
    }
  const providerId = (): string => getProviderId();
  const providerName = (): string => getProviderName();
  function syncOpen(): void { if (getOpen() && (!wasOpen || activeProviderId !== providerId())) { wasOpen = true; activeProviderId = providerId(); stopPolling(); panelState = 'idle'; flowId = ''; verificationUrl = ''; userCode = ''; notice = ''; noticeTone = 'info'; kiroToken = ''; kiroImporting = false; } else if (!getOpen()) { wasOpen = false; stopPolling(); } }
  function mount() { syncOpen(); return () => dispose(); }
  function dispose() { generation += 1; clearTimer(); if (copyTimer) clearTimeout(copyTimer); }
  return { mount, dispose, syncOpen, connect, copyCode, importKiroToken, expireSignIn, stopPolling, get panelState() { return panelState; }, set panelState(value: typeof panelState) { panelState = value; }, get flowId() { return flowId; }, set flowId(value: typeof flowId) { flowId = value; }, get verificationUrl() { return verificationUrl; }, set verificationUrl(value: typeof verificationUrl) { verificationUrl = value; }, get userCode() { return userCode; }, set userCode(value: typeof userCode) { userCode = value; }, get notice() { return notice; }, set notice(value: typeof notice) { notice = value; }, get noticeTone() { return noticeTone; }, set noticeTone(value: typeof noticeTone) { noticeTone = value; }, get codeCopied() { return codeCopied; }, set codeCopied(value: typeof codeCopied) { codeCopied = value; }, get isPending() { return isPending; }, get kiroToken() { return kiroToken; }, set kiroToken(value: typeof kiroToken) { kiroToken = value; }, get kiroImporting() { return kiroImporting; }, set kiroImporting(value: typeof kiroImporting) { kiroImporting = value; } };
}

export type DeviceCodeStore = ReturnType<typeof createDeviceCodeStore>;
