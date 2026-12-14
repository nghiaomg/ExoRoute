<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import { onDestroy } from 'svelte';
  import { LoaderCircle } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import type { ComboTargetDraft } from './combo.types';
  import { createComboModelPickerStore } from './combo-model-picker.store.svelte';

  export interface ComboModelPickerActions {
    onModelChange: (targetKey: number, model: string) => void;
    onActivate: (targetKey: number) => void;
    onDeactivate: (targetKey: number) => void;
    onOpenProviders: () => void;
  }

  let { target, active, tr, actions }: {
    target: ComboTargetDraft;
    active: boolean;
    tr: Translate;
    actions: ComboModelPickerActions;
  } = $props();

  const onModelChange = $derived(actions.onModelChange);
  const onActivate = $derived(actions.onActivate);
  const onDeactivate = $derived(actions.onDeactivate);
  const onOpenProviders = $derived(actions.onOpenProviders);

  const store = createComboModelPickerStore(() => tr, {
    getProviderId: () => target.providerId,
    getValue: () => target.model,
    isEnabled: () => active,
    onSelect: (model) => onModelChange(target.key, model),
    onActivate: () => onActivate(target.key),
    onDeactivate: () => onDeactivate(target.key),
    autoSelectSingle: true,
  });
  onDestroy(() => store.dispose());
</script>

<div class="combo-model-field combo-picker" onfocusin={store.handleFocusIn} onfocusout={store.handleFocusOut}>
  <SelectSearch
    items={store.pickerItems}
    value={target.model}
   
   
   
   
   
   
    onSearch={store.handleSearch}
    onValueChange={store.handleValueChange}
  display={{ placeholder: tr(target.providerId ? 'Search saved store.models' : 'Choose a provider first.'), label: tr('Upstream model'), disabled: !target.providerId, ariaLabel: tr('Search saved models'), clearable: false, noOptionsText: store.noOptionsText }} />

  {#if target.providerId && (store.pickerState === 'loading' || store.pickerState === 'empty' || store.pickerState === 'error')}
    <div class="target-catalog-status" aria-live="polite">
      {#if store.pickerState === 'loading'}<LoaderCircle size={13} class="spin" /><span>{tr('Loading saved models…')}</span>
      {:else if store.pickerState === 'empty' && store.searchQuery}<span>{tr('No matching saved models.')}</span>
      {:else if store.pickerState === 'empty'}<span>{tr('No saved models for this provider. Import its model list first.')}</span><Button type="button" class="catalog-action" onclick={onOpenProviders}>{tr('Open providers')}</Button>
      {:else if store.pickerState === 'error'}<span class="catalog-store.error-text">{store.error}</span><Button type="button" class="catalog-action" onclick={store.retry}>{tr('Retry loading models')}</Button>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* Keep the compact combo-row face of the former Ark combobox input while
     rendering through the shared SelectSearch control. */
  .combo-picker :global(input),
  .combo-picker :global(button[aria-haspopup='listbox']) {
    height: 35px;
    min-height: 35px;
    padding-top: 0;
    padding-bottom: 0;
    padding-right: 32px;
    border-radius: 7px;
    font-size: 12.5px;
  }
</style>
