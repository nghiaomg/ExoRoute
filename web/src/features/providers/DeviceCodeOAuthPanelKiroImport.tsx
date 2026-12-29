import { Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import type { DeviceCodeOAuthFlow } from './DeviceCodeOAuthPanel.flow';

interface DeviceCodeOAuthPanelKiroImportProps {
  flow: DeviceCodeOAuthFlow;
  getProviderId: () => string;
  tr: Translate;
}

const buttonBase = 'shared-button button-control button-size-compact inline-flex items-center gap-1.5';
const textareaClass = 'w-full resize-y';

export default function DeviceCodeOAuthPanelKiroImport(props: DeviceCodeOAuthPanelKiroImportProps) {
  return (
    <div class="grid gap-2 rounded-control border border-rule bg-surface-sunken px-3 py-2.5">
      <p class="m-0 text-caption leading-normal text-muted">{props.tr('Paste a Kiro IDE or social refresh token to connect without the device flow.')}</p>
      <textarea class={textareaClass} value={props.flow.kiroToken()} rows="3" placeholder={props.tr('Kiro refresh token')} disabled={props.flow.kiroImporting()} onInput={(event) => props.flow.setKiroToken(event.currentTarget.value)} />
      <button class={`${buttonBase} button-secondary secondary-button w-fit`} type="button" disabled={!props.flow.kiroToken().trim() || props.flow.kiroImporting() || !props.getProviderId()} onClick={() => void props.flow.importKiroToken()}>
        <Show when={props.flow.kiroImporting()}><LoaderCircle size={13} class="animate-spin" /></Show>{props.tr('Import token')}
      </button>
    </div>
  );
}
