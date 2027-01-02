import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { Check, Copy, ExternalLink, LoaderCircle, X } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import { modalLayer } from '../../../lib/ui/modal-layer';
import type { CodexOAuthFlow } from './CodexOAuthPanel.flow';

interface CodexOAuthPanelCallbackDialogProps {
  flow: CodexOAuthFlow;
  tr: Translate;
}

const buttonBase = 'inline-flex items-center justify-center gap-[7px] min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';
const iconButton = 'inline-grid place-items-center justify-center gap-[7px] min-h-(--control-height) px-2.5 py-0 rounded-control border border-transparent bg-transparent text-ink text-[12px] font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';
const callbackTextareaClass = 'w-full resize-y';

export default function CodexOAuthPanelCallbackDialog(props: CodexOAuthPanelCallbackDialogProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: props.flow.callbackDialogOpen(), handleDismiss: false, appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
  });

  onCleanup(() => layer?.destroy());

  function handleDialogClick(event: MouseEvent): void {
    if (event.target === dialog() && !props.flow.callbackSubmitting()) props.flow.closeCallbackDialog();
  }

  function handleDialogCancel(event: Event): void {
    event.preventDefault();
    props.flow.closeCallbackDialog();
  }

  return (
    <dialog
      ref={setDialog}
      role="dialog"
      class="modal modal--drawer open:inset-0 open:h-dvh open:max-h-dvh open:w-screen open:max-w-none open:rounded-none open:border-0 open:bg-transparent open:[box-shadow:none] open:flex open:items-stretch open:justify-end open:overflow-hidden max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-dvh! max-[720px]:max-h-dvh! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!"
      aria-labelledby="provider-oauth-dialog-title"
      data-drawer="true"
      data-prevent-close={props.flow.callbackSubmitting() ? 'true' : undefined}
      onClose={() => props.flow.dismissCallbackDialog()}
      onClick={handleDialogClick}
      onCancel={handleDialogCancel}
    >
      <div class="modal-card drawer-card">
        <div class="sticky top-0 z-2 m-0 flex flex-none items-start justify-between gap-4 border-b border-rule bg-surface px-5 py-4">
          <div class="grid gap-1">
            <span class="eyebrow">{props.tr('{provider} sign-in', { provider: props.flow.providerName() })}</span>
            <h2 class="m-0 text-[17px] font-semibold text-ink" id="provider-oauth-dialog-title">{props.tr('Connect account')}</h2>
          </div>
          <button class={iconButton} type="button" aria-label={props.tr('Close dialog')} disabled={props.flow.callbackSubmitting()} onClick={() => props.flow.closeCallbackDialog()}><X size={14} /></button>
        </div>
        <div class="drawer-body">
          <form class="grid min-w-0 gap-3.5" onSubmit={(event) => void props.flow.submitCallback(event)}>
            <div class="grid gap-2" aria-label={props.tr('OAuth steps')}>
              <div class="grid gap-2 text-caption text-muted">
                <strong class="text-ink">{props.tr('Step 1: Open this URL in your browser')}</strong>
                <Show when={props.flow.authorizationUrl()} fallback={<div class="flex items-center gap-2"><LoaderCircle size={14} class="inline-block animate-[spin_900ms_linear_infinite]" /><span>{props.tr('Waiting for authorization…')}</span></div>}>
                  <div class="flex flex-wrap items-center gap-2">
                    <a class="inline-flex items-center gap-1.5 no-underline" href={props.flow.authorizationUrl()} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={13} /><span>{props.tr('Open authorization page')}</span>
                    </a>
                    <button class={buttonBase} type="button" onClick={() => void props.flow.copyAuthUrl()}>
                      <Show when={props.flow.authUrlCopied()} fallback={<><Copy size={13} /><span>{props.tr('Copy URL')}</span></>}><Check size={13} /><span>{props.tr('Copied!')}</span></Show>
                    </button>
                  </div>
                </Show>
              </div>
              <div class="grid gap-2 text-caption text-muted">
                <label class="grid gap-2" for="provider-oauth-callback-url">
                  <strong class="text-ink">{props.tr('Step 2: Paste callback URL or authorization code here')}</strong>
                  <div class="grid gap-1.5">
                    <span class="text-caption text-muted">{props.tr('OAuth callback URL')}:</span>
                    <code class="font-mono text-micro text-muted">http://localhost:1455/auth/callback?code=...</code>
                  </div>
                  <textarea
                    id="provider-oauth-callback-url"
                    class={callbackTextareaClass}
                    value={props.flow.callbackInput()}
                    rows="3"
                    maxLength={16384}
                    autocomplete="off"
                    autoCapitalize="off"
                    spellcheck={false}
                    required
                    disabled={props.flow.callbackSubmitting()}
                    placeholder={props.tr('Paste the callback URL or authorization code')}
                    onInput={(event) => props.flow.setCallbackInput(event.currentTarget.value)}
                  />
                </label>
              </div>
            </div>
            <Show when={props.flow.callbackError()}><div class="text-xs text-fail" role="alert">{props.flow.callbackError()}</div></Show>
            <div class="modal-actions">
              <button class={buttonBase} type="button" disabled={props.flow.callbackSubmitting()} onClick={() => props.flow.closeCallbackDialog()}>{props.tr('Cancel')}</button>
              <button class={buttonBase} type="submit" disabled={props.flow.callbackSubmitting() || !props.flow.callbackInput().trim()}>
                <Show when={props.flow.callbackSubmitting()} fallback={props.tr('Complete sign-in')}>
                  <LoaderCircle size={14} class="inline-block animate-[spin_900ms_linear_infinite]" />{props.tr('Completing sign-in…')}
                </Show>
              </button>
            </div>
          </form>
        </div>
      </div>
    </dialog>
  );
}
