<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { type Translate } from '../../lib/format';
  import { createSettingsGeneralStore } from './settings-general.store.svelte';

  interface Props { tr: Translate }
  let { tr }: Props = $props();
  const store = createSettingsGeneralStore(() => tr);
  let unmount = () => {};
  onMount(() => { void store.load(); unmount = () => {}; });
  onDestroy(() => unmount());
</script>

<div class="surface settings-card">
  <div class="sec-head"><div><h2>{tr('Gateway & logs')}</h2><p>{tr('Local listener address and request log lifecycle.')}</p></div><span class="badge badge--off">{tr('Local')}</span></div>
  <form onsubmit={(event) => { event.preventDefault(); void store.save(); }}>
    <div class="form-grid">
      <label class="field"><span>{tr('Listen host')} *</span><input class="input" type="text" bind:value={store.host} readonly /><small>{tr('Only loopback addresses are accepted.')}</small></label>
      <label class="field"><span>{tr('Listen port')} *</span><input class="input" type="number" bind:value={store.port} readonly /><small>{tr('TCP port from 1024 to 65535.')}</small></label>
      <label class="field"><span>{tr('Log retention (days)')} *</span><input class="input" type="number" min="1" max="365" step="1" bind:value={store.retention} /><small>{tr('Older logs are removed automatically.')}</small></label>
      <label class="field"><span>{tr('Maximum log rows')} *</span><input class="input" type="number" min="100" max="5000000" step="100" bind:value={store.maxRows} /><small>{tr('From 100 to 5,000,000 rows.')}</small></label>
    </div>
    {#if store.error}<p class="form-error" role="alert">{store.error}</p>{/if}
    <div class="save-bar" hidden={!store.dirty}>
      <span class="dirty-note"><span class="tab-dot"></span>{tr('Unsaved changes')}</span><span class="spacer"></span>
      <button class="btn" type="button" onclick={store.discard}>{tr('Discard')}</button>
      <button class="btn btn--solid" type="submit" disabled={store.saving}>{store.saving ? tr('Saving…') : tr('Save changes')}</button>
    </div>
  </form>
</div>
<div class="banner banner--info"><div class="banner-body"><strong>{tr('Current local endpoint')}:</strong><span class="mono">http://{store.host}:{store.port}/v1</span><p>{tr('Host and port changes require a restart of the ExoRoute process.')}</p></div></div>
{#if store.loading}<p class="empty">{tr('Loading…')}</p>{/if}
