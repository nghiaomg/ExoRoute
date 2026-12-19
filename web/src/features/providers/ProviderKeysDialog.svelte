<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { ProvidersStore } from './providers.store.svelte';

  interface Props { tr: Translate; store: ProvidersStore }
  let { tr, store }: Props = $props();
</script>

<dialog class="modal" open={store.keysOpen} onclose={() => (store.keysOpen = false)}>
  <div class="modal-head"><div><h2>{tr('API keys')}</h2><p>{tr('Credentials for')} {store.keysProvider?.name ?? tr('provider')}</p></div></div>
  <div class="modal-body">
    {#if store.keysLoading}<p class="form-note">{tr('Loading keys…')}</p>{:else if store.keys.length === 0}<p class="form-note">{tr('No keys configured.')}</p>{:else}
      {#each store.keys as key (key.id)}<div class="card"><div class="card-head"><div class="card-title">{key.name || tr('Unnamed key')}</div><button class="btn btn--sm btn--danger" type="button" title={tr('Remove key')} onclick={() => store.removeKey(key)}>×</button></div><p class="card-sub">{key.enabled ? (key.invalid ? tr('marked invalid') : tr('healthy')) : tr('disabled')} · {store.fmtLastUsed(key)}</p></div>{/each}
    {/if}
    <form onsubmit={(event) => { event.preventDefault(); void store.addKey(); }}><label class="field"><span>{tr('Paste a new API key…')}</span><input class="input" type="password" bind:value={store.newKey} autocomplete="off" /></label><button class="btn btn--solid" type="submit" disabled={store.keyBusy || !store.newKey.trim()}>{store.keyBusy ? tr('Testing…') : tr('Add key')}</button></form>
  </div>
  <div class="modal-actions"><button class="btn" type="button" onclick={() => (store.keysOpen = false)}>{tr('Close')}</button></div>
</dialog>
