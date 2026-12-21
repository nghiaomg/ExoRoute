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

  const iconButton = 'inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const section = 'grid gap-3 border-b border-[var(--rule)] pb-4 last:border-b-0 last:pb-0';
</script>

<Dialog copy={{ title: tr('Provider settings'), kicker: provider?.name ?? tr('Provider details'), closeLabel: tr('Close dialog') }}
  bind:open
  variant='drawer'
  preventClose={store.saving}
  actions={{ onClose: onClose }}
>
  {#if provider}
    <form class="grid gap-4" onsubmit={store.saveAll}>
      <div class={section}>
        <FormField
          label={tr('Base URL')}
          bind:value={store.baseUrlDraft}
          input={{ type: 'url', required: true, disabled: store.saving, placeholder: 'https://api.example.com/v1' }}
        />
      </div>

      <ProviderThinkingSettings
        bind:mode={store.thinkingModeDraft}
        bind:overrideText={store.thinkingOverrideDraft}
        disabled={store.saving}
        {tr}
      />

      <ProviderKeyStrategy
        bind:strategy={store.keyStrategyDraft}
        credentials={provider.capabilities?.oauth_accounts === true}
        disabled={store.saving}
        {tr}
      />

      <div class={section}>
        <FormField
          label={tr('Model prefix')}
          bind:value={store.modelPrefixDraft}
          input={{ maxlength: 64, disabled: store.saving, placeholder: tr('Defaults to the provider ID')}}
        />
      </div>

      <div class={section}>
        <div class="grid gap-1.5">
          <span class="text-xs font-semibold text-ink">{tr('Egress proxy')}</span>
          <SelectSearch
            items={store.proxyOptions.map((option) => ({ label: option.name, value: option.id, keywords: option.id, hint: option.enabled ? undefined : tr('disabled') }))}
            value={store.proxyIdDraft ?? ''}
            onSearch={(search) => { void store.loadProxyOptions(search); }}
            onValueChange={(value) => store.proxyIdDraft = value || null}
            display={{ placeholder: tr('Search proxy groups'), disabled: store.saving || store.proxyLoadFailed, clearable: true, clearLabel: tr('Clear selection'), noOptionsText: tr(store.proxyOptionsLoading ? 'Loading…' : 'No proxy groups found') }} />
        </div>
        {#if store.proxyOptionsCursor && !store.proxyOptionsQuery}
          <Button size="compact" type="button" disabled={store.proxyOptionsLoading} onclick={() => { void store.loadProxyOptions('', true); }}>{tr(store.proxyOptionsLoading ? 'Loading…' : 'Load more')}</Button>
        {/if}
        {#if provider.proxy_id && !store.proxyOptions.some((option) => option.id === provider?.proxy_id)}
          <p class="text-xs leading-normal text-muted">{tr('The current proxy is not in this result page; clear or search for it before changing the binding.')}</p>
        {/if}
        {#if store.proxyLoadFailed}<p class="text-xs text-fail" role="alert">{tr('Could not load proxy options. Check the Proxies page and try again.')}</p>{/if}
      </div>

      <div class={section}>
        <FormField
          label={tr('Logo image URL')}
          bind:value={store.logoDraft}
          input={{ type: 'url', disabled: store.saving, placeholder: 'https://example.com/logo.png' }}
        />
      </div>

      <div class={section}>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs text-muted">
            <span class="font-semibold text-ink">{tr('Custom headers')}</span> <span>{tr('Sent to the provider with every request')}</span>
          </div>
          <Button
            type="button"
            size="compact"
            disabled={store.saving}
            onclick={store.addCustomHeader}
          >
            <Plus size={13} />
            {tr('Add header')}
          </Button>
        </div>
        {#if store.customHeaderDrafts.length}
          <div class="grid max-h-[220px] gap-1.5 overflow-y-auto">
            {#each store.customHeaderDrafts as header, index (index)}
              <div class="grid items-center gap-1.5 min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                <Input
                  value={header.name}
                  aria-label={tr('Header name')}
                  placeholder="x-api-key"
                  maxlength={128}
                  readonly={header.existing}
                  disabled={store.saving}
                  oninput={(event) => store.updateCustomHeader(index, 'name', event.currentTarget.value)}
                />
                <Input
                  value={header.value}
                  aria-label={tr('Header value')}
                  placeholder={header.existing ? tr('Leave blank to keep the current value') : tr('Header value')}
                  maxlength={4096}
                  disabled={store.saving}
                  oninput={(event) => store.updateCustomHeader(index, 'value', event.currentTarget.value)}
                />
                <Button
                  type="button"
                  class={iconButton}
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
        <p class="text-xs leading-normal text-muted">{tr('Existing values stay encrypted; enter a new value to replace one.')}</p>
      </div>

      {#if store.dialogNotice}
        <div class={'rounded-lg border px-3 py-2 text-xs leading-normal ' + (store.dialogNoticeTone === 'error' ? 'border-fail/30 bg-fail/10 text-fail' : 'border-ok/30 bg-ok/10 text-ok')} role={store.dialogNoticeTone === 'error' ? 'alert' : 'status'}>
          {store.dialogNotice}
        </div>
      {/if}

      <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3">
        <Button
          type="button"
          disabled={store.saving}
          onclick={onClose}
        >
          {tr('Cancel')}
        </Button>
        <Button
          variant="primary"
          type="submit"
          disabled={store.saving}
        >
          {#if store.saving}
            <LoaderCircle size={14} class="animate-spin" />
          {:else}
            <Check size={14} />
          {/if}
          {tr('Save changes')}
        </Button>
      </div>
    </form>
  {/if}
</Dialog>
