import { openPopup } from '../../lib/browser';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';

type AuthState = 'idle' | 'starting' | 'pending' | 'received';

export function createCommandCodeStore(getTr: () => Translate, getProviderId: () => string, onConnected: () => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let panelState = $state<AuthState>('idle');
    let flowId = $state('');
    let errorMessage = $state('');
    let notice = $state('');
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

    async function connect(): Promise<void> {
      if (panelState === 'starting' || panelState === 'pending' || panelState === 'received') return;
      clearPoll();
      closePopup();
      errorMessage = '';
      notice = '';
      panelState = 'starting';
      const currentGeneration = ++generation;
      const authWindow = openPopup('about:blank', '_blank', 'width=560,height=760');
      if (!authWindow) {
        panelState = 'idle';
        errorMessage = translate('Allow pop-ups to connect with Command Code Studio.');
        return;
      }
      // Sever the opener before the third-party page loads so it cannot navigate
      // or otherwise manipulate the dashboard tab (reverse tabnabbing). The blank
      // popup is same-origin, so this is safe; close it if a browser rejects it.
      try {
        authWindow.opener = null;
      } catch {
        authWindow.close();
        panelState = 'idle';
        errorMessage = translate('Allow pop-ups to connect with Command Code Studio.');
        return;
      }
      popup = authWindow;
      try {
        const result = await providerApi.startProviderApiKeyAuth(providerId());
        if (currentGeneration !== generation) {
          authWindow.close();
          return;
        }
        if (!result.auth_url) {
          closePopup();
          panelState = 'idle';
          errorMessage = translate('Could not start Command Code Studio sign-in.');
          return;
        }
        flowId = result.flow_id;
        panelState = 'pending';
        notice = translate('Finish setting up in the new window. ExoRoute will save the key after the callback returns.');
        authWindow.location.assign(result.auth_url);
        schedulePoll(currentGeneration);
      } catch (error) {
        if (currentGeneration === generation) {
          panelState = 'idle';
          errorMessage = localizedError(error, 'Could not start Command Code Studio sign-in.', tr);
        }
        authWindow.close();
        popup = null;
      }
    }

    function schedulePoll(currentGeneration: number): void {
      clearPoll();
      pollTimer = setTimeout(() => void poll(currentGeneration), 1800);
    }

    async function poll(currentGeneration: number): Promise<void> {
      if (currentGeneration !== generation || !flowId) return;
      try {
        const result = await providerApi.providerApiKeyAuthStatus(providerId(), flowId);
        if (currentGeneration !== generation) return;
        if (result.status === 'received') {
          panelState = 'received';
          notice = translate('Command Code key received. Saving it securely…');
          await saveReceivedKey(currentGeneration);
          return;
        }
        if (result.status === 'applied') {
          finishConnected();
          return;
        }
        if (result.status === 'failed' || result.status === 'expired') {
          panelState = 'idle';
          errorMessage = translate('Studio sign-in expired. Add the API key manually.');
          closePopup();
          return;
        }
        if (popup?.closed) {
          panelState = 'idle';
          errorMessage = translate('The sign-in window was closed. You can retry or enter a key manually.');
          return;
        }
        schedulePoll(currentGeneration);
      } catch (error) {
        if (currentGeneration !== generation) return;
        errorMessage = localizedError(error, 'Could not check Command Code sign-in status.', tr);
        schedulePoll(currentGeneration);
      }
    }

    async function saveReceivedKey(currentGeneration = generation): Promise<void> {
      if (!flowId || currentGeneration !== generation) return;
      clearPoll();
      panelState = 'received';
      errorMessage = '';
      try {
        await providerApi.applyProviderApiKeyAuth(providerId(), flowId);
        if (currentGeneration === generation) finishConnected();
      } catch (error) {
        if (currentGeneration === generation) {
          errorMessage = localizedError(error, 'Could not save the returned Command Code key. Retry the save or use manual entry.', tr);
          notice = '';
        }
      }
    }

    function finishConnected(): void {
      clearPoll();
      panelState = 'idle';
      flowId = '';
      errorMessage = '';
      notice = translate('Command Code API key saved.');
      closePopup();
      onConnected();
    }

    function startAgain(): void {
      clearPoll();
      closePopup();
      flowId = '';
      panelState = 'idle';
      errorMessage = '';
      notice = '';
    }
  const providerId = (): string => getProviderId();
  function mount() { return () => dispose(); }
  function dispose() { generation += 1; clearPoll(); closePopup(); }
  return { mount, dispose, connect, poll, saveReceivedKey, finishConnected, startAgain, clearPoll, closePopup, get panelState() { return panelState; }, set panelState(value: typeof panelState) { panelState = value; }, get flowId() { return flowId; }, set flowId(value: typeof flowId) { flowId = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get notice() { return notice; }, set notice(value: typeof notice) { notice = value; } };
}

export type CommandCodeStore = ReturnType<typeof createCommandCodeStore>;
