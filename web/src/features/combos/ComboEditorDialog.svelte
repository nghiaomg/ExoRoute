<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import Input from "../../components/ui/Input.svelte";
  import SelectOptions from "../../components/ui/SelectOptions.svelte";
  import { GripVertical, LoaderCircle, Zap } from '@lucide/svelte';
  import { WEIGHT_MAX, WEIGHT_MIN, normalizeWeight } from '../../lib/api';
  import type { Translate } from '../../lib/format';
  import type { CombosStore } from './combos.store.svelte';
  import ComboTargetModelSelect from './ComboTargetModelSelect.svelte';
  import ComboTargetSelect from './ComboTargetSelect.svelte';
  import './combo-editor.css';

  let { store, tr }: { store: CombosStore; tr: Translate } = $props();
  const addTarget = () => store.addTarget();
  const removeTarget = (i: number) => store.removeTarget(i);
  const applyTargetSelection = (key: number, kind: 'provider' | 'combo', providerId: string, comboId: string) => store.applyTargetSelection(key, kind, providerId, comboId);
  const rowColumns = (kind: import('./combos.store.svelte').TargetKind) => store.rowColumns(kind);
  const handleDragStart = (e: DragEvent, key: number) => store.handleDragStart(e, key);
  const handleDragOver = (e: DragEvent, i: number) => store.handleDragOver(e, i);
  const handleDragEnd = () => store.handleDragEnd();
  const handleDragKeydown = (e: KeyboardEvent, i: number) => store.handleDragKeydown(e, i);
  const testTargetModel = (key: number) => store.testTargetModel(key);
</script>

<!-- Create / edit combo -->
<Dialog copy={{ title: store.editingCombo ? tr('Edit combo') : tr('New combo'), kicker: '', closeLabel: tr('Close dialog') }} 
  bind:open={store.comboDialogOpen}
 
 
  variant='wide'
 
  class="combo-dialog"
  actions={{ onClose: () => { store.cfError = ''; } }}
>
  <form class="modal-form combo-editor-form" onsubmit={(e) => { e.preventDefault(); void store.saveCombo(); }}>
    <div class="combo-editor-body">
    <p class="modal-description">{tr('Chain provider targets with a routing strategy.')}</p>
    <div class="modal-fields grid-cols-2! max-nav:grid-cols-1! combo-config-grid">
      <label class="field prov-field-wide">
        {tr('Combo name')}
        <Input bind:value={store.cfName} maxlength={60} required placeholder={tr('e.g. smart-default')} />
      </label>
      <label class="field combo-config-col">
        {tr('Routing strategy')}
        <SelectOptions
         
          bind:value={store.cfStrategy}
          items={store.strategyItems}
        display={{ ariaLabel: tr('Routing strategy') }} />
        <small class="mt-1 block text-xs leading-normal text-muted">{store.strategyHint}</small>
      </label>
      <label class="field combo-config-col">
        {tr('Served model alias')}
        <Input bind:value={store.cfName} maxlength={60} placeholder={tr('e.g. auto or fast/*')} ariaLabel={tr('Served model alias')} />
        <small class="mt-1 block text-xs leading-normal text-muted">{tr('The combo name is the model alias clients request, so this is the same field as Combo name.')}</small>
      </label>
      <label class="combo-retry-setting">
        <Input type="checkbox" bind:checked={store.cfRetryUntilSuccess} />
        <span>
          <strong>{tr('Retry until success')}</strong>
          <small>{tr('After all targets fail, the combo restarts within a bounded retry budget. A provider may have processed an earlier attempt, so retries can re-bill. HTTP 400 and 413 stop retries.')}</small>
        </span>
      </label>
    </div>

    <div class="grid gap-2.5 rounded-[13px] border border-line bg-db-tint p-3.5">
      <div class="flex items-baseline gap-2.5">
        <strong class="text-xs font-semibold text-ink">{tr('Targets')}</strong>
        <span class="text-muted text-xs">{tr('Tries each target in order on failure.')}</span>
      </div>
      <div class="combo-target-rows grid gap-2 max-nav:overflow-x-auto" role="list">
        {#each store.cfTargets as target, i (target.key)}
          <div
            role="listitem"
            class="combo-target-row {rowColumns(target.kind)} grid gap-2 items-center min-w-0 max-nav:min-w-[680px] [&>div]:min-w-0"
            class:is-dragging={store.dragKey === target.key}
            draggable="true"
            ondragstart={(event) => handleDragStart(event, target.key)}
            ondragover={(event) => handleDragOver(event, i)}
            ondrop={(event) => event.preventDefault()}
            ondragend={handleDragEnd}
          >
            <button
              type="button"
              class="target-drag-handle"
              aria-label={tr('Reorder targets')}
              title={tr('Drag to reorder targets')}
              onmousedown={() => (store.dragArmedKey = target.key)}
              onkeydown={(event) => handleDragKeydown(event, i)}
            >
              <GripVertical size={13} />
            </button>
            <ComboTargetSelect
              providers={store.providerOptions}
              combos={store.nestableCombos}
              selection={{ kind: target.kind, providerId: target.providerId, comboId: target.comboId, targetKey: target.key }}
              {tr}
              actions={{ onTargetChange: applyTargetSelection }}
            />
            {#if target.kind !== 'combo'}
              <ComboTargetModelSelect
                providerId={target.kind === 'provider' ? target.providerId : ''}
                value={target.model}
                disabledPlaceholder={target.kind === '' ? tr('Choose a target first.') : tr('Choose a provider first.')}
                {tr}
                onChange={(model) => (target.model = model)}
              />
            {/if}
            {#if target.kind === 'provider'}
              <Button
                class="icon-action target-test-btn"
                type="button"
                title={tr('Test model')}
                aria-label={tr('Test model {model}', { model: target.model || tr('target') })}
                disabled={!target.providerId || !target.model.trim() || store.testingKey !== null}
                onclick={() => void testTargetModel(target.key)}
              >
                {#if store.testingKey === target.key}
                  <LoaderCircle size={14} class="spin" />
                {:else}
                  <Zap size={14} />
                {/if}
              </Button>
            {/if}
            {#if store.cfStrategy === 'weighted'}
              <Input
                type="number"
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                step="1"
                class="tabular-nums"
                ariaLabel={tr('Weight for target {number}', { number: i + 1 })}
                title={tr('Relative selection weight, {min} to {max}', { min: WEIGHT_MIN, max: WEIGHT_MAX })}
                value={target.weight}
                oninput={(event) => (target.weight = normalizeWeight(event.currentTarget.valueAsNumber))}
              />
            {/if}
            <label class="switch" title={tr('Target enabled')}>
              <Input type="checkbox" bind:checked={target.enabled} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
            <Button class="icon-action danger" type="button" title={tr('Remove target')} aria-label={tr('Remove target')} onclick={() => removeTarget(i)}><svg class="icon"><use href="#i-trash" /></svg></Button>
          </div>
        {/each}
      </div>
      <Button class="page-action w-full justify-center" type="button" onclick={addTarget}>
        <svg class="icon"><use href="#i-plus" /></svg>
        {tr('Add target')}
      </Button>
    </div>

    {#if store.cfError}<p class="form-error" role="alert">{store.cfError}</p>{/if}
    </div>
    <div class="modal-actions combo-editor-footer">
      <Button class="page-action" type="button" data-close-modal>{tr('Cancel')}</Button>
      <Button class="page-action primary" type="submit" disabled={store.cfBusy}>{store.cfBusy ? tr('Saving…') : tr('Save combo')}</Button>
    </div>
  </form>
</Dialog>
