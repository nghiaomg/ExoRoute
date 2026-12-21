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

  const th = 'border-b border-[var(--rule)] px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted';
  const td = 'border-b border-[var(--rule)] px-3 py-2 align-middle text-xs';
</script>

{#if store.supportsModelRouting}
  <section class="grid min-w-0 gap-3">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 class="text-sm font-semibold text-ink">{tr('Model protocol routing')}</h3>
        <p class="mt-0.5 text-xs leading-normal text-muted">{tr('Set a default upstream protocol for each model. Combo target overrides take precedence.')}</p>
      </div>
      <Button size="compact" disabled={store.routingState === 'loading' || Boolean(store.savingModel)} onclick={store.retry}>
        {#if store.routingState === 'loading'}<LoaderCircle size={13} class="animate-spin" />{tr('Loading routes…')}
        {:else}<RefreshCw size={13} />{tr('Refresh routes')}{/if}
      </Button>
    </div>

    {#if store.errorMessage}<div class="flex flex-wrap items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 px-3 py-2 text-xs text-fail" role="alert">{store.errorMessage}<Button size="compact" onclick={store.retry}>{tr('Retry loading routes')}</Button></div>{/if}
    {#if store.statusMessage}<p class="text-xs text-ok" role="status">{store.statusMessage}</p>{/if}
    {#if store.rowError}<p class="text-xs text-fail" role="alert">{store.rowError}</p>{/if}

    {#if store.routingState === 'loading' && !store.models.length}
      <div class="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" /><span>{tr('Loading routes…')}</span></div>
    {:else if store.routingState === 'ready' && !store.models.length}
      <div class="rounded-lg border border-dashed border-[var(--rule-strong)] bg-surface-sunken p-4 text-center text-xs text-muted">{tr('No saved models are available for protocol routing.')}</div>
    {:else if store.routingState === 'ready'}
      <div class="overflow-x-auto rounded-lg border border-[var(--rule)]" role="region" aria-label={tr('Model protocol routing')}>
        <table class="w-full min-w-[680px] border-collapse text-xs">
          <thead><tr><th class={th}>{tr('Model')}</th><th class={th}>{tr('Effective protocol')}</th><th class={th}>{tr('Protocol override')}</th><th class={th}>{tr('Actions')}</th></tr></thead>
          <tbody>
            {#each store.models as entry (entry.model)}
              {@const draft = store.draftFor(entry)}
              {@const validDraft = !draft || store.isSupportedProtocol(draft)}
              {@const dirty = store.isDirty(entry)}
              <tr>
                <td class={td}><code class="font-mono text-[11.5px] text-ink">{entry.model}</code></td>
                <td class={td}>
                  {#if entry.routing_configured && entry.effective_upstream_protocol}
                    <strong class="block text-xs font-semibold text-ink">{labelProtocol(entry.effective_upstream_protocol, tr)}</strong>
                    <small class="text-[11px] text-muted">{entry.override_protocol ? tr('Saved override') : tr('Default model mapping')}</small>
                  {:else if entry.override_protocol}
                    <strong class="block text-xs font-semibold text-warn">{labelProtocol(entry.override_protocol, tr)}</strong>
                    <small class="text-[11px] text-muted">{tr('Saved override')}</small>
                  {:else}
                    <strong class="block text-xs font-semibold text-warn">{tr('Protocol unknown')}</strong>
                    <small class="text-[11px] text-muted">{tr('Choose a protocol to enable this model.')}</small>
                  {/if}
                </td>
                <td class={td}>
                  <SelectOptions
                    value={draft}
                    items={store.selectorOptions}
                    onValueChange={(value) => store.changeDraft(entry.model, value)}
                  display={{ label: tr('Protocol override for {model}', { model: entry.model }), disabled: Boolean(store.savingModel) }} />
                  {#if entry.override_protocol && !store.isSupportedProtocol(entry.override_protocol)}
                    <small class="mt-1 block text-[11px] text-warn">{tr('The saved protocol is no longer supported. Choose a supported value or clear the override.')}</small>
                  {/if}
                </td>
                <td class={td + ' whitespace-nowrap'}>
                  <div class="flex flex-wrap justify-end gap-1">
                    <Button size="compact" disabled={!dirty || !validDraft || Boolean(store.savingModel)} onclick={() => store.saveOverride(entry, draft ? draft as UpstreamProtocol : null)}>
                      {#if store.savingModel === entry.model}<LoaderCircle size={12} class="animate-spin" />{:else}<Save size={12} />{/if}{tr('Save')}
                    </Button>
                    {#if entry.override_protocol}
                      <Button size="compact" disabled={Boolean(store.savingModel)} title={tr('Clear override')} onclick={() => store.saveOverride(entry, null)}><X size={12} />{tr('Clear override')}</Button>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <Button size="compact" disabled={Boolean(store.savingModel) || store.pageCursors.length <= 1} onclick={store.previousPage}>{tr('Previous')}</Button>
        <span>{tr('Page {current}', { current: store.pageCursors.length })}</span>
        <Button size="compact" disabled={Boolean(store.savingModel) || !store.nextCursor} onclick={store.nextPage}>{tr('Next')}</Button>
      </div>
    {/if}
  </section>
{/if}
