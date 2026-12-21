<script lang="ts">
  import { onDestroy } from 'svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { CombosStore } from './combos.store.svelte';
  import type { Translate } from '../../lib/format';
  import type { ComboPreview, GatewayCombo, Protocol } from '../../lib/types';

  let { combo, store, tr, onClose }: { combo: GatewayCombo; store: CombosStore; tr: Translate; onClose: () => void } = $props();
  let open = $state(true);
  let protocol = $state<Protocol>('chat_completions');
  let preview = $state<ComboPreview | null>(null);
  let busy = $state(false);
  let error = $state('');
  let active: AbortController | undefined;
  const stateLabel = {
    ready: 'Routing candidates',
    disabled: 'This combo is disabled.',
    unsupported_protocol: 'This combo does not accept the selected protocol.',
    invalid_targets: 'This combo has invalid nested targets.',
    no_targets: 'No enabled targets for this protocol.',
  };

  function load(id: string, selected: Protocol): void {
    active?.abort();
    const controller = new AbortController();
    active = controller;
    busy = true;
    error = '';
    preview = null;
    void store.loadPreview(id, selected, controller.signal).then((result) => {
      if (!controller.signal.aborted) preview = result;
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : tr('Update failed');
    }).finally(() => {
      if (!controller.signal.aborted) busy = false;
    });
  }

  $effect(() => load(combo.id, protocol));
  onDestroy(() => active?.abort());
</script>

<Dialog bind:open copy={{ title: tr('Test combo {name}', { name: combo.name }), closeLabel: tr('Close dialog') }} ariaLabelledBy="combo-preview-title" actions={{ onClose }}>
  <div class="modal-body">
    <p class="small muted">{tr('Preview routing without calling providers. Live target order and availability can vary.')}</p>
    <label class="field">
      <span>{tr('Protocol')}</span>
      <select class="select" bind:value={protocol}>
        <option value="chat_completions">Chat Completions</option>
        <option value="responses">Responses</option>
        <option value="messages">Anthropic Messages</option>
      </select>
    </label>
    <div aria-live="polite">
      {#if busy}
        <p>{tr('Loading')}</p>
      {:else if error}
        <p class="form-error" role="alert">{error}</p>
      {:else if preview}
        {#each preview.targets as target, index (index)}
          <div class="test-step">
            <span class="test-step-icon">{index + 1}</span>
            <div class="test-step-main">
              <div class="mono">{target.model}</div>
              <div class="small muted">{store.providerNameById.get(target.provider_id) ?? target.provider_id}</div>
            </div>
            {#if target.weight !== null}<span class="chip">{target.weight}</span>{/if}
          </div>
        {/each}
        <p class="strategy-hint">{tr(stateLabel[preview.state])}</p>
      {/if}
    </div>
  </div>
  <div class="modal-actions combo-dialog-actions">
    <button class="btn btn--ghost" type="button" disabled={busy} onclick={() => load(combo.id, protocol)}>{tr('Run again')}</button>
    <span class="spacer"></span>
    <button class="btn" type="button" onclick={onClose}>{tr('Close')}</button>
  </div>
</Dialog>
