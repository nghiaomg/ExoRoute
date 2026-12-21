<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { ProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; store: ProvidersStore }
  let { tr, store }: Props = $props();
</script>

<dialog class="fixed inset-0 m-auto w-[min(560px,calc(100vw-32px))] max-h-[calc(100dvh-48px)] rounded-[14px] border border-[var(--rule)] bg-surface p-0 text-ink shadow-[var(--shadow)]" open={store.keysOpen} onclose={() => (store.keysOpen = false)}>
  <div class="flex items-start justify-between gap-4 px-5 pt-[18px]"><div><h2 class="text-[17px] font-semibold tracking-[-0.01em]">{tr('API keys')}</h2><p class="mt-0.5 text-xs text-muted">{tr('Credentials for')} {store.keysProvider?.name ?? tr('provider')}</p></div></div>
  <div class="grid gap-3.5 overflow-y-auto px-5 py-4">
    {#if store.keysLoading}<p class="text-xs leading-normal text-muted">{tr('Loading keys…')}</p>{:else if store.keys.length === 0}<p class="text-xs leading-normal text-muted">{tr('No keys configured.')}</p>{:else}
      {#each store.keys as key (key.id)}
        <div class="rounded-[10px] border border-[var(--rule)] bg-surface p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 text-sm font-semibold">{key.name || tr('Unnamed key')}</div>
            <button class="h-7 shrink-0 rounded-md border border-fail/35 bg-fail/10 px-2 text-xs text-fail hover:bg-fail/15" type="button" title={tr('Remove key')} onclick={() => store.removeKey(key)}>×</button>
          </div>
          <p class="mt-1 text-xs text-muted">{key.enabled ? (key.invalid ? tr('marked invalid') : tr('healthy')) : tr('disabled')} · {store.fmtLastUsed(key)}</p>
        </div>
      {/each}
    {/if}
    <form class="grid gap-2" onsubmit={(event) => { event.preventDefault(); void store.addKey(); }}>
      <label class="grid gap-1.5"><span class="text-xs text-muted">{tr('Paste a new API key…')}</span><input class="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink outline-none focus:border-accent" type="password" bind:value={store.newKey} autocomplete="off" /></label>
      <button class="h-[var(--control-height)] rounded-[var(--radius-control)] border border-accent bg-accent px-3 text-xs font-medium text-accent-contrast disabled:opacity-50" type="submit" disabled={store.keyBusy || !store.newKey.trim()}>{store.keyBusy ? tr('Testing…') : tr('Add key')}</button>
    </form>
  </div>
  <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--rule)] px-5 py-3.5"><button class="h-[var(--control-height)] rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink hover:bg-hover" type="button" onclick={() => (store.keysOpen = false)}>{tr('Close')}</button></div>
</dialog>
