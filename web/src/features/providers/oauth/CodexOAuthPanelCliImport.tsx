import { Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import type { CodexOAuthFlow } from './CodexOAuthPanel.flow';

interface CodexOAuthPanelCliImportProps {
  flow: CodexOAuthFlow;
  tr: Translate;
}

const buttonBase = 'inline-flex items-center justify-center gap-[7px] min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';
const textareaClass = 'w-full resize-y';

export default function CodexOAuthPanelCliImport(props: CodexOAuthPanelCliImportProps) {
  return (
    <div class="grid gap-2 rounded-control border border-rule bg-surface-sunken px-3 py-2.5">
      <button class={`${buttonBase} w-fit`} type="button" aria-expanded={props.flow.cliImportOpen()} onClick={() => props.flow.toggleCliImport()}>{props.tr('Import Antigravity CLI login')}</button>
      <Show when={props.flow.cliImportOpen()}>
        <p class="m-0 text-caption leading-normal text-muted">{props.tr('Paste the agy token file JSON, or auto-detect a local CLI login on this machine.')}</p>
        <textarea class={textareaClass} value={props.flow.cliImportContent()} rows="4" maxLength={262144} autocomplete="off" autoCapitalize="off" spellcheck={false} disabled={props.flow.cliImportBusy()} placeholder={'{"token":{"access_token":"…","refresh_token":"…","expiry":"…"}}'} onInput={(event) => props.flow.setCliImportContent(event.currentTarget.value)} />
        <div class="flex flex-wrap items-center gap-2 text-caption text-muted">
          <button class={buttonBase} type="button" disabled={props.flow.cliImportBusy() || !props.flow.cliImportContent().trim()} onClick={() => void props.flow.importCliLogin(false)}>
            <Show when={props.flow.cliImportBusy()}><LoaderCircle size={13} class="inline-block animate-[spin_900ms_linear_infinite]" /></Show>{props.tr('Import CLI login')}
          </button>
          <button class={buttonBase} type="button" disabled={props.flow.cliImportBusy()} onClick={() => void props.flow.importCliLogin(true)}>{props.tr('Auto-detect local login')}</button>
        </div>
        <Show when={props.flow.cliImportError()}><div class="text-xs text-fail" role="alert">{props.flow.cliImportError()}</div></Show>
      </Show>
    </div>
  );
}
