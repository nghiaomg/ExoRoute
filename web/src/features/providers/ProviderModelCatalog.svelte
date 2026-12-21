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

  const feedbackTone = (tone: 'success' | 'warning' | 'error') =>
    tone === 'success'
      ? 'border-ok/30 bg-ok/10 text-ok'
      : tone === 'warning'
        ? 'border-warn/35 bg-warn/10 text-warn'
        : 'border-fail/30 bg-fail/10 text-fail';
</script>

<section class="grid min-w-0 gap-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 class="text-sm font-semibold text-ink">{tr('Saved models')}</h3>
    <Button variant="primary" size="compact" type="button" disabled={store.importFeedback?.state === 'loading' || store.deletingModel !== ''} onclick={store.importModels}>
      {#if store.importFeedback?.state === 'loading'}<LoaderCircle size={14} class="animate-spin" />{tr('Importing models…')}
      {:else}<Download size={14} />{tr('Import models')}{/if}
    </Button>
  </div>

  <form class="grid gap-1.5" onsubmit={store.saveManualModel}>
    <div class="grid min-w-0 gap-1.5">
      <label class="text-xs text-muted" for="provider-manual-model-id">{tr('Model ID')}</label>
      <div class="flex items-stretch">
        <span class="inline-flex items-center whitespace-nowrap rounded-l-lg border border-r-0 border-[var(--rule)] bg-surface-sunken px-2 font-mono text-xs text-muted" aria-hidden="true">{store.modelPrefix} /</span>
        <Input variant="field"
          value={store.prefixStrippedDraft}
          oninput={(e) => store.onManualInput(e.currentTarget.value)}
          class="rounded-l-none rounded-r-lg"
          id="provider-manual-model-id"
          maxlength={256}
          placeholder={tr('e.g. qwen-max')}
          aria-label={tr('Model ID')}
        />
        <Button type="submit" size="compact" class="ml-1.5" disabled={store.savingManualModel || store.deletingModel !== ''}>
          {#if store.savingManualModel}<LoaderCircle size={14} class="animate-spin" />{:else}<Save size={14} />{/if}
          <span>{tr('Save model')}</span>
        </Button>
      </div>
    </div>
  </form>
  {#if store.manualModelNotice || store.importFeedback}
    {#if store.manualModelNotice}
      <div class={'rounded-lg border px-3 py-2 text-xs leading-normal ' + feedbackTone(store.manualModelNoticeTone)} role={store.manualModelNoticeTone === 'error' ? 'alert' : 'status'}>{store.manualModelNotice}</div>
    {:else if store.importFeedback}
      <div class={'rounded-lg border px-3 py-2 text-xs leading-normal ' + (store.importFeedback.state === 'success' ? feedbackTone('success') : ['empty', 'unsupported', 'truncated'].includes(store.importFeedback.state) ? feedbackTone('warning') : feedbackTone('error'))} role={store.importFeedback.state === 'error' ? 'alert' : 'status'}>{store.importFeedback.message}</div>
    {/if}
  {/if}

  {#if store.catalogState === 'loading'}
    <div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={16} class="animate-spin" /><span>{tr('Loading saved models…')}</span></div>
  {:else if store.catalogState === 'error'}
    <div class="grid justify-items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 p-4 text-center text-xs text-fail" role="alert"><p>{store.catalogError}</p><Button size="compact" onclick={store.loadCatalog}><RefreshCw size={14} />{tr('Retry loading models')}</Button></div>
  {:else if store.catalogState === 'empty'}
    <p class="text-xs leading-normal text-muted">{tr('No models saved yet')}</p>
  {:else if store.catalogState === 'ready'}
    <ProviderModelTests provider={provider} models={store.modelTargets} manualModels={store.manualModels} {tr} onDeleteModel={store.deleteModel} />
  {/if}
</section>
