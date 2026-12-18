<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
    import { ChevronsUpDown, X } from '@lucide/svelte';
  import Input from '../../components/ui/Input.svelte';
  import type { Translate } from '../../lib/format';
  import type { Provider } from '../../lib/types';
  import {
    addableScopeProviders,
    MAX_VISIBLE_SCOPE_PROVIDERS,
    parseModelRules,
    toggleProviderScope,
  } from './scope';

  interface Props { tr: Translate; providers?: Array<Pick<Provider, 'id' | 'name'>>; selectedProviderIds?: string[]; modelRules?: string; modelRulesId?: string; loadingProviders?: boolean; disabled?: boolean; budgetUsd?: string; expiresAt?: string }
  let { tr, providers = [], selectedProviderIds = $bindable([]), modelRules = $bindable(''), modelRulesId = 'api-key-model-rules', loadingProviders = false, disabled = false, budgetUsd = $bindable(''), expiresAt = $bindable('') }: Props = $props();
  const budgetPlaceholder = $derived(tr('No limit'));

  let query = $state('');
  let open = $state(false);
  let activeIndex = $state(0);
  let containerRef = $state<HTMLDivElement | null>(null);
  let inputElement = $state<HTMLInputElement | null>(null);

  const providersById = $derived(new Map(providers.map((provider) => [provider.id, provider])));
  const addable = $derived(addableScopeProviders(providers, selectedProviderIds, query));
  const ruleCount = $derived(parseModelRules(modelRules).length);

  $effect(() => { activeIndex = Math.min(activeIndex, Math.max(0, addable.options.length - 1)); });

  function providerLabel(providerId: string): string {
    return providersById.get(providerId)?.name ?? providerId;
  }

  function toggleProvider(providerId: string, allowed: boolean): void {
    selectedProviderIds = toggleProviderScope(selectedProviderIds, providerId, allowed);
  }

  function addProvider(providerId: string): void {
    if (!providerId) return;
    query = '';
    open = false;
    toggleProvider(providerId, true);
    inputElement?.focus();
  }

  function handleInput(): void {
    open = true;
  }

  function handleOpen(): void {
    if (!disabled) open = true;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) { open = true; return; }
      activeIndex = Math.min(activeIndex + 1, addable.options.length - 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { open = true; return; }
      activeIndex = Math.max(activeIndex - 1, 0);
    } else if (event.key === 'Enter') {

      if (open) {
        event.preventDefault();
        const option = addable.options[activeIndex];
        if (option) addProvider(option.id);
      }
    } else if (event.key === 'Escape' && open) {

      event.preventDefault();
      event.stopPropagation();
      open = false;
    }
  }

  function handleDocumentClick(event: MouseEvent): void {
    if (!open || !containerRef) return;
    if (!containerRef.contains(event.target as Node)) open = false;
  }

  function handleDocumentKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'Escape') open = false;
  }

</script>

<svelte:window onclickcapture={handleDocumentClick} onkeydown={handleDocumentKeydown} />
<div class="scope-fields">
  <div class="scope-field api-key-scope-providers wide">
    <span class="scope-label">{tr('Allowed providers')}</span>
    <p class="scope-help">
      {#if selectedProviderIds.length}
        {tr('{count} allowed providers', { count: selectedProviderIds.length })}
      {:else}
        {tr('All providers')}
      {/if}
    </p>
    {#if loadingProviders}
      <p class="scope-help">{tr('Loading providers…')}</p>
    {:else if providers.length === 0}
      <p class="scope-help">{tr('No providers configured yet.')}</p>
    {:else}
      {#if selectedProviderIds.length}
        <ul class="scope-chips">
          {#each selectedProviderIds as providerId (providerId)}
            {@const known = providersById.get(providerId)}
            <li class="scope-chip" class:missing={!known}>
              <span class="scope-chip-name">{providerLabel(providerId)}</span>
              {#if !known}<code>{tr('Deleted')}</code>{/if}
              <Button
                type="button"
                class="scope-chip-remove"
                aria-label={tr('Remove {name}', { name: providerLabel(providerId) })}
                title={tr('Remove {name}', { name: providerLabel(providerId) })}
                {disabled}
                onclick={() => toggleProvider(providerId, false)}
              >
                <X size={12} />
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="scope-add" bind:this={containerRef}>
        <div class="scope-add-control">
          <Input
            variant="combobox"
            class="scope-add-input"
            bind:element={inputElement}
            placeholder={tr('Search providers by name or ID')}
            ariaLabel={tr('Add a provider')}
            autocomplete="off"
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            {disabled}
            bind:value={query}
            oninput={handleInput}
            onclick={handleOpen}
            onkeydown={handleKeydown}
          />
          <button
            type="button"
            class="scope-add-trigger"
            aria-label={tr('Search providers by name or ID')}
            aria-expanded={open}
            {disabled}
            tabindex="-1"
            onclick={() => { open = !open; if (open) inputElement?.focus(); }}
          >
            <ChevronsUpDown size={14} />
          </button>
        </div>
        {#if open}
          <div class="scope-add-panel" role="listbox" aria-label={tr('Add a provider')}>
            {#each addable.options as option, index (option.id)}
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                class="scope-add-option" class:active={index === activeIndex}
                onmousedown={(event) => event.preventDefault()}
                onclick={() => addProvider(option.id)}
                onmouseenter={() => (activeIndex = index)}
              >
                <span class="scope-add-option-name">{option.name}</span>
                <span class="scope-add-option-id">{option.id}</span>
              </button>
            {:else}
              <div class="scope-add-empty">{tr('No matching providers')}</div>
            {/each}
            {#if addable.truncated}
              <p class="scope-limit-hint">
                {tr('Showing the first {count} provider matches. Type to narrow results.', {
                  count: MAX_VISIBLE_SCOPE_PROVIDERS,
                })}
              </p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
    <p class="scope-help">{tr('Leave empty to allow every provider.')}</p>
  </div>

  <div class="scope-field api-key-scope-models">
    <label class="scope-label" for={modelRulesId}>{tr('Allowed models')}</label>
    <p class="scope-help">{ruleCount ? tr('{count} model rules', { count: ruleCount }) : tr('All models')}</p>
    <textarea
      id={modelRulesId}
      class="scope-rules"
      rows="4"
      placeholder={'gpt-4*nclaude-3-5-sonnet'}
      bind:value={modelRules}
      {disabled}
    ></textarea>
    <p class="scope-help">
      {tr('One rule per line. A rule matches a model ID exactly; end it with * to match a prefix, for example gpt-4*.')}
    </p>
  </div>
  <div class="scope-quota-grid">
    <label class="scope-quota-field">
      <span class="scope-label">{tr('Budget cap (USD)')}</span>
      <Input
        type="text"
        inputmode="decimal"
        class="tabular-nums"
        placeholder={budgetPlaceholder}
        bind:value={budgetUsd}
        {disabled}
      />
    </label>
    <label class="scope-quota-field">
      <span class="scope-label">{tr('Expiration date')}</span>
      <Input type="datetime-local" bind:value={expiresAt} {disabled} />
    </label>
  </div>
</div>

