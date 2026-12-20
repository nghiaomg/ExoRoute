<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { Check, Copy, Cpu, LoaderCircle, Search, Timer, Trash2, X, Zap } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import Input from '../../components/ui/Input.svelte';
  import Toast from '../../components/ui/Toast.svelte';
  import { type Translate } from '../../lib/format';
  import type { ModelTestTarget, Provider } from '../../lib/types';
  import { createModelTestsStore } from './model-tests.store.svelte';

  interface Props { provider: Provider; models: ModelTestTarget[]; manualModels?: string[]; tr: Translate; onDeleteModel: (model: string) => Promise<void> }
  let { provider, models, manualModels = [], tr, onDeleteModel }: Props = $props();
  const store = createModelTestsStore(() => tr, () => provider, () => models, () => manualModels, (model) => onDeleteModel(model));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncModels(); });

  function highlighted(value: string): Array<{ text: string; match: boolean }> {
    const term = store.query.trim().toLowerCase();
    if (!term) return [{ text: value, match: false }];
    const parts: Array<{ text: string; match: boolean }> = [];
    const haystack = value.toLowerCase();
    let cursor = 0;
    while (cursor < value.length) {
      const found = haystack.indexOf(term, cursor);
      if (found < 0) break;
      if (found > cursor) parts.push({ text: value.slice(cursor, found), match: false });
      parts.push({ text: value.slice(found, found + term.length), match: true });
      cursor = found + term.length;
    }
    if (cursor < value.length) parts.push({ text: value.slice(cursor), match: false });
    return parts;
  }
</script>

