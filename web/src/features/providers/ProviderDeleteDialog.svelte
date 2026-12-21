<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { ProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; store: ProvidersStore }
  let { tr, store }: Props = $props();
</script>

<dialog class="fixed inset-0 m-auto w-[min(560px,calc(100vw-32px))] max-h-[calc(100dvh-48px)] rounded-[14px] border border-[var(--rule)] bg-surface p-0 text-ink shadow-[var(--shadow)]" open={store.deleteOpen} onclose={() => (store.deleteOpen = false)}>
  <div class="flex items-start justify-between gap-4 px-5 pt-[18px]"><div><h2 class="text-[17px] font-semibold tracking-[-0.01em]">{tr('Delete provider?')}</h2><p class="mt-0.5 text-xs leading-normal text-muted">{tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: store.deleteTarget?.name ?? tr('this combo') })}</p></div></div>
  <div class="flex flex-wrap justify-end gap-2 px-5 py-3.5">
    <button class="h-[var(--control-height)] rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3 text-xs text-ink hover:bg-hover" type="button" onclick={() => (store.deleteOpen = false)}>{tr('Cancel')}</button>
    <button class="h-[var(--control-height)] rounded-[var(--radius-control)] border border-fail/35 bg-fail/10 px-3 text-xs text-fail hover:bg-fail/15 disabled:opacity-50" type="button" onclick={() => void store.confirmDelete()} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete provider')}</button>
  </div>
</dialog>
