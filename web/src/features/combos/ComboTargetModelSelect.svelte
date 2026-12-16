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

<style>
  /* Keep the compact combo-row face of the former Ark combobox input while
     rendering through the shared SelectSearch control. */
  .combo-picker :global(input),
  .combo-picker :global(button[aria-haspopup='listbox']) {
    height: 32px;
    min-height: 32px;
    padding-top: 0;
    padding-bottom: 0;
    padding-inline-start: 10px;
    padding-inline-end: 32px;
    border-radius: 7px;
    font-size: 12px;
  }
</style>
