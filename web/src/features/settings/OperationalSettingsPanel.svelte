<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { LoaderCircle } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import { type Translate } from '../../lib/format';
  import { createOperationalSettingsStore } from './operational-settings.store.svelte';

  let { tr, refreshToken = 0 }: { tr: Translate; refreshToken?: number } = $props();
  const store = createOperationalSettingsStore(() => tr);
  $effect(() => { store.setRefreshToken(refreshToken); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });

  const upstreamFields = [
    { key: 'server_retry_max_attempts', label: 'Maximum upstream retry attempts', min: 0, max: 10 },
    { key: 'server_retry_delay_first_ms', label: 'First retry delay (ms)', min: 0, max: 60000 },
    { key: 'server_retry_delay_second_ms', label: 'Second retry delay (ms)', min: 0, max: 60000 },
    { key: 'continuity_replay_bytes_per_run_mib', label: 'Replay per run (MiB)', min: 1, max: 1024 },
    { key: 'continuity_replay_bytes_total_mib', label: 'Total replay (MiB)', min: 1, max: 4096 },
  ] as const;
</script>

{#if store.busy === 'loading' && store.snapshot === null}
  <p class="empty">{tr('Loading operational settings…')}</p>
{:else if store.errorMessage && store.snapshot === null}
  <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div><button class="btn btn--sm" type="button" onclick={store.load}>{tr('Retry')}</button></div>
{:else if store.snapshot}
  <form class="settings-shell" onsubmit={store.save}>
    <section class="surface settings-card">
      <div class="sec-head"><div><h2>{tr('Timeouts & circuit breaker')}</h2><p>{tr('Connection timeouts, request handling and automatic provider circuit breaking.')}</p></div></div>
      <div class="form-grid form-grid--3">
        {#each store.coreTimeoutFields as field (field.key)}
          <label class="field"><span>{tr(field.labelKey)} *</span><input class="input" type="number" min={field.min} max={field.max} bind:value={store.draft[field.key]} /><small>{field.hintKey ? tr(field.hintKey) : ''}</small></label>
        {/each}
        <div class="field span-2"><span class="field-label">{tr('Circuit breaker')}</span><label class="switch"><input type="checkbox" bind:checked={store.draft.circuit_breaker_enabled} /><span class="switch-track"><span class="switch-thumb"></span></span><span>{tr('Enable automatic circuit breaker')}</span></label></div>
        {#each store.coreLimitFields.slice(0, 2) as field (field.key)}
          <label class="field"><span>{tr(field.labelKey)} *</span><input class="input" type="number" min={field.min} max={field.max} bind:value={store.draft[field.key]} /></label>
        {/each}
      </div>
    </section>

    <section class="surface settings-card">
      <div class="sec-head"><div><h2>{tr('Gateway & admin limits')}</h2><p>{tr('Concurrent requests and admin API throttling.')}</p></div></div>
      <div class="form-grid form-grid--3">
        {#each store.coreLimitFields.slice(2, 6) as field (field.key)}
          <label class="field"><span>{tr(field.labelKey)} *</span><input class="input" type="number" min={field.min} max={field.max} bind:value={store.draft[field.key]} /><small>{field.hintKey ? tr(field.hintKey) : ''}</small></label>
        {/each}
      </div>
    </section>

    <section class="surface settings-card">
      <div class="sec-head"><div><h2>{tr('Gateway key token bucket')}</h2><p>{tr('Per-key rate limiting for gateway credentials.')}</p></div></div>
      <div class="form-grid form-grid--3">
        {#each store.coreLimitFields.slice(6, 9) as field (field.key)}
          <label class="field"><span>{tr(field.labelKey)} *</span><input class="input" type="number" min={field.min} max={field.max} bind:value={store.draft[field.key]} /></label>
        {/each}
      </div>
    </section>

    <section class="surface settings-card">
      <div class="sec-head"><div><h2>{tr('Retries & stream replay')}</h2><p>{tr('Server retry attempts and stream replay buffers.')}</p></div></div>
      <div class="form-grid form-grid--3">
        {#each upstreamFields as field (field.key)}
          <label class="field"><span>{tr(field.label)} *</span><input class="input" type="number" min={field.min} max={field.max} value={store.draft.upstream[field.key]} oninput={(event) => store.updateUpstream(field.key, event)} /></label>
        {/each}
      </div>
    </section>

    {#if store.errorMessage}<div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.errorMessage}</p></div>{#if store.reloadConflict}<button class="btn btn--sm" type="button" onclick={store.reloadLatest}>{tr('Reload latest settings')}</button>{/if}</div>{/if}
    {#if store.successMessage}<div class="banner banner--ok" role="status"><div class="banner-body"><p>{store.successMessage}</p></div></div>{/if}
    <div class="save-bar" hidden={!store.hasChanges}>
      <span class="dirty-note"><span class="tab-dot"></span>{tr('Unsaved changes')}</span><span class="spacer"></span>
      <button class="btn" type="button" onclick={store.resetToEnvironment} disabled={!store.snapshot.overridden}>{tr('Reset to default')}</button>
      <button class="btn btn--solid" type="submit" disabled={store.busy !== '' || !store.draftIsValid}>{#if store.busy === 'saving'}<LoaderCircle size={14} class="spin" />{/if}{tr('Save changes')}</button>
    </div>
  </form>
{/if}

<Dialog copy={{ title: tr('Confirm unlimited gateway concurrency'), closeLabel: tr('Close dialog') }} open={store.unlimitedWarningOpen} actions={{ onClose: () => store.unlimitedWarningOpen = false }}>
  <div class="modal-form"><div class="resource-limits-notice" role="alert">{tr('Unlimited gateway concurrency removes the process-wide cap.')}</div><div class="modal-actions"><button class="btn" type="button" onclick={() => store.unlimitedWarningOpen = false}>{tr('Cancel')}</button><button class="btn btn--solid" type="button" onclick={store.confirmUnlimited}>{tr('Apply unlimited gateway concurrency')}</button></div></div>
</Dialog>
