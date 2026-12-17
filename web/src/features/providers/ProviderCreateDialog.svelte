<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle, Plus, X } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import FormField from '../../components/ui/FormField.svelte';
  import PasswordInput from '../../components/ui/PasswordInput.svelte';
  import Button from '../../components/ui/Button.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { labelAuthType, labelProtocol } from '../../lib/labels';
  import { type Translate } from '../../lib/format';
  import type { ProviderPreset } from '../../lib/types';
  import { createProviderCreateStore } from './provider-create.store.svelte';
  interface Props { open: boolean; presets: ProviderPreset[]; tr: Translate; onSaved: (id: string, adapterId: string) => void; onClose?: () => void }
  let { open = $bindable(false), presets = [], tr, onSaved, onClose = () => {} }: Props = $props();
  const REQUIRED_MARK = ' *';
  const keyPlaceholder = (index: number) => tr('API key {index}', { index: index + 1 });
  const store = createProviderCreateStore(() => tr, () => presets, () => open, (id, adapterId) => onSaved(id, adapterId), () => onClose());
  onMount(() => { store.mount(); });
  onDestroy(() => { store.dispose(); });
  $effect(() => { store.syncOpen(); });
</script>

<Dialog copy={{ title: tr(store.result ? 'Provider key tests' : 'Add a custom provider'), kicker: tr('EXOROUTE CONTROL PLANE'), closeLabel: tr('Close dialog') }}  bind:open actions={{ onClose }} variant='drawer' class="provider-create-dialog">
  {#if store.result}
    <div class="modal-form">
      <p class="form-help" role="status">{tr('Provider saved. One or more API key tests failed; those keys are still saved and can be managed below.')}</p>
      <div class="modal-actions"><Button class="page-action primary" type="button" onclick={() => (open = false)}>{tr('Done')}</Button></div>
    </div>
  {:else}
    <form class="modal-form provider-create-form" novalidate onsubmit={store.submit}>
      <div class="grid gap-3 sm:grid-cols-2">
        <FormField label={tr('Provider name') + REQUIRED_MARK} bind:value={store.name} errorText={store.fieldErrors.name} onValueChange={() => (store.fieldErrors = { ...store.fieldErrors, name: undefined })} input={{ placeholder: tr('e.g. OpenAI compatible'), required: true }} />
        <FormField label={tr('Model prefix')} bind:value={store.modelPrefix} input={{ placeholder: tr('Defaults to the provider ID'), maxlength: 64 }} />
        <FormField label={tr('Base URL') + REQUIRED_MARK} bind:value={store.baseUrl} errorText={store.fieldErrors.baseUrl} onValueChange={() => (store.fieldErrors = { ...store.fieldErrors, baseUrl: undefined })} input={{ type: 'url', placeholder: 'https://api.example.com/v1', required: true }} />
        <FormField label={tr('Logo image URL')} bind:value={store.logoUrl} input={{ type: 'url', placeholder: 'https://example.com/logo.png' }} />
        <SelectOptions bind:value={store.protocol} items={store.protocols.map((p) => ({ label: labelProtocol(p, tr), value: p }))} display={{ label: tr('Preferred protocol'), ariaLabel: tr('Preferred protocol') }} />
        {#if store.keyDrafts.some((key) => key.trim())}
          <SelectOptions bind:value={store.authType} items={store.authTypes.map((type) => ({ label: labelAuthType(type, tr), value: type }))} display={{ label: tr('Authentication'), ariaLabel: tr('Authentication') }} />
          {#if store.authType === 'header'}<FormField label={tr('Header name')} bind:value={store.authHeader} input={{ placeholder: 'x-api-key', required: true }} />{/if}
        {/if}
      </div>
      <div class="grid gap-2">
        <div class="flex items-center justify-between gap-2"><span class="form-section-label provider-section-label">{tr('API keys')} <span>{tr('Each key is tested before it is saved')}</span></span><Button class="secondary-button compact provider-create-secondary-action" type="button" onclick={() => (store.keyDrafts = [...store.keyDrafts, ''])}><Plus size={13} />{tr('Add another key')}</Button></div>
        {#each store.keyDrafts as key, index (index)}
          <div class="provider-key-input-row"><PasswordInput class="provider-key-input" bind:value={store.keyDrafts[index]} ariaLabel={tr('API key {index}', { index: index + 1 })} visibilityToggleLabel={tr('Toggle API key visibility')} input={{ placeholder: keyPlaceholder(index), autocomplete: 'new-password' }} />{#if store.keyDrafts.length > 1}<Button class="row-icon danger-hover" type="button" aria-label={tr('Remove key field')} title={tr('Remove key field')} onclick={() => (store.keyDrafts = store.keyDrafts.filter((_, i) => i !== index))}><X size={15} /></Button>{/if}</div>
        {/each}
        <p class="form-help key-test-help">{tr('Keys are tested while saving. A failed test shows a warning, but the provider and key are still saved.')}</p>
      </div>
      <div class="grid gap-2">
        <div class="flex items-center justify-between gap-2"><span class="form-section-label provider-section-label">{tr('Custom headers')}</span><Button class="secondary-button compact provider-create-secondary-action" type="button" onclick={() => (store.headerDrafts = [...store.headerDrafts, { name: '', value: '' }])}><Plus size={13} />{tr('Add header')}</Button></div>
        {#each store.headerDrafts as header, index (index)}
          <div class="flex items-center gap-2"><Input value={header.name} aria-label={tr('Header name')} placeholder={tr('Header name')} maxlength={128} oninput={(e) => (store.headerDrafts[index] = { ...header, name: e.currentTarget.value })} /><Input value={header.value} aria-label={tr('Header value')} placeholder={tr('Header value')} maxlength={4096} oninput={(e) => (store.headerDrafts[index] = { ...header, value: e.currentTarget.value })} /><Button class="row-icon danger-hover" type="button" aria-label={tr('Remove header')} title={tr('Remove header')} onclick={() => (store.headerDrafts = store.headerDrafts.filter((_, i) => i !== index))}><X size={15} /></Button></div>
        {/each}
      </div>
      {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}</div>{/if}
      <div class="modal-actions"><Button class="page-action" type="button" onclick={() => (open = false)}>{tr('Cancel')}</Button><Button class="page-action primary" type="submit" disabled={store.saving}>{#if store.saving}<LoaderCircle size={15} class="spin" />{:else}<Plus size={15} />{/if}{tr('Add provider')}</Button></div>
    </form>
  {/if}
</Dialog>

<style>
  /* Modal-local corrections: single clean form grid with full-width controls. */
  .provider-create-form .provider-key-input-row {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
  }
  .provider-create-form :global(.provider-key-input) {
    flex: 1 1 auto;
    min-width: 0;
  }
  /* The inner eye toggle must not inherit the modal button border rules. */
  .provider-create-form .provider-key-input-row :global(.provider-key-input) :global(button) {
    border: 0;
    background: transparent;
    box-shadow: none;
  }

  :global(.provider-create-secondary-action) {
    height: var(--control-height-compact);
    min-height: var(--control-height-compact);
    padding: 0 8px;
    font-size: var(--text-sm);
  }

  .provider-create-form :global(input),
  .provider-create-form :global(select) {
    height: 36px;
    font-size: var(--text-sm);
    border-radius: var(--radius-md, 8px);
  }
  .provider-create-form .key-test-help {
    margin: 0;
    text-align: left;
    text-justify: none;
    line-height: 1.5;
  }
  .provider-create-form .provider-section-label {
    color: var(--ink);
  }
</style>
