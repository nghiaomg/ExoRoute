import { Show } from 'solid-js';
import { Command, ExternalLink, LoaderCircle } from 'lucide-solid';
import { createCodexOAuthFlow, type CodexOAuthPanelSolidProps } from './CodexOAuthPanel.flow';
import CodexOAuthPanelCallbackDialog from './CodexOAuthPanelCallbackDialog';
import CodexOAuthPanelCliImport from './CodexOAuthPanelCliImport';

const buttonBase = 'shared-button button-control button-size-compact';

export default function CodexOAuthPanelSolid(props: CodexOAuthPanelSolidProps) {
  const flow = createCodexOAuthFlow(props);

  return (
    <section class="grid gap-2.5" data-adapter={props.getProviderAdapterId()}>
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <div><h3 class="m-0 text-sm font-semibold text-ink">{props.tr('{provider} account', { provider: props.getProviderName() })}</h3></div>
        <div class="flex flex-wrap items-center gap-2">
          <button class={`${buttonBase} primary-button`} type="button" disabled={flow.isPending() || !props.getProviderId()} onClick={() => void flow.connect()}>
            <Show when={flow.isPending()} fallback={<><Command size={14} />{props.tr('Connect account')}</>}>
              <LoaderCircle size={13} class="spin" />{props.tr('Waiting for authorization…')}
            </Show>
          </button>
          <Show when={flow.isPending() && flow.flowId()}>
            <button class={`${buttonBase} secondary-button`} type="button" onClick={() => flow.openCallbackDialog()}>{props.tr('Paste callback URL or authorization code')}</button>
            <Show when={flow.authorizationUrl()}>
              <a class="inline-flex items-center gap-1.5 text-caption text-muted underline-offset-2 hover:underline" href={flow.authorizationUrl()} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={13} />{props.tr('Open authorization page')}
              </a>
            </Show>
          </Show>
        </div>
      </div>

      <Show when={flow.notice() && flow.noticeTone() !== 'success'}>
        <div class={`text-caption leading-normal ${flow.noticeTone() === 'error' ? 'text-fail' : 'text-muted'}`} role={flow.noticeTone() === 'error' ? 'alert' : 'status'}>{flow.notice()}</div>
      </Show>

      <Show when={flow.isAntigravityProvider()}>
        <CodexOAuthPanelCliImport flow={flow} tr={props.tr} />
      </Show>

      <CodexOAuthPanelCallbackDialog flow={flow} tr={props.tr} />
    </section>
  );
}
