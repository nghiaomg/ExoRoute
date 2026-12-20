<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { ProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; store: ProvidersStore }
  let { tr, store }: Props = $props();
</script>

<dialog class="modal" open={store.deleteOpen} onclose={() => (store.deleteOpen = false)}>
  <div class="modal-head"><div><h2>{tr('Delete provider?')}</h2><p>{tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: store.deleteTarget?.name ?? tr('this combo') })}</p></div></div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.deleteOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={() => void store.confirmDelete()} disabled={store.deleteBusy}>{store.deleteBusy ? tr('Deleting…') : tr('Delete provider')}</button></div>
</dialog>
