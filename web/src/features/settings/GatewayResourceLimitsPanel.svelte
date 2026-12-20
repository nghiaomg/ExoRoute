<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { CircleHelp, LoaderCircle, Save, SlidersHorizontal } from '@lucide/svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import ContinuityGuideDialog from './ContinuityGuideDialog.svelte';
  import { type Translate } from '../../lib/format';
  import { createResourceLimitsStore } from './resource-limits.store.svelte';

  let { tr, refreshToken = 0 }: { tr: Translate; refreshToken?: number } = $props();
  const store = createResourceLimitsStore(() => tr);
  $effect(() => { store.setRefreshToken(refreshToken); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
</script>

<section class="grid min-w-0 gap-2.5 rounded-[10px] border border-[var(--rule)] bg-surface px-5 py-[18px]">
  <div class="flex items-center gap-2.5">
    <span class="grid size-7 place-items-center rounded-lg bg-[var(--accent-tint)] text-warn"><SlidersHorizontal size={17} /></span>
    <div>
      <h2>{tr('Gateway resource limits')}</h2>
    </div>
  </div>

  {#if store.busy === 'loading' && store.limits === null}
    <div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" aria-live="polite"><LoaderCircle size={15} class="spin" />{tr('Loading resource limits…')}</div>
  {:else if store.errorMessage && store.limits === null}
    <div class="rounded-lg bg-[var(--fail-bg)] px-2.5 py-2 text-[12.5px] text-fail" role="alert">
      <span>{store.errorMessage}</span>
      <Button class="secondary-button compact" type="button" onclick={store.load}>{tr('Retry')}</Button>
    </div>
  {:else if store.limits}
    <div class="grid gap-3">
      {#if store.errorMessage}
        <div class="rounded-lg bg-[var(--fail-bg)] px-2.5 py-2 text-[12.5px] text-fail" role="alert">
          <span>{store.errorMessage}</span>
          {#if store.reloadConflict}<Button class="secondary-button compact" type="button" onclick={store.load}>{tr('Reload latest settings')}</Button>{/if}
        </div>
      {/if}
      {#if store.successMessage}<div class="rounded-lg bg-[var(--ok-bg)] px-2.5 py-2 text-[12.5px] text-ok" role="status">{store.successMessage}</div>{/if}

      <form class="grid gap-3" onsubmit={store.save}>
        <div class="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
          <label class="min-w-0" for="gateway-body-limit">
            <span>{tr('Gateway request body')}</span>
            <span class="min-w-0"><Input id="gateway-body-limit" class="tabular-nums" type="number" min="1" max="16" step="1" bind:value={store.draft.gateway_body_limit_mib} disabled={store.busy !== ''} /><small>MiB</small></span>
          </label>
          <div class="min-w-0">
            <SelectOptions
             
              items={store.bodyProcessingItems}
              value={`${store.draft.gateway_body_processing_concurrency}`}
             
              class="min-w-0"
              onValueChange={(next) => (store.draft.gateway_body_processing_concurrency = Number(next))}
            display={{ label: tr('Concurrent bodies being processed'), disabled: store.busy !== '' }} />
          </div>
          <label class="min-w-0" for="sse-frame-limit">
            <span>{tr('SSE frame size')}</span>
            <span class="min-w-0"><Input id="sse-frame-limit" class="tabular-nums" type="number" min="0" step="1" bind:value={store.draft.sse_frame_limit_kib} disabled={store.busy !== ''} /><small>KiB</small></span>
          </label>
          <label class="min-w-0" for="sse-buffer-limit">
            <span>{tr('SSE buffer size')}</span>
            <span class="min-w-0"><Input id="sse-buffer-limit" class="tabular-nums" type="number" min="0" step="1" bind:value={store.draft.sse_buffer_limit_kib} disabled={store.busy !== ''} /><small>KiB</small></span>
          </label>
          <label class="min-w-0" for="provider-concurrency-limit">
            <span>{tr('Concurrent requests per provider')}</span>
            <span class="min-w-0"><Input id="provider-concurrency-limit" class="tabular-nums" type="number" min="0" max="32" step="1" bind:value={store.draft.provider_max_concurrency} disabled={store.busy !== ''} /><small>{tr('requests')}</small></span>
          </label>
          <label class="min-w-0" for="stream-continuity-concurrency-limit">
            <span>{tr('Concurrent continuity tasks')}</span>
            <span class="min-w-0"><Input id="stream-continuity-concurrency-limit" class="tabular-nums" type="number" min="1" max="64" step="1" bind:value={store.draft.stream_continuity_max_concurrency} disabled={store.busy !== ''} /><small>{tr('tasks')}</small></span>
          </label>
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs text-muted">
                {tr('Stream continuity')}
              </span>
              <Button
                type="button"
                class="inline-flex items-center gap-1.5"
                title={tr('Learn more about stream continuity')}
                aria-label={tr('Learn more about stream continuity')}
                onclick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  store.continuityHelpOpen = true;
                }}
              >
                <CircleHelp size={14} />
              </Button>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Checkbox
                checked={store.draft.stream_continuity_enabled}
                disabled={store.busy !== ''}
                ariaLabel={tr('Enable stream continuity')}
                onCheckedChange={(checked) => (store.draft.stream_continuity_enabled = checked === true)}
              />
              <strong>{tr(store.draft.stream_continuity_enabled ? 'Enabled' : 'Disabled')}</strong>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button class="primary-button" type="submit" disabled={store.busy !== '' || !store.draftIsValid || !store.hasChanges}>
            {#if store.busy === 'saving'}<LoaderCircle size={14} class="spin" />{tr('Saving…')}{:else}<Save size={14} />{tr('Save settings')}{/if}
          </Button>
           {#if !store.draftIsValid}<span class="rounded-lg bg-[var(--fail-bg)] px-2.5 py-2 text-[12.5px] text-fail">{tr('Set 0 for unlimited, or ensure the finite buffer is at least the finite frame size.')}</span>{/if}
        </div>
      </form>
    </div>
  {/if}
</section>

<Dialog copy={{ title: tr('Confirm unlimited processing'), kicker: tr('Resource limit warning'), closeLabel: tr('Close dialog') }} 
  open={store.unlimitedWarningOpen}
 
 
 
  actions={{ onClose: store.cancelUnlimitedWarnings }}
>
  <div class="modal-form">
    <div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{tr('Unlimited processing removes the separate body and SSE frame concurrency cap. Body and stream-size limits and the overall gateway/provider limits still apply, but high traffic can increase CPU and memory use enough to exhaust this device.')}</div>
    <p class="modal-description">{tr('Apply unlimited body and SSE processing now?')}</p>
    <div class="modal-actions">
      <Button type="button" class="secondary-button" onclick={store.cancelUnlimitedWarnings}>{tr('Cancel')}</Button>
      <Button type="button" class="primary-button" onclick={store.confirmUnlimitedProcessing}>{tr('Apply unlimited processing')}</Button>
    </div>
  </div>
</Dialog>

<Dialog copy={{ title: tr('Confirm unlimited provider concurrency'), kicker: tr('Resource limit warning'), closeLabel: tr('Close dialog') }} 
  open={store.unlimitedProviderWarningOpen}
 
 
 
  actions={{ onClose: store.cancelUnlimitedWarnings }}
>
  <div class="modal-form">
    <div class="rounded-lg bg-surface-sunken px-2.5 py-2 text-[12.5px] text-muted" role="alert">{tr('Unlimited per-provider concurrency removes the per-provider request cap. A single provider can consume all available gateway capacity and exhaust RAM, CPU, or file descriptors. Overall gateway concurrency, API-key rate limits, body and SSE limits, timeouts, and circuit breakers still apply.')}</div>
    <p class="modal-description">{tr('Apply unlimited concurrency for each provider now?')}</p>
    <div class="modal-actions">
      <Button type="button" class="secondary-button" onclick={store.cancelUnlimitedWarnings}>{tr('Cancel')}</Button>
      <Button type="button" class="primary-button" onclick={store.confirmUnlimitedProviderConcurrency}>{tr('Apply unlimited provider concurrency')}</Button>
    </div>
  </div>
</Dialog>

<ContinuityGuideDialog
  {tr}
  open={store.continuityHelpOpen}
  onClose={() => { store.continuityHelpOpen = false; }}
  continuityCapacity={store.limits?.active.stream_continuity_max_concurrency ?? 16}
/>
