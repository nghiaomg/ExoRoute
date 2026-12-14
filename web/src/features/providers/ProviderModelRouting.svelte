<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle, RefreshCw, Save, X } from '@lucide/svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { type Translate } from '../../lib/format';
  import { labelProtocol } from '../../lib/labels';
  import type { Provider, UpstreamProtocol } from '../../lib/types';
  import { createModelRoutingStore } from './model-routing.store.svelte';

  interface Props { provider: Provider; tr: Translate }
  let { provider, tr }: Props = $props();
  const store = createModelRoutingStore(() => tr, () => provider);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncProvider(); });
</script>

{#if store.supportsModelRouting}
  <section class="provider-model-section provider-model-routing">
    <div class="provider-model-section-heading">
      <div>
        <h3>{tr('Model protocol routing')}</h3>
        <p>{tr('Set a default upstream protocol for each model. Combo target overrides take precedence.')}</p>
      </div>
      <Button class="secondary-button compact" disabled={store.routingState === 'loading' || Boolean(store.savingModel)} onclick={store.retry}>
        {#if store.routingState === 'loading'}<LoaderCircle size={13} class="spin" />{tr('Loading routes…')}
        {:else}<RefreshCw size={13} />{tr('Refresh routes')}{/if}
      </Button>
    </div>

    {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}<Button class="secondary-button compact" onclick={store.retry}>{tr('Retry loading routes')}</Button></div>{/if}
    {#if store.statusMessage}<p class="model-routing-status" role="status">{store.statusMessage}</p>{/if}
    {#if store.rowError}<p class="model-routing-error" role="alert">{store.rowError}</p>{/if}

    {#if store.routingState === 'loading' && !store.models.length}
      <div class="inline-store.loading"><LoaderCircle size={15} class="spin" /><span>{tr('Loading routes…')}</span></div>
    {:else if store.routingState === 'ready' && !store.models.length}
      <div class="provider-model-empty">{tr('No saved models are available for protocol routing.')}</div>
    {:else if store.routingState === 'ready'}
      <div class="model-routing-table-scroll" role="region" aria-label={tr('Model protocol routing')}>
        <table class="model-routing-table">
          <thead><tr><th>{tr('Model')}</th><th>{tr('Effective protocol')}</th><th>{tr('Protocol override')}</th><th>{tr('Actions')}</th></tr></thead>
          <tbody>
            {#each store.models as entry (entry.model)}
              {@const draft = store.draftFor(entry)}
              {@const validDraft = !draft || store.isSupportedProtocol(draft)}
              {@const dirty = store.isDirty(entry)}
              <tr>
                <td><code>{entry.model}</code></td>
                <td>
                  {#if entry.routing_configured && entry.effective_upstream_protocol}
                    <strong>{labelProtocol(entry.effective_upstream_protocol, tr)}</strong>
                    <small>{entry.override_protocol ? tr('Saved override') : tr('Default model mapping')}</small>
                  {:else if entry.override_protocol}
                    <strong class="model-routing-unknown">{labelProtocol(entry.override_protocol, tr)}</strong>
                    <small>{tr('Saved override')}</small>
                  {:else}
                    <strong class="model-routing-unknown">{tr('Protocol unknown')}</strong>
                    <small>{tr('Choose a protocol to enable this model.')}</small>
                  {/if}
                </td>
                <td>
                  <SelectOptions
                    value={draft}
                    items={store.selectorOptions}
                   
                   
                    onValueChange={(value) => store.changeDraft(entry.model, value)}
                  display={{ label: tr('Protocol override for {model}', { model: entry.model }), disabled: Boolean(store.savingModel) }} />
                  {#if entry.override_protocol && !store.isSupportedProtocol(entry.override_protocol)}
                    <small class="model-routing-warning">{tr('The saved protocol is no longer supported. Choose a supported value or clear the override.')}</small>
                  {/if}
                </td>
                <td class="model-routing-actions">
                  <Button class="secondary-button compact" disabled={!dirty || !validDraft || Boolean(store.savingModel)} onclick={() => store.saveOverride(entry, draft ? draft as UpstreamProtocol : null)}>
                    {#if store.savingModel === entry.model}<LoaderCircle size={12} class="spin" />{:else}<Save size={12} />{/if}{tr('Save')}
                  </Button>
                  {#if entry.override_protocol}
                    <Button class="secondary-button compact" disabled={Boolean(store.savingModel)} title={tr('Clear override')} onclick={() => store.saveOverride(entry, null)}><X size={12} />{tr('Clear override')}</Button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="model-routing-pagination">
        <Button class="secondary-button compact" disabled={Boolean(store.savingModel) || store.pageCursors.length <= 1} onclick={store.previousPage}>{tr('Previous')}</Button>
        <span>{tr('Page {current}', { current: store.pageCursors.length })}</span>
        <Button class="secondary-button compact" disabled={Boolean(store.savingModel) || !store.nextCursor} onclick={store.nextPage}>{tr('Next')}</Button>
      </div>
    {/if}
  </section>
{/if}
