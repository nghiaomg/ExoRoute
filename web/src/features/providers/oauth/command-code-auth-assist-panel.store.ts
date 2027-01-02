import { createSignal, onCleanup } from 'solid-js';
import { openPopup } from '../../../lib/browser/browser';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';

type AuthState = 'idle' | 'starting' | 'pending' | 'received';

export interface CommandCodeAuthAssistPanelProps {
  getProviderId: () => string;
  tr: Translate;
  onConnected: () => void;
}

export function createCommandCodeAuthAssistPanelStore(props: CommandCodeAuthAssistPanelProps) {
  const [panelState, setPanelState] = createSignal<AuthState>('idle');
  const [flowId, setFlowId] = createSignal('');
  const [errorMessage, setErrorMessage] = createSignal('');
  const [notice, setNotice] = createSignal('');
  let popup: Window | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  function clearPoll(): void {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  function closePopup(): void {
    if (popup && !popup.closed) popup.close();
    popup = null;
  }

  function startAgain(): void {
    generation += 1;
    clearPoll();
    closePopup();
    setFlowId('');
    setPanelState('idle');
    setErrorMessage('');
    setNotice('');
  }

  function finishConnected(): void {
    clearPoll();
    setPanelState('idle');
    setFlowId('');
    setErrorMessage('');
    setNotice(props.tr('Command Code API key saved.'));
    closePopup();
    props.onConnected();
  }

  async function saveReceivedKey(currentGeneration = generation): Promise<void> {
    const providerId = props.getProviderId();
    const currentFlowId = flowId();
    if (!providerId || !currentFlowId || currentGeneration !== generation) return;
    clearPoll();
    setPanelState('received');
    setErrorMessage('');
    try {
      await providerApi.applyProviderApiKeyAuth(providerId, currentFlowId);
      if (currentGeneration === generation) finishConnected();
    } catch (error) {
      if (currentGeneration === generation) {
        setErrorMessage(localizedError(error, 'Could not save the returned Command Code key. Retry the save or use manual entry.', props.tr));
        setNotice('');
      }
    }
  }

  function schedulePoll(currentGeneration: number): void {
    clearPoll();
    pollTimer = setTimeout(() => void poll(currentGeneration), 1800);
  }

  async function poll(currentGeneration: number): Promise<void> {
    const providerId = props.getProviderId();
    const currentFlowId = flowId();
    if (currentGeneration !== generation || !providerId || !currentFlowId) return;
    try {
      const result = await providerApi.providerApiKeyAuthStatus(providerId, currentFlowId);
      if (currentGeneration !== generation) return;
      if (result.status === 'received') {
        setPanelState('received');
        setNotice(props.tr('Command Code key received. Saving it securely…'));
        await saveReceivedKey(currentGeneration);
        return;
      }
      if (result.status === 'applied') {
        finishConnected();
        return;
      }
      if (result.status === 'failed' || result.status === 'expired') {
        setPanelState('idle');
        setErrorMessage(props.tr('Studio sign-in expired. Add the API key manually.'));
        closePopup();
        return;
      }
      if (popup?.closed) {
        setPanelState('idle');
        setErrorMessage(props.tr('The sign-in window was closed. You can retry or enter a key manually.'));
        return;
      }
      schedulePoll(currentGeneration);
    } catch (error) {
      if (currentGeneration !== generation) return;
      setErrorMessage(localizedError(error, 'Could not check Command Code sign-in status.', props.tr));
      schedulePoll(currentGeneration);
    }
  }

  async function connect(): Promise<void> {
    if (panelState() === 'starting' || panelState() === 'pending' || panelState() === 'received') return;
    const providerId = props.getProviderId();
    if (!providerId) return;
    clearPoll();
    closePopup();
    setErrorMessage('');
    setNotice('');
    setPanelState('starting');
    const currentGeneration = ++generation;
    const authWindow = openPopup('about:blank', '_blank', 'width=560,height=760');
    if (!authWindow) {
      setPanelState('idle');
      setErrorMessage(props.tr('Allow pop-ups to connect with Command Code Studio.'));
      return;
    }

    try {
      authWindow.opener = null;
    } catch {
      authWindow.close();
      setPanelState('idle');
      setErrorMessage(props.tr('Allow pop-ups to connect with Command Code Studio.'));
      return;
    }
    popup = authWindow;
    try {
      const result = await providerApi.startProviderApiKeyAuth(providerId);
      if (currentGeneration !== generation) {
        authWindow.close();
        return;
      }
      if (!result.auth_url) {
        closePopup();
        setPanelState('idle');
        setErrorMessage(props.tr('Could not start Command Code Studio sign-in.'));
        return;
      }
      setFlowId(result.flow_id);
      setPanelState('pending');
      setNotice(props.tr('Finish setting up in the new window. ExoRoute will save the key after the callback returns.'));
      authWindow.location.assign(result.auth_url);
      schedulePoll(currentGeneration);
    } catch (error) {
      if (currentGeneration === generation) {
        setPanelState('idle');
        setErrorMessage(localizedError(error, 'Could not start Command Code Studio sign-in.', props.tr));
      }
      authWindow.close();
      popup = null;
    }
  }

  onCleanup(() => {
    generation += 1;
    clearPoll();
    closePopup();
  });

  return {
    panelState,
    errorMessage,
    notice,
    startAgain,
    saveReceivedKey,
    connect,
  };
}
