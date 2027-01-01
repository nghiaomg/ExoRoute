import SelectOptions from '../../../components/ui/SelectOptions';
import { Show } from 'solid-js';
import { ChevronDown } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import type { ProviderThinkingMode } from '../../../lib/types';
import { providerConfigControl } from './provider-dialog.classes';

interface ProviderThinkingFieldSolidProps {
  mode: ProviderThinkingMode;
  overrideText: string;
  saving: boolean;
  tr: Translate;
  onModeChange: (mode: ProviderThinkingMode) => void;
  onOverrideTextChange: (text: string) => void;
}

export default function ProviderThinkingFieldSolid(props: ProviderThinkingFieldSolidProps) {
  return (
    <section class="grid gap-2">
      <div class="grid gap-1.5">
        <span class="text-xs font-semibold text-ink">{props.tr('Thinking block handling')}</span>
        <div class="relative flex w-full items-center">
          <SelectOptions id="provider-thinking-mode" class="w-full" display={{ ariaLabel: props.tr('Thinking block handling'), disabled: props.saving }} value={props.mode} items={[{ value: 'preserve', label: props.tr('Preserve original') }, { value: 'override', label: props.tr('Override with custom text') }, { value: 'remove', label: props.tr('Remove thinking blocks') }]} onValueChange={(next) => props.onModeChange(next as ProviderThinkingMode)} />
          <ChevronDown size={14} class="pointer-events-none absolute end-2.5 text-muted" aria-hidden="true" />
        </div>
      </div>
      <Show when={props.mode === 'override'}>
        <label class="grid gap-1 text-caption font-semibold text-ink" for="provider-thinking-override">{props.tr('Replacement text')}
          <textarea id="provider-thinking-override" class={`${providerConfigControl} min-h-13 resize-y`} value={props.overrideText} maxlength="4096" rows="2" disabled={props.saving} placeholder={props.tr('Replacement text')} onInput={(event) => props.onOverrideTextChange(event.currentTarget.value)} />
        </label>
      </Show>
    </section>
  );
}
