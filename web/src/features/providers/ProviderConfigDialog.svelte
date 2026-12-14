<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Button from "../../components/ui/Button.svelte";
  import { Check, LoaderCircle, Plus, X } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import FormField from '../../components/ui/FormField.svelte';
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import Input from '../../components/ui/Input.svelte';
  import { type Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import ProviderKeyStrategy from './ProviderKeyStrategy.svelte';
  import ProviderThinkingSettings from './ProviderThinkingSettings.svelte';
  import { createProviderConfigStore } from './provider-config.store.svelte';

  interface Props { open?: boolean; provider?: Provider | null; tr: Translate; onClose?: () => void; onProviderUpdated?: (provider: Provider) => void }
  let { open = $bindable(false), provider = null, tr, onClose = () => {}, onProviderUpdated = () => {} }: Props = $props();
  const store = createProviderConfigStore(() => tr, () => provider, () => open, (updated) => onProviderUpdated(updated));
  onMount(() => { store.mount(); });
  onDestroy(() => { store.dispose(); });
  $effect(() => { store.syncProvider(); store.syncProxyOptions(); });
</script>

<Dialog copy={{ title: tr('Provider Configurations'), kicker: provider?.name ?? tr('Provider details'), closeLabel: tr('Close dialog') }} 
  bind:open
  variant='wide'
 
 
 
  preventClose={store.saving}
  actions={{ onClose: onClose }}
>
  {#if provider}
    <form class="modal-form" onsubmit={store.saveAll}>
      <div class="detail-form-section">
        <div>
          <FormField
            label={tr('Base URL')}
            bind:value={store.baseUrlDraft}
  input={{ type: "url", required: true, disabled: store.saving, placeholder: "https://api.example.com/v1" }}
          />
        </div>
      </div>

      <ProviderThinkingSettings
        bind:mode={store.thinkingModeDraft}
        bind:overrideText={store.thinkingOverrideDraft}
        disabled={store.saving}
        {tr}
      />

      <ProviderKeyStrategy
        bind:strategy={store.keyStrategyDraft}
        disabled={store.saving}
        {tr}
      />

      <div class="detail-form-section">
        <div>
          <FormField
            label={tr('Model prefix')}
            bind:value={store.modelPrefixDraft}
  input={{ maxlength: 64, disabled: store.saving, placeholder: tr('Defaults to the provider ID')}}
          />
        </div>
      </div>

      <div class="detail-form-section">
        <div>
          <label class="field">
            <span class="text-xs font-semibold text-ink">{tr('Egress proxy')}</span>
            <SelectSearch
              items={store.proxyOptions.map((option) => ({ label: option.name, value: option.id, keywords: option.id, hint: option.enabled ? undefined : tr('disabled') }))}
              value={store.proxyIdDraft ?? ''}
             
             
             
             
             
              onSearch={(search) => { void store.loadProxyOptions(search); }}
              onValueChange={(value) => store.proxyIdDraft = value || null}
            display={{ placeholder: tr('Search proxy groups'), disabled: store.saving || store.proxyLoadFailed, clearable: true, clearLabel: tr('Clear selection'), noOptionsText: tr(store.proxyOptionsLoading ? 'Loading…' : 'No proxy groups found') }} />
          </label>
          {#if store.proxyOptionsCursor && !store.proxyOptionsQuery}
            <Button class="secondary-button compact" type="button" disabled={store.proxyOptionsLoading} onclick={() => { void store.loadProxyOptions('', true); }}>{tr(store.proxyOptionsLoading ? 'Loading…' : 'Load more')}</Button>
          {/if}
          {#if provider.proxy_id && !store.proxyOptions.some((option) => option.id === provider?.proxy_id)}
            <p class="form-help">{tr('The current proxy is not in this result page; clear or search for it before changing the binding.')}</p>
          {/if}
          {#if store.proxyLoadFailed}<p class="form-error" role="alert">{tr('Could not load proxy options. Check the Proxies page and try again.')}</p>{/if}
        </div>
      </div>

      <div class="detail-form-section">
        <div>
          <FormField
            label={tr('Logo image URL')}
            bind:value={store.logoDraft}
  input={{ type: "url", disabled: store.saving, placeholder: "https://example.com/logo.png" }}
          />
        </div>
      </div>

      <div class="detail-form-section">
        <div class="provider-key-drafts-header">
          <div class="form-section-label">
            {tr('Custom headers')} <span>{tr('Sent to the provider with every request')}</span>
          </div>
          <Button
            type="button"
            class="secondary-button compact"
            disabled={store.saving}
            onclick={store.addCustomHeader}
          >
            <Plus size={13} />
            {tr('Add header')}
          </Button>
        </div>
        {#if store.customHeaderDrafts.length}
          <div class="provider-custom-headers-scroll">
            {#each store.customHeaderDrafts as header, index (index)}
              <div class="provider-custom-header-row">
                <Input
                  value={header.name}
                  aria-label={tr('Header name')}
                  placeholder="x-test"
                  maxlength={128}
                  readonly={header.existing}
                  disabled={store.saving}
                  oninput={(event) => store.updateCustomHeader(index, 'name', event.currentTarget.value)}
                />
                <Input
                  value={header.value}
                  aria-label={tr('Header value')}
                  placeholder={header.existing ? tr('Leave blank to keep the current value') : 'bla bla'}
                  maxlength={4096}
                  disabled={store.saving}
                  oninput={(event) => store.updateCustomHeader(index, 'value', event.currentTarget.value)}
                />
                <Button
                  type="button"
                  class="row-icon danger-hover"
                  disabled={store.saving}
                  aria-label={tr('Remove header')}
                  title={tr('Remove header')}
                  onclick={() => store.removeCustomHeader(index)}
                >
                  <X size={15} />
                </Button>
              </div>
            {/each}
          </div>
        {/if}
        <p class="form-help">{tr('Existing values stay encrypted; enter a new value to replace one.')}</p>
      </div>

      {#if store.dialogNotice}
        <div
          class="detail-notice-banner"
          class:error={store.dialogNoticeTone === 'error'}
          role={store.dialogNoticeTone === 'error' ? 'alert' : 'status'}
        >
          dialogNotice={store.dialogNotice}
        </div>
      {/if}

      <div class="modal-actions">
        <Button
          type="button"
          class="secondary-button"
          disabled={store.saving}
          onclick={onClose}
        >
          {tr('Cancel')}
        </Button>
        <Button
          type="submit"
          class="primary-button"
          disabled={store.saving}
        >
          {#if store.saving}
            <LoaderCircle size={14} class="spin" />
          {:else}
            <Check size={14} />
          {/if}
          {tr('Save changes')}
        </Button>
      </div>
    </form>
  {/if}
</Dialog>
