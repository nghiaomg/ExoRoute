<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Input from '../../components/ui/Input.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle, RefreshCw, Save, X } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import { createProviderRoutingStore } from './provider-routing.store.svelte';

  interface Props { provider: Provider; tr: Translate }
  let { provider, tr }: Props = $props();
  const store = createProviderRoutingStore(() => tr, () => provider);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="provider-model-section provider-routing-panel">
  <div class="provider-model-section-heading">
    <div>
      <h3>{tr('OpenRouter provider routing')}</h3>
      <p>{tr('Choose which upstream endpoint serves each saved model.')}</p>
    </div>
    <Button class="secondary-button compact" disabled={store.state === 'loading' || Boolean(store.savingModel)} onclick={store.loadPage.bind(null, null)}>
      {#if store.state === 'loading'}<LoaderCircle size={13} class="spin" />{tr('Refresh routes')}
      {:else}<RefreshCw size={13} />{tr('Refresh routes')}{/if}
    </Button>
  </div>

  {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}<Button class="secondary-button compact" onclick={store.loadPage.bind(null, null)}>{tr('Retry loading routes')}</Button></div>{/if}
  {#if store.statusMessage}<p class="model-routing-status" role="status">{store.statusMessage}</p>{/if}
  {#if store.rowError}<p class="model-routing-error" role="alert">{store.rowError}</p>{/if}

  {#if store.state === 'loading' && !store.models.length}
    <div class="inline-loading"><LoaderCircle size={15} class="spin" /><span>{tr('Loading routes…')}</span></div>
  {:else if store.state === 'ready' && !store.models.length}
    <div class="provider-model-empty">{tr('No saved models are available for protocol routing.')}</div>
  {:else if store.state === 'ready'}
    <div class="model-routing-table-scroll" role="region" aria-label={tr('OpenRouter provider routing')}>
      <table class="model-routing-table">
        <thead><tr><th>{tr('Model')}</th><th>{tr('Allowed providers')}</th><th>{tr('Allow fallback providers')}</th><th>{tr('Actions')}</th></tr></thead>
        <tbody>
          {#each store.models as entry (entry.model)}
            {@const draft = store.draft(entry.model)}
            <tr>
              <td><code>{entry.model}</code></td>
              <td>
                <Input
                  value={draft.only}
                  maxlength={2048}
                  placeholder="darkbloom/int4, anthropic"
                  ariaLabel={tr('Provider slugs (comma separated)')}
                  disabled={Boolean(store.savingModel)}
                  oninput={(event) => store.changeOnly(entry.model, event.currentTarget.value)}
                />
              </td>
              <td>
                <Checkbox
                  checked={draft.allowFallbacks}
                  label={tr('Allow fallback providers')}
                  ariaLabel={`${entry.model} ${tr('Allow fallback providers')}`}
                  disabled={Boolean(store.savingModel)}
                  onCheckedChange={(checked) => store.changeFallbacks(entry.model, checked === true)}
                />
              </td>
              <td class="model-routing-actions">
                <Button class="secondary-button compact" disabled={!store.isDirty(entry) || Boolean(store.savingModel)} onclick={() => void store.save(entry)}>
                  {#if store.savingModel === entry.model}<LoaderCircle size={12} class="spin" />{:else}<Save size={12} />{/if}{tr('Save')}
                </Button>
                {#if entry.provider_routing}
                  <Button class="secondary-button compact" disabled={Boolean(store.savingModel)} title={tr('Clear override')} onclick={() => void store.clear(entry)}><X size={12} />{tr('Clear override')}</Button>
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

<style>
  .provider-routing-panel :global(.model-routing-table input[type="text"]) { min-width: 220px; }
</style>
