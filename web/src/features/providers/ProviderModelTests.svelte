<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { Check, Copy, LoaderCircle, Search, Timer, Trash2, X, Zap } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import Toast from '../../components/ui/Toast.svelte';
  import { type Translate } from '../../lib/format';
  import { modelLogoSrc } from '../../lib/model-logo';
  import type { ModelTestTarget, Provider } from '../../lib/types';
  import { createModelTestsStore } from './model-tests.store.svelte';

  interface Props { provider: Provider; models: ModelTestTarget[]; manualModels?: string[]; tr: Translate; onDeleteModel: (model: string) => Promise<void> }
  let { provider, models, manualModels = [], tr, onDeleteModel }: Props = $props();
  const store = createModelTestsStore(() => tr, () => provider, () => models, () => manualModels, (model) => onDeleteModel(model));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncModels(); });

  let searchInput: HTMLInputElement;

  function clearSearch() {
    store.query = '';
    searchInput.focus();
  }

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

  const iconButton = 'inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const chip = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]';
</script>

<div class="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
  <label class="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--rule)] bg-surface-sunken px-3 text-muted focus-within:border-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus-ring)]">
    <Search size={16} class="shrink-0" />
    <input bind:this={searchInput} bind:value={store.query} class="h-10 min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent p-0 text-sm text-ink shadow-none outline-none! placeholder:text-muted" placeholder={tr('Search saved models')} aria-label={tr('Search saved models')} />
  </label>
  <div class="flex min-h-8 flex-wrap items-center gap-2 text-xs text-muted">
    {#if store.query.trim()}
      <span>{store.filteredModels.length} / {models.length} {tr('saved models')}</span>
      <button class={iconButton} type="button" aria-label={tr('Clear filters')} title={tr('Clear filters')} onclick={clearSearch}><X size={14} /></button>
    {:else}
      <span>{models.length} {tr('saved models')}</span>
    {/if}
  </div>
</div>

{#if store.filteredModels.length}
  <div class="flex flex-wrap items-center justify-between gap-2 py-1">
    <div>
      <Checkbox checked={store.selectedVisibleCount === 0 ? false : store.allVisibleSelected ? true : 'indeterminate'} label={tr('Select all visible models')} onCheckedChange={(checked) => store.toggleVisibleModels(checked === true)} />
    </div>
    {#if store.selectedModelKeys.length}
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs text-muted">{tr('{count} selected', { count: store.selectedModelKeys.length })}</span>
        <Button variant="primary" size="compact" disabled={store.selectedTestableCount === 0} onclick={store.testSelected}>
          <Zap size={13} />
          <span>{tr('Test selected ({count})', { count: store.selectedModelKeys.length })}</span>
        </Button>
        <Button variant="text" size="compact" onclick={() => (store.selectedModelKeys = [])}>
          {tr('Clear selection')}
        </Button>
      </div>
    {/if}
  </div>
  <div class="@container max-h-[560px] min-w-0 overflow-auto overscroll-contain p-1" bind:this={store.listContainer} onscroll={store.handleScroll}>
    <div class="grid grid-cols-1 gap-3 @min-[26rem]:grid-cols-2 @min-[35rem]:grid-cols-3 @min-[42rem]:grid-cols-4">
      {#each store.visibleModels as model (store.modelTestKey(model))}
        {@const key = store.modelTestKey(model)}
        {@const testState = store.modelTestStates[key]}
        {@const isCopied = store.copiedModelKey === key}
        {@const formattedId = `${store.modelPrefix}/${model.model}`}
        {@const isConfirming = store.confirmingDeleteKey === key}
        {@const isDeleting = store.deletingModelKey === key}
        {@const modelName = model.model.split('/').pop() || model.model}
        {@const logo = modelLogoSrc(modelName) ?? modelLogoSrc(model.model)}
        <article class={'grid min-w-0 grid-rows-[auto_1fr_auto] gap-3 rounded-lg border p-3 transition-colors ' + (store.selectedKeysSet.has(key) ? 'border-accent bg-accent-tint/40' : 'border-[var(--rule)] bg-surface hover:border-[var(--rule-strong)]')}>
          <div class="flex items-start justify-between gap-2">
            <Checkbox
              checked={store.selectedKeysSet.has(key)}
              disabled={store.deletingModelKey !== ''}
              ariaLabel={tr('Select {model} from {provider}', { model: model.model, provider: provider.name })}
              onCheckedChange={(checked) => store.toggleModel(model, checked === true)}
            />
            <div class="flex flex-wrap items-center justify-end gap-1">
              <Button
                type="button"
                class={iconButton}
                stateClasses={{ copied: isCopied }}
                title={isCopied ? tr('Model ID copied') : tr('Copy {format}', { format: formattedId })}
                aria-label={isCopied ? tr('Model ID copied') : tr('Copy {format}', { format: formattedId })}
                onclick={(e) => { e.stopPropagation(); store.copyModelId(model.model, key); }}
              >
                {#if isCopied}
                  <Check size={13} class="text-ok" />
                {:else}
                  <Copy size={13} />
                {/if}
              </Button>
              <Button
                type="button"
                class={iconButton + ' hover:border-fail/35 hover:bg-fail/10 hover:text-fail'}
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
                  <LoaderCircle size={13} class="animate-spin" />
                {:else if isConfirming}
                  <Check size={14} />
                {:else}
                  <Trash2 size={14} />
                {/if}
              </Button>
            </div>
          </div>

          <div class="flex min-w-0 items-start gap-2.5">
            <span class="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--rule)] bg-surface-sunken text-xs font-semibold text-muted" aria-hidden="true">
              {#if logo}
                <img src={logo} class="size-5 object-contain" alt="" loading="lazy" />
              {:else}
                {Array.from(modelName.trim()).slice(0, 2).join('').toUpperCase() || '·'}
              {/if}
            </span>
            <div class="grid min-w-0 gap-1">
              <strong class="truncate text-sm font-semibold text-ink" title={model.model}>
                {#each highlighted(model.model) as part}
                  {#if part.match}<mark class="rounded-[3px] bg-accent/20 px-px font-bold text-accent">{part.text}</mark>{:else}{part.text}{/if}
                {/each}
              </strong>
              <code class="truncate font-mono text-[11px] text-muted" title={formattedId}>{formattedId}</code>
              {#if store.manualModelSet.has(model.model)}
                <span class="w-fit rounded-full border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[10px] text-muted">{tr('Manual')}</span>
              {/if}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-2">
            <Button
              type="button"
              size="compact"
              class="gap-1 text-xs"
              disabled={testState?.phase === 'pending'}
              onclick={() => store.testModels([model])}
            >
              {#if testState?.phase === 'pending'}
                <LoaderCircle size={12} class="animate-spin" />
                <span>{tr('Testing…')}</span>
              {:else}
                <Zap size={12} />
                <span>{tr('Test')}</span>
              {/if}
            </Button>

            {#if testState?.phase === 'passed'}
              <span class={chip + ' border-ok/30 bg-ok/10 text-ok'} title={testState.message ?? ''}>
                <Timer size={11} class="latency-icon text-ok" />
                <span>{testState.latency_ms ?? 0}ms</span>
              </span>
            {:else if testState?.phase === 'failed'}
              <span class={chip + ' border-fail/30 bg-fail/10 text-fail'} title={[testState.message ?? '', testState.provider_response_body ?? ''].filter(Boolean).join(' · ')}>
                <X size={11} />
                <span>{testState.status != null ? `HTTP ${testState.status}` : tr('Test failed')}</span>
              </span>
            {:else}
              <span class="inline-flex items-center gap-1 text-[11px] text-muted"><i class="size-1.5 rounded-full bg-ok"></i>{tr('Available')}</span>
            {/if}
          </div>
        </article>
      {/each}
    </div>

    {#if store.displayLimit < store.filteredModels.length}
      <div use:store.setupObserver class="flex flex-wrap items-center justify-center gap-2 py-3 text-xs text-muted">
        <LoaderCircle size={14} class="animate-spin" />
        <span>{tr('Showing {count} of {total} models', { count: store.visibleModels.length, total: store.filteredModels.length })}</span>
        <Button
          type="button"
          size="compact"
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

