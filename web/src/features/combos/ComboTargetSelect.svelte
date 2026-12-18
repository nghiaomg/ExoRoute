<script lang="ts">
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import type { ComboProviderOption, GatewayCombo } from '../../lib/types';
  import type { Translate } from '../../lib/format';

  const MAX_VISIBLE_TARGETS = 40;

  export interface ComboTargetSelection {
    kind: '' | 'provider' | 'combo';
    providerId: string;
    comboId: string;
    targetKey: number;
  }

  export interface ComboTargetActions {
    onTargetChange: (targetKey: number, kind: 'provider' | 'combo', providerId: string, comboId: string) => void;
  }

  let {
    providers,
    combos,
    selection,
    tr,
    actions,
  }: {
    providers: ComboProviderOption[];
    
    combos: GatewayCombo[];
    selection: ComboTargetSelection;
    tr: Translate;
    actions: ComboTargetActions;
  } = $props();

  const onTargetChange = $derived(actions.onTargetChange);
  const kind = $derived(selection.kind);
  const providerId = $derived(selection.providerId);
  const comboId = $derived(selection.comboId);
  const targetKey = $derived(selection.targetKey);

  let searchQuery = $state('');

  interface TargetItem {
    label: string;
    value: string;
    keywords?: string;
    hint?: string;
  }

  const PROVIDER_PREFIX = 'provider:';
  const COMBO_PREFIX = 'combo:';

  const normalizedQuery = $derived(searchQuery.trim().toLocaleLowerCase());
  const providerItems = $derived(providers
    .filter((provider) => provider.enabled)
    .map((provider) => ({
      label: provider.name,
      value: `${PROVIDER_PREFIX}${provider.id}`,
      keywords: provider.id,
    })));

  const disabledSelectedItem = $derived(kind === 'provider' && providerId && providers.some((provider) => provider.id === providerId && !provider.enabled)
    ? [{
        label: `${providers.find((provider) => provider.id === providerId)?.name ?? providerId} (${tr('disabled')})`,
        value: `${PROVIDER_PREFIX}${providerId}`,
        keywords: providerId,
      }]
    : []);
  const comboItems = $derived(combos.map((combo) => ({
    label: combo.name,
    value: `${COMBO_PREFIX}${combo.id}`,
    keywords: combo.id,
    hint: tr('combo'),
  })));
  const allItems = $derived([...providerItems, ...disabledSelectedItem, ...comboItems]);
  const matchingItems = $derived(allItems.filter((item) =>
    !normalizedQuery
    || item.label.toLocaleLowerCase().includes(normalizedQuery)
    || (item.keywords ?? '').toLocaleLowerCase().includes(normalizedQuery)));
  const pickerItems = $derived(matchingItems.slice(0, MAX_VISIBLE_TARGETS));
  const selectedValue = $derived(kind === 'combo' && comboId
    ? `${COMBO_PREFIX}${comboId}`
    : kind === 'provider' && providerId
      ? `${PROVIDER_PREFIX}${providerId}`
      : '');

  function handleSearch(query: string): void {
    searchQuery = query;
  }

  function handleValueChange(value: string): void {
    if (value.startsWith(COMBO_PREFIX)) {
      onTargetChange(targetKey, 'combo', '', value.slice(COMBO_PREFIX.length));
    } else if (value.startsWith(PROVIDER_PREFIX)) {
      onTargetChange(targetKey, 'provider', value.slice(PROVIDER_PREFIX.length), '');
    }
  }
</script>

<div class="combo-target-select combo-picker">
  <SelectSearch
    items={pickerItems}
    value={selectedValue}
   
   
   
   
    onSearch={handleSearch}
    onValueChange={handleValueChange}
  display={{ placeholder: tr('Search providers and combos'), ariaLabel: tr('Search providers and combos'), clearable: false, noOptionsText: tr('No matching providers or combos') }} />
  {#if matchingItems.length > MAX_VISIBLE_TARGETS}
    <p class="combo-picker-limit-hint">{tr('Showing the first {count} provider matches. Type to narrow results.', { count: MAX_VISIBLE_TARGETS })}</p>
  {/if}
</div>

