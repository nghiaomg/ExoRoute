<script lang="ts">
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import type { GatewayCombo } from '../../lib/types';
  import type { Translate } from '../../lib/format';

  const MAX_VISIBLE_COMBOS = 30;

  let {
    combos,
    selectedComboId,
    targetKey,
    hideLabel = false,
    tr,
    onComboChange,
  }: {
    
    combos: GatewayCombo[];
    selectedComboId: string;
    targetKey: number;
    
    hideLabel?: boolean;
    tr: Translate;
    onComboChange: (targetKey: number, comboId: string) => void;
  } = $props();

  let searchQuery = $state('');

  const normalizedQuery = $derived(searchQuery.trim().toLocaleLowerCase());
  const matchingCombos = $derived(combos.filter((combo) =>
    !normalizedQuery
    || combo.name.toLocaleLowerCase().includes(normalizedQuery)
    || combo.id.toLocaleLowerCase().includes(normalizedQuery)));
  const pickerItems = $derived(matchingCombos.slice(0, MAX_VISIBLE_COMBOS).map((combo) => ({
    label: combo.name,
    value: combo.id,
    keywords: combo.id,
  })));

  function handleSearch(query: string): void {
    searchQuery = query;
  }

  function handleValueChange(comboId: string): void {
    if (comboId) onComboChange(targetKey, comboId);
  }
</script>

<div class="combo-reference-picker combo-picker">
  <SelectSearch
    items={pickerItems}
    value={selectedComboId}
   
   
   
   
   
    onSearch={handleSearch}
    onValueChange={handleValueChange}
  display={{ placeholder: tr('Search combos by name or ID'), label: hideLabel ? '' : tr('Combo target'), ariaLabel: tr('Combo target'), clearable: false, noOptionsText: tr('No matching combos') }} />
  {#if matchingCombos.length > MAX_VISIBLE_COMBOS}
    <p class="combo-picker-limit-hint">{tr('Showing the first {count} provider matches. Type to narrow results.', { count: MAX_VISIBLE_COMBOS })}</p>
  {/if}
</div>

