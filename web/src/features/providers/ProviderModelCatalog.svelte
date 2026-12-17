<script lang="ts">
  import Input from '../../components/ui/Input.svelte';
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { Download, LoaderCircle, RefreshCw, Save } from '@lucide/svelte';
  import { type Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import ProviderModelTests from './ProviderModelTests.svelte';
  import { createModelCatalogStore } from './model-catalog.store.svelte';

  interface Props { provider: Provider; open?: boolean; tr: Translate; onProviderChanged: () => void }
  let { provider, open = false, tr, onProviderChanged }: Props = $props();
  const store = createModelCatalogStore(() => tr, () => provider, () => open, () => onProviderChanged());
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncOpen(); });
</script>

<section class="provider-model-section">
  <div class="provider-model-section-heading">
    <h3>{tr('Saved models')}</h3>
    <Button class="primary-button compact" disabled={store.importFeedback?.state === 'loading' || store.deletingModel !== ''} onclick={store.importModels}>
      {#if store.importFeedback?.state === 'loading'}<LoaderCircle size={14} class="spin" />{tr('Importing models…')}
      {:else}<Download size={14} />{tr('Import models')}{/if}
    </Button>
  </div>

  <form class="provider-manual-model-form" onsubmit={store.saveManualModel}>
    <!-- Equivalent of the FormField label.field markup: the submit button shares
        the control row, so the wrapper hosts label/input/helper directly. -->
    <div class="provider-manual-model-field">
      <label class="provider-manual-model-label" for="provider-manual-model-id">{tr('Model ID')}</label>
      <div class="provider-manual-model-row">
        <span class="prefix-addon" aria-hidden="true">{store.modelPrefix} /</span>
        <Input variant="field"
          value={store.prefixStrippedDraft}
          oninput={(e) => store.onManualInput(e.currentTarget.value)}
          class="provider-manual-model-input"
          id="provider-manual-model-id"
          maxlength={256}
          placeholder={tr('e.g. qwen-max')}
          aria-label={tr('Model ID')}
        />
        <Button type="submit" class="secondary-button compact" disabled={store.savingManualModel || store.deletingModel !== ''}>
          {#if store.savingManualModel}<LoaderCircle size={14} class="spin" />{:else}<Save size={14} />{/if}
          <span>{tr('Save model')}</span>
        </Button>
      </div>
    </div>
  </form>
  {#if store.manualModelNotice || store.importFeedback}
    {#if store.manualModelNotice}
      <div class="provider-import-feedback" class:success={store.manualModelNoticeTone === 'success'} class:error={store.manualModelNoticeTone === 'error'} role={store.manualModelNoticeTone === 'error' ? 'alert' : 'status'}>{store.manualModelNotice}</div>
    {:else if store.importFeedback}
      <div class="provider-import-feedback" class:success={store.importFeedback.state === 'success'} class:warning={['empty', 'unsupported', 'truncated'].includes(store.importFeedback.state)} class:error={store.importFeedback.state === 'error'} role={store.importFeedback.state === 'error' ? 'alert' : 'status'}>{store.importFeedback.message}</div>
    {/if}
  {/if}

  {#if store.catalogState === 'loading'}
    <div class="inline-loading"><LoaderCircle size={16} class="spin" /><span>{tr('Loading saved models…')}</span></div>
  {:else if store.catalogState === 'error'}
    <div class="provider-model-empty" role="alert"><p>{store.catalogError}</p><Button class="secondary-button compact" onclick={store.loadCatalog}><RefreshCw size={14} />{tr('Retry loading models')}</Button></div>
  {:else if store.catalogState === 'empty'}
    <!-- Empty is conveyed by the feedback banner above; no list row is rendered. -->
  {:else if store.catalogState === 'ready'}
    <ProviderModelTests provider={provider} models={store.modelTargets} manualModels={store.manualModels} {tr} onDeleteModel={store.deleteModel} />
  {/if}
</section>

<style>
  .prefix-addon { display:inline-flex; align-items:center; padding: 0 8px; border:1px solid var(--line); border-inline-end:0; border-start-start-radius:8px; border-end-start-radius:8px; background:var(--surface-sunken); color:var(--muted); font:12px var(--font-mono); white-space:nowrap; }
  .provider-manual-model-row :global(input) { border-radius:0 8px 8px 0 !important; }
  .provider-manual-model-row { display:flex; align-items:stretch; }
</style>
