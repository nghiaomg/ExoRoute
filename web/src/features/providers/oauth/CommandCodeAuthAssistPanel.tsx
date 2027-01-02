import { createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import { ArrowUpRight, LoaderCircle, ShieldCheck } from 'lucide-solid';
import { openPopup } from '../../../lib/browser/browser';
import { providerApi } from '../../../lib/api';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';

type AuthState = 'idle' | 'starting' | 'pending' | 'received';

interface CommandCodeAuthAssistPanelProps {
  getProviderId: () => string;
  tr: Translate;
  onConnected: () => void;
}

const buttonBase = 'inline-flex items-center justify-center gap-[7px] min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';
const iconButton = 'inline-grid place-items-center justify-center gap-[7px] min-h-(--control-height) px-2.5 py-0 rounded-control border border-transparent bg-transparent text-ink text-[12px] font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';

export default function CommandCodeAuthAssistPanel(props: CommandCodeAuthAssistPanelProps) {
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

  return (
    <section class="grid gap-2">
      <div class="flex items-start gap-3">
        <span class="pt-0.5 text-caption text-muted"><ShieldCheck size={16} /></span>
        <div class="grid gap-1.5">
          <h3 class="m-0 text-sm font-semibold text-ink">{props.tr('Command Code Studio')}</h3>
          <p class="m-0 text-caption leading-normal text-muted">{props.tr('Sign in to Command Code Studio to securely add a provider API key. The key is sent directly to this local ExoRoute instance.')}</p>
        </div>
      </div>
      <Show when={notice()}><div class="grid gap-2 text-caption text-muted" role="status">{notice()}</div></Show>
      <Show when={errorMessage()}><div class="grid gap-2 text-caption text-fail" role="alert">{errorMessage()}</div></Show>
      <div class="flex flex-wrap items-center gap-2">
        <Switch fallback={
          <button class={buttonBase} type="button" disabled={panelState() === 'starting'} onClick={() => void connect()}>
            <Show when={panelState() === 'starting'} fallback={<><ArrowUpRight size={14} />{props.tr('Connect with Command Code Studio')}</>}>
              <LoaderCircle size={14} class="inline-block animate-[spin_900ms_linear_infinite]" />{props.tr('Starting Studio sign-in…')}
            </Show>
          </button>
        }>
          <Match when={panelState() === 'received'}>
            <button class={buttonBase} type="button" disabled onClick={() => void saveReceivedKey()}><LoaderCircle size={14} class="inline-block animate-[spin_900ms_linear_infinite]" />{props.tr('Saving provider key…')}</button>
            <Show when={errorMessage()}><button class={buttonBase} type="button" onClick={() => void saveReceivedKey()}>{props.tr('Retry saving key')}</button></Show>
          </Match>
          <Match when={panelState() === 'pending'}>
            <button class={buttonBase} type="button" disabled>
              <LoaderCircle size={14} class="inline-block animate-[spin_900ms_linear_infinite]" />{props.tr('Waiting for Command Code Studio…')}
            </button>
            <button class={iconButton} type="button" aria-label={props.tr('Start again')} title={props.tr('Start again')} onClick={startAgain}><ArrowUpRight size={14} /></button>
          </Match>
        </Switch>
      </div>
    </section>
  );
}