<div class="provider-model-filter" class:filtered={Boolean(store.query.trim())}>
  <label class="search-box"><Search size={15} /><Input bare bind:value={store.query} placeholder={tr('Search saved models')} aria-label={tr('Search saved models')} /></label>
  {#if store.query.trim()}
    <span class="provider-model-filter-chip">
      {store.filteredModels.length} / {models.length} {tr('saved models')}
      <button type="button" aria-label={tr('Clear filters')} title={tr('Clear filters')} onclick={() => (store.query = '')}><X size={12} /></button>
    </span>
  {:else}
    <span class="provider-model-count">{models.length} {tr('saved models')}</span>
  {/if}
</div>

{#if store.filteredModels.length}
  <div class="model-test-toolbar">
    <div class="model-test-toolbar-select">
      <Checkbox checked={store.selectedVisibleCount === 0 ? false : store.allVisibleSelected ? true : 'indeterminate'} label={tr('Select all visible models')} onCheckedChange={(checked) => store.toggleVisibleModels(checked === true)} />
    </div>
    {#if store.selectedModelKeys.length}
      <div class="model-test-toolbar-actions">
        <span class="model-test-selected-count">{tr('{count} selected', { count: store.selectedModelKeys.length })}</span>
        <Button class="primary-button compact" disabled={store.selectedTestableCount === 0} onclick={store.testSelected}>
          <Zap size={13} />
          <span>{tr('Test selected ({count})', { count: store.selectedModelKeys.length })}</span>
        </Button>
        <Button class="text-button compact" onclick={() => (store.selectedModelKeys = [])}>
          {tr('Clear selection')}
        </Button>
      </div>
    {/if}
  </div>
  <div class="provider-model-list" bind:this={store.listContainer} onscroll={store.handleScroll}>
    {#each store.visibleModels as model (store.modelTestKey(model))}
      {@const key = store.modelTestKey(model)}
      {@const testState = store.modelTestStates[key]}
      {@const isCopied = store.copiedModelKey === key}
      {@const formattedId = `${store.modelPrefix}/${model.model}`}
      {@const isConfirming = store.confirmingDeleteKey === key}
      {@const isDeleting = store.deletingModelKey === key}
      <article class="provider-model-card" class:selected={store.selectedKeysSet.has(key)}>
        <div class="model-card-header">
          <Checkbox
            checked={store.selectedKeysSet.has(key)}
            disabled={store.deletingModelKey !== ''}
            ariaLabel={tr('Select {model} from {provider}', { model: model.model, provider: provider.name })}
            onCheckedChange={(checked) => store.toggleModel(model, checked === true)}
          />
          <div class="model-card-header-actions">
            <Button
              type="button"
              class="model-copy-btn"
              stateClasses={{ copied: isCopied }}
              title={isCopied ? tr('Model ID copied') : tr('Copy {format}', { format: formattedId })}
              aria-label={isCopied ? tr('Model ID copied') : tr('Copy {format}', { format: formattedId })}
              onclick={(e) => { e.stopPropagation(); store.copyModelId(model.model, key); }}
            >
              {#if isCopied}
                <Check size={13} class="copy-success-icon" />
              {:else}
                <Copy size={13} />
              {/if}
            </Button>
            <Button
              type="button"
              class="row-icon danger-hover"
              stateClasses={{ 'danger-confirm': isConfirming }}
              disabled={store.deletingModelKey !== '' || testState?.phase === 'pending'}
              title={isConfirming
                ? tr('Click again to delete “{model}”', { model: model.model })
                : tr('Delete model “{model}”', { model: model.model })}
              aria-label={isConfirming
                ? tr('Click again to delete “{model}”', { model: model.model })
                : tr('Delete model “{model}”', { model: model.model })}
              onclick={(e) => { e.stopPropagation(); void store.handleDeleteClick(model, key); }}
            >
              {#if isDeleting}
                <LoaderCircle size={13} class="spin" />
              {:else if isConfirming}
                <Check size={14} />
              {:else}
                <Trash2 size={14} />
              {/if}
            </Button>
          </div>
        </div>

        <div class="model-card-info">
          <div class="model-title-wrap">
            <Cpu size={14} class="model-icon" />
            <strong class="model-name" title={model.model}>
              {#each highlighted(model.model) as part}
                {#if part.match}<mark class="model-match">{part.text}</mark>{:else}{part.text}{/if}
              {/each}
            </strong>
            {#if store.manualModelSet.has(model.model)}
              <span class="model-source-chip" title={tr('Manual')}>{tr('Manual')}</span>
            {/if}
          </div>
          <code class="model-routed-code" title={formattedId}>{formattedId}</code>
        </div>

        <div class="model-card-footer">
          <Button
            type="button"
            class="secondary-button compact model-test-btn"
            disabled={testState?.phase === 'pending'}
            onclick={() => store.testModels([model])}
          >
            {#if testState?.phase === 'pending'}
              <LoaderCircle size={12} class="spin" />
              <span>{tr('Testing…')}</span>
            {:else}
              <Zap size={12} />
              <span>{tr('Test')}</span>
            {/if}
          </Button>

          {#if testState?.phase === 'passed'}
            <span class="model-test-chip success" title={testState.message ?? ''}>
              <Timer size={11} class="latency-icon" />
              <span>{testState.latency_ms ?? 0}ms</span>
            </span>
          {:else if testState?.phase === 'failed'}
            <span class="model-test-chip error" title={[testState.message ?? '', testState.provider_response_body ?? ''].filter(Boolean).join(' · ')}>
              <X size={11} />
              <span>{testState.status != null ? `HTTP ${testState.status}` : tr('Test failed')}</span>
            </span>
          {:else}
            <span class="state-label enabled">
              <i></i>{tr('Available')}
            </span>
          {/if}
        </div>
      </article>
    {/each}

    {#if store.displayLimit < store.filteredModels.length}
      <div use:store.setupObserver class="models-scroll-sentinel">
        <LoaderCircle size={14} class="spin" />
        <span>{tr('Showing {count} of {total} models', { count: store.visibleModels.length, total: store.filteredModels.length })}</span>
        <Button
          type="button"
          class="secondary-button compact"
          onclick={() => { store.displayLimit = store.filteredModels.length; }}
        >
          {tr('Show all')}
        </Button>
      </div>
    {/if}
  </div>
{:else}
  <EmptyState icon="search" title={tr('No matching models')} description={tr('Try a different search, or clear the filter.')} />
{/if}

{#if store.toast}
  <Toast toast={store.toast} {tr} onDismiss={store.dismissToast} />
{/if}

<style>
/* Pill search: delegate focus styling to the outer rounded container.
     The global input:focus-visible ring must not draw a rectangle inside it. */
  .provider-model-filter .search-box {
    border-radius: 9999px !important;
    border: 1px solid var(--rule) !important;
    background: var(--surface-2);
    box-shadow: none !important;
    transition: border-color 0.18s ease, box-shadow 0.18s ease;
  }
  .provider-model-filter .search-box:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--rule)) !important;
  }
  .provider-model-filter .search-box:focus-within {
    border-color: var(--accent) !important;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent) !important;
  }
  .provider-model-filter .search-box :global(input),
  .provider-model-filter .search-box :global(input:focus),
  .provider-model-filter .search-box :global(input:focus-visible) {
    flex: 1;
    width: auto;
    min-width: 0;
    padding: 0;
    border: 0 !important;
    outline: 0 !important;
    box-shadow: none !important;
    background: transparent !important;
    color: var(--ink);
    font-size: 12px;
  }
  .provider-model-filter .search-box :global(input::placeholder) { color: var(--ink-2); }
  .provider-model-filter.filtered { border-color: var(--accent); background: var(--accent-tint); }
  .provider-model-filter-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 9px; border: 1px solid var(--accent); border-radius: 999px; background: var(--accent-tint); color: var(--accent); font-size: 11.5px; white-space: nowrap; }
  .provider-model-filter-chip button { display: grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--accent); cursor: pointer; }
  .provider-model-filter-chip button:hover { background: var(--hover); }
  .model-match { padding: 0 1px; border-radius: 3px; background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); font-weight: 700; }
  .model-test-chip :global(.latency-icon) { color: var(--ok); }
</style>
