import { Match, Show, Switch } from 'solid-js';
import { ArrowUpRight, LoaderCircle, ShieldCheck } from 'lucide-solid';
import { createCommandCodeAuthAssistPanelStore, type CommandCodeAuthAssistPanelProps } from './command-code-auth-assist-panel.store';

const buttonBase = 'inline-flex items-center justify-center gap-[7px] min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';

const iconButton = 'inline-grid place-items-center justify-center gap-[7px] min-h-(--control-height) px-2.5 py-0 rounded-control border border-transparent bg-transparent text-ink text-[12px] font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';

export default function CommandCodeAuthAssistPanel(props: CommandCodeAuthAssistPanelProps) {
  const {
    panelState,
    errorMessage,
    notice,
    startAgain,
    saveReceivedKey,
    connect,
  } = createCommandCodeAuthAssistPanelStore(props);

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
