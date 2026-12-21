<script lang="ts">
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import { onDestroy } from 'svelte';
  import type { Translate } from '../../lib/format';
  import { createComboModelPickerStore } from './combo-model-picker.store.svelte';

  let {
    providerId,
    value = $bindable(''),
    disabledPlaceholder = '',
    tr,
    onChange,
  }: {
    providerId: string;
    value?: string;
    disabledPlaceholder?: string;
    tr: Translate;
    onChange: (model: string) => void;
  } = $props();

  const store = createComboModelPickerStore(() => tr, {
    getProviderId: () => providerId,
    getValue: () => value,
    isEnabled: () => true,
    onSelect: (model) => onChange(model),
  });
  onDestroy(() => store.dispose());
</script>

<div class="combo-model-field target-model-field combo-picker" onfocusin={store.handleFocusIn} onfocusout={store.handleFocusOut}>
  <SelectSearch
    items={store.pickerItems}
    {value}
   
   
   
   
   
    onSearch={store.handleSearch}
    onValueChange={store.handleValueChange}
  display={{ placeholder: providerId ? tr('Search saved models') : (disabledPlaceholder || tr('Choose a provider first.')), disabled: !providerId, ariaLabel: tr('Target model'), clearable: false, noOptionsText: store.noOptionsText }} />
</div>

