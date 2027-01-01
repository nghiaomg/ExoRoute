import { Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import type { DeviceCodeOAuthFlow } from './DeviceCodeOAuthPanel.flow';

interface DeviceCodeOAuthPanelKiroImportProps {
  flow: DeviceCodeOAuthFlow;
  getProviderId: () => string;
  tr: Translate;
}

const buttonBase = 'inline-flex items-center justify-center gap-1.5 min-h-7 px-2 py-0 rounded-control border border-transparent bg-transparent text-ink text-caption font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:flex-none';
const textareaClass = 'w-full resize-y';

export default function DeviceCodeOAuthPanelKiroImport(props: DeviceCodeOAuthPanelKiroImportProps) {
  return (
    <div class="grid gap-2 rounded-control border border-rule bg-surface-sunken px-3 py-2.5">
      <p class="m-0 text-caption leading-normal text-muted">{props.tr('Paste a Kiro IDE or social refresh token to connect without the device flow.')}</p>
      <textarea class={textareaClass} value={props.flow.kiroToken()} rows="3" placeholder={props.tr('Kiro refresh token')} disabled={props.flow.kiroImporting()} onInput={(event) => props.flow.setKiroToken(event.currentTarget.value)} />
      <button class={`${buttonBase} w-fit`} type="button" disabled={!props.flow.kiroToken().trim() || props.flow.kiroImporting() || !props.getProviderId()} onClick={() => void props.flow.importKiroToken()}>
        <Show when={props.flow.kiroImporting()}><LoaderCircle size={13} class="animate-spin" /></Show>{props.tr('Import token')}
      </button>
    </div>
  );
}
