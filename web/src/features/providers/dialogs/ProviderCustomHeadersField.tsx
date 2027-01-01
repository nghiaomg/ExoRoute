import { For, Show } from 'solid-js';
import { Plus, X } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import { providerButtonSecondaryCompact, providerConfigControl, providerConfigSection, providerIconButton } from './provider-dialog.classes';

export interface HeaderDraft { name: string; value: string; existing: boolean }

interface ProviderCustomHeadersFieldSolidProps {
  headers: HeaderDraft[];
  saving: boolean;
  tr: Translate;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, field: 'name' | 'value', value: string) => void;
}

export default function ProviderCustomHeadersFieldSolid(props: ProviderCustomHeadersFieldSolidProps) {
  return (
    <div class={providerConfigSection}>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs text-muted"><span class="font-semibold text-ink">{props.tr('Custom headers')}</span> <span>{props.tr('Sent to the provider with every request')}</span></div>
        <button class={providerButtonSecondaryCompact} type="button" disabled={props.saving} onClick={() => props.onAdd()}><Plus size={13} />{props.tr('Add header')}</button>
      </div>
      <Show when={props.headers.length > 0}>
        <div class="grid max-h-55 gap-1.5 overflow-y-auto">
          <For each={props.headers}>{(header, index) => <div class="grid items-center gap-1.5 min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
            <input class={providerConfigControl} type="text" value={header.name} aria-label={props.tr('Header name')} placeholder="x-api-key" maxlength="128" readonly={header.existing} disabled={props.saving} onInput={(event) => props.onUpdate(index(), 'name', event.currentTarget.value)} />
            <input class={providerConfigControl} type="text" value={header.value} aria-label={props.tr('Header value')} placeholder={props.tr(header.existing ? 'Leave blank to keep the current value' : 'Header value')} maxlength="4096" disabled={props.saving} onInput={(event) => props.onUpdate(index(), 'value', event.currentTarget.value)} />
            <button class={providerIconButton} type="button" disabled={props.saving} aria-label={props.tr('Remove header')} title={props.tr('Remove header')} onClick={() => props.onRemove(index())}><X size={15} /></button>
          </div>}</For>
        </div>
      </Show>
      <p class="m-0 text-xs leading-normal text-muted">{props.tr('Existing values stay encrypted; enter a new value to replace one.')}</p>
    </div>
  );
}
