import { Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import type { CodexOAuthFlow } from './CodexOAuthPanel.flow';

interface CodexOAuthPanelCliImportProps {
  flow: CodexOAuthFlow;
  tr: Translate;
}

const buttonBase = 'shared-button button-control button-size-compact';
const textareaClass = 'w-full resize-y';

export default function CodexOAuthPanelCliImport(props: CodexOAuthPanelCliImportProps) {
  return (
    <div class="grid gap-2 rounded-control border border-rule bg-surface-sunken px-3 py-2.5">
      <button class={`${buttonBase} secondary-button w-fit`} type="button" aria-expanded={props.flow.cliImportOpen()} onClick={() => props.flow.toggleCliImport()}>{props.tr('Import Antigravity CLI login')}</button>
      <Show when={props.flow.cliImportOpen()}>
        <p class="m-0 text-caption leading-normal text-muted">{props.tr('Paste the agy token file JSON, or auto-detect a local CLI login on this machine.')}</p>
        <textarea class={textareaClass} value={props.flow.cliImportContent()} rows="4" maxLength={262144} autocomplete="off" autoCapitalize="off" spellcheck={false} disabled={props.flow.cliImportBusy()} placeholder={'{"token":{"access_token":"…","refresh_token":"…","expiry":"…"}}'} onInput={(event) => props.flow.setCliImportContent(event.currentTarget.value)} />
        <div class="flex flex-wrap items-center gap-2 text-caption text-muted">
          <button class={`${buttonBase} secondary-button`} type="button" disabled={props.flow.cliImportBusy() || !props.flow.cliImportContent().trim()} onClick={() => void props.flow.importCliLogin(false)}>
            <Show when={props.flow.cliImportBusy()}><LoaderCircle size={13} class="spin" /></Show>{props.tr('Import CLI login')}
          </button>
          <button class={`${buttonBase} secondary-button`} type="button" disabled={props.flow.cliImportBusy()} onClick={() => void props.flow.importCliLogin(true)}>{props.tr('Auto-detect local login')}</button>
        </div>
        <Show when={props.flow.cliImportError()}><div class="text-xs text-fail" role="alert">{props.flow.cliImportError()}</div></Show>
      </Show>
    </div>
  );
}
