import { createSignal, Show } from 'solid-js';
import type { ComboProviderOption, GatewayCombo } from '../../lib/types';
import type { Translate } from '../../lib/format';
import ComboSelectSolid, { type ComboSelectItem } from './ComboSelectSolid';

const MAX_VISIBLE_TARGETS = 40;
const PROVIDER_PREFIX = 'provider:';
const COMBO_PREFIX = 'combo:';

export interface ComboTargetSelection {
  kind: '' | 'provider' | 'combo';
  providerId: string;
  comboId: string;
  targetKey: number;
}

interface ComboTargetSelectSolidProps {
  providers: ComboProviderOption[];
  combos: GatewayCombo[];
  selection: ComboTargetSelection;
  tr: Translate;
  onTargetChange: (targetKey: number, kind: 'provider' | 'combo', providerId: string, comboId: string) => void;
}

export default function ComboTargetSelectSolid(props: ComboTargetSelectSolidProps) {
  const [searchQuery, setSearchQuery] = createSignal('');
  const normalizedQuery = () => searchQuery().trim().toLocaleLowerCase();
  const providerItems = () => props.providers
    .filter((provider) => provider.enabled)
    .map((provider) => ({ label: provider.name, value: `${PROVIDER_PREFIX}${provider.id}`, keywords: provider.id }));
  const disabledSelected = () => props.selection.kind === 'provider' && props.selection.providerId
    && props.providers.some((provider) => provider.id === props.selection.providerId && !provider.enabled)
    ? [{
        label: `${props.providers.find((provider) => provider.id === props.selection.providerId)?.name ?? props.selection.providerId} (${props.tr('disabled')})`,
        value: `${PROVIDER_PREFIX}${props.selection.providerId}`,
        keywords: props.selection.providerId,
      }]
    : [];
  const comboItems = () => props.combos.map((combo) => ({ label: combo.name, value: `${COMBO_PREFIX}${combo.id}`, keywords: combo.id, hint: props.tr('combo') }));
  const allItems = () => [...providerItems(), ...disabledSelected(), ...comboItems()];
  const matchingItems = () => allItems().filter((item) => !normalizedQuery()
    || item.label.toLocaleLowerCase().includes(normalizedQuery())
    || (item.keywords ?? '').toLocaleLowerCase().includes(normalizedQuery()));
  const pickerItems = () => matchingItems().slice(0, MAX_VISIBLE_TARGETS);
  const selectedValue = () => props.selection.kind === 'combo' && props.selection.comboId
    ? `${COMBO_PREFIX}${props.selection.comboId}`
    : props.selection.kind === 'provider' && props.selection.providerId
      ? `${PROVIDER_PREFIX}${props.selection.providerId}`
      : '';

  function handleValueChange(value: string): void {
    if (value.startsWith(COMBO_PREFIX)) props.onTargetChange(props.selection.targetKey, 'combo', '', value.slice(COMBO_PREFIX.length));
    else if (value.startsWith(PROVIDER_PREFIX)) props.onTargetChange(props.selection.targetKey, 'provider', value.slice(PROVIDER_PREFIX.length), '');
  }

  return <div class="combo-target-select combo-picker">
    <ComboSelectSolid
      items={pickerItems}
      value={selectedValue}
      onSearch={setSearchQuery}
      onValueChange={handleValueChange}
      display={() => ({ placeholder: props.tr('Search providers and combos'), ariaLabel: props.tr('Search providers and combos'), clearable: false, noOptionsText: props.tr('No matching providers or combos') })}
    />
    <Show when={matchingItems().length > MAX_VISIBLE_TARGETS}>
      <p class="combo-picker-limit-hint mt-1 m-0 text-[11px] text-ink-2">{props.tr('Showing the first {count} provider matches. Type to narrow results.', { count: MAX_VISIBLE_TARGETS })}</p>
    </Show>
  </div>;
}
