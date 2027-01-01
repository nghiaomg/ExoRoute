import { Show } from 'solid-js';
import { Check, Copy, ExternalLink, Link, LoaderCircle } from 'lucide-solid';
import { createDeviceCodeOAuthFlow, type DeviceCodeOAuthPanelSolidProps } from './DeviceCodeOAuthPanel.flow';
import DeviceCodeOAuthPanelKiroImport from './DeviceCodeOAuthPanelKiroImport';

const buttonBase = 'inline-flex items-center justify-center gap-1.5 min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';

export default function DeviceCodeOAuthPanelSolid(props: DeviceCodeOAuthPanelSolidProps) {
  const flow = createDeviceCodeOAuthFlow(props);

  return (
    <section class="grid min-w-0 gap-2.5" data-adapter={props.getProviderAdapterId()}>
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <div><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('{provider} account', { provider: props.getProviderName() })}</h3></div>
        <div class="flex flex-wrap items-center gap-2">
          <Show when={flow.panelState() === 'idle' || flow.panelState() === 'connected'}>
            <button class={buttonBase} type="button" disabled={!props.getProviderId()} onClick={() => void flow.connect()}>
              <Link size={14} />{props.tr('Connect account')}
            </button>
          </Show>
          <Show when={flow.isPending()}>
            <button class={buttonBase} type="button" disabled>
              <LoaderCircle size={13} class="animate-spin" />{props.tr('Waiting for authorization…')}
            </button>
          </Show>
          <Show when={flow.panelState() === 'failed' || flow.panelState() === 'expired'}>
            <button class={buttonBase} type="button" disabled={!props.getProviderId()} onClick={() => void flow.connect()}>
              <Link size={14} />{props.tr('Start again')}
            </button>
          </Show>
        </div>
      </div>

      <div class="grid gap-2">
        <Show when={flow.userCode()}>
          <p class="m-0 text-caption leading-normal text-muted">{props.tr('Enter this code on the {provider} page to finish sign-in.', { provider: props.getProviderName() })}</p>
          <div class="flex flex-wrap items-center gap-2 font-mono text-caption text-muted">
            <code class="min-w-0 text-ink">{flow.userCode()}</code>
            <button class={buttonBase} type="button" onClick={() => void flow.copyCode()}>
              <Show when={flow.codeCopied()} fallback={<><Copy size={13} />{props.tr('Copy code')}</>}>
                <Check size={13} />{props.tr('Code copied')}
              </Show>
            </button>
          </div>
        </Show>
        <Show when={flow.verificationUrl()}>
          <a class="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-accent underline-offset-2 hover:underline" href={flow.verificationUrl()} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} />{props.tr('Open authorization page')}
          </a>
        </Show>

        <Show when={flow.isKiro()}>
          <DeviceCodeOAuthPanelKiroImport flow={flow} getProviderId={props.getProviderId} tr={props.tr} />
        </Show>

        <Show when={flow.notice()}>
          <div class={`text-caption leading-normal ${flow.noticeTone() === 'error' ? 'text-fail' : flow.noticeTone() === 'success' ? 'text-ok' : 'text-muted'}`} role={flow.noticeTone() === 'error' ? 'alert' : 'status'}>
            {flow.notice()}
          </div>
        </Show>
      </div>
    </section>
  );
}
