<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import { type Translate } from '../../lib/format';
  import { createOutputStylesStore } from './output-styles.store.svelte';

  let { tr, refreshToken = 0 }: { tr: Translate; refreshToken?: number } = $props();
  const store = createOutputStylesStore(() => tr);
  $effect(() => { store.setRefreshToken(refreshToken); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<div class="banner banner--info"><div class="banner-body"><strong>{tr('Output styles are global and disabled by default.')}</strong><p>{tr('When enabled, English guidance is injected once into the system/developer context. Responses and tools are not rewritten.')}</p></div></div>

<section class="rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
  <div class="sec-head"><div><h2>{tr('Output styles')}</h2><p>{tr('Choose up to three styles with lite, full or ultra intensity.')}</p></div><span class="badge badge--off">{tr('Revision {revision}', { revision: store.snapshot?.revision ?? 0 })}</span></div>
  {#if store.busy === 'loading' && store.snapshot === null}
    <p class="empty">{tr('Loading output styles…')}</p>
  {:else if store.errorMessage && store.snapshot === null}
    <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
  {:else if store.snapshot}
    {#if store.errorMessage}<div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div>{#if store.reloadConflict}<button class="btn btn--sm" type="button" onclick={store.reloadLatest}>{tr('Reload latest output styles')}</button>{/if}</div>{/if}
    {#if store.successMessage}<div class="banner banner--ok" role="status"><div class="banner-body"><p>{store.successMessage}</p></div></div>{/if}
    <div class="grid gap-3">
      {#each store.catalog as item (item.id)}
        <article class="grid gap-3 rounded-[10px] border border-[var(--rule)] bg-surface p-3.5 [[data-density=compact]_&]:p-[11px] [&.is-on]:border-[color-mix(in_srgb,var(--accent)_40%,var(--rule))]" class:is-on={store.draft[item.id] !== null}>
          <div class="flex flex-wrap items-start justify-between gap-2.5"><div><h3>{tr(item.label)}</h3><p>{tr(item.description)}</p></div><Checkbox checked={store.draft[item.id] !== null} ariaLabel={tr(item.label)} onCheckedChange={(checked) => store.toggleStyle(item.id, checked === true)} /></div>
          <div class="flex flex-wrap items-center gap-2"><SelectOptions items={store.styleLevelItems} value={store.draft[item.id] ?? 'full'} class="inline-flex items-center gap-1.5 text-xs" onValueChange={(next) => store.selectLevel(item.id, next)} display={{ ariaLabel: `${tr(item.label)} ${tr('style level')}`, disabled: store.busy !== '' || store.draft[item.id] === null }} /></div>
        </article>
      {/each}
    </div>
    <div class="sticky bottom-3 z-[6] flex flex-wrap items-center gap-2.5 rounded-[var(--radius)] border border-[var(--rule)] bg-surface px-3.5 py-3" hidden={!store.hasChanges}>
      <span class="inline-flex items-center gap-1.5 text-xs text-warn"><span class="size-1.5 rounded-full bg-[var(--warn)]"></span>{tr('Unsaved changes')}</span><span class="flex-1"></span>
      <button class="btn btn--ghost" type="button" onclick={store.resetToDefault}>{tr('Back to default')}</button>
      <button class="btn" type="button" onclick={store.reloadLatest}>{tr('Discard')}</button>
      <button class="btn btn--solid" type="button" onclick={() => void store.save(new SubmitEvent('submit'))} disabled={store.busy !== ''}>{#if store.busy === 'saving'}<LoaderCircle size={14} class="spin" />{/if}{tr('Save styles')}</button>
    </div>
  {/if}
</section>
