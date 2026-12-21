<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import Input from "../../components/ui/Input.svelte";
  import SelectOptions from "../../components/ui/SelectOptions.svelte";
  import { GripVertical, LoaderCircle, Play } from '@lucide/svelte';
  import { WEIGHT_MAX, WEIGHT_MIN, normalizeWeight } from '../../lib/api';
  import type { Translate } from '../../lib/format';
  import type { TargetDraft, CombosStore } from './combos.store.svelte';
  import { MAX_COMBO_NAME_LENGTH } from './combo.types';
  import ComboTargetModelSelect from './ComboTargetModelSelect.svelte';
  import ComboTargetSelect from './ComboTargetSelect.svelte';

  let { store, tr }: { store: CombosStore; tr: Translate } = $props();
  let discardOpen = $state(false);
  const addTarget = () => store.addTarget();
  const removeTarget = (i: number) => store.removeTarget(i);
  const applyTargetSelection = (key: number, kind: 'provider' | 'combo', providerId: string, comboId: string) => store.applyTargetSelection(key, kind, providerId, comboId);
  const rowColumns = (kind: import('./combos.store.svelte').TargetKind) => store.rowColumns(kind);
  const handleDragStart = (e: DragEvent, key: number) => store.handleDragStart(e, key);
  const handleDragOver = (e: DragEvent, i: number) => store.handleDragOver(e, i);
  const handleDragEnd = () => store.handleDragEnd();
  const handleDragKeydown = (e: KeyboardEvent, i: number) => store.handleDragKeydown(e, i);
  const testTargetModel = (key: number) => store.testTargetModel(key);
  const actionButton = 'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-3.5 text-[13px] font-medium text-[var(--ink)] transition-colors enabled:hover:bg-[var(--hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-50';
  const primaryAction = actionButton + ' border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] enabled:hover:opacity-90';
  const dangerAction = actionButton + ' border-[color-mix(in_srgb,var(--fail)_34%,var(--rule))] bg-[var(--fail-bg)] text-[var(--fail)] enabled:hover:bg-[color-mix(in_srgb,var(--fail)_14%,var(--surface))]';
  const iconAction = 'grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-2)] transition-colors enabled:hover:bg-[var(--hover)] enabled:hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-45';
  const targetField = 'grid min-w-0 gap-1 max-[700px]:col-start-2';
  const targetLabel = 'text-[11px] font-semibold text-[var(--ink-2)]';

  function targetIssue(target: TargetDraft): string {
    if (target.kind === 'combo') return target.comboId ? '' : tr('Choose a combo to nest as this target.');
    if (!target.providerId || !target.model.trim()) return tr('Select a provider and model for this target.');
    return '';
  }

  function requestClose(): boolean {
    if (store.cfBusy) return false;
    if (!store.cfDirty) {
      store.closeComboDialog();
      return true;
    }
    discardOpen = true;
    return false;
  }

  function keepEditing(): void { discardOpen = false; }
  function discardChanges(): void {
    discardOpen = false;
    store.closeComboDialog();
  }
</script>

<Dialog copy={{ title: store.editingCombo ? tr('Edit combo') : tr('New combo'), kicker: '', closeLabel: tr('Close dialog') }}
  bind:open={store.comboDialogOpen}
  variant='drawer'
  class="combo-dialog grid grid-rows-[auto_minmax(0,1fr)] gap-3.5 overflow-hidden! p-[18px]"
  actions={{ onClose: requestClose }}
>
  <form class="modal-form combo-editor-form grid min-h-0 grid-rows-[minmax(0,1fr)_auto]" onsubmit={(e) => { e.preventDefault(); void store.saveCombo(); }}>
    <div class="combo-editor-body grid min-h-0 content-start gap-4 overflow-y-auto overscroll-contain pr-1">
      <p class="modal-description m-0 text-[11.5px] leading-normal text-[var(--ink-2)]">{tr('Chain provider targets with a routing strategy.')}</p>

      <div class="modal-fields combo-config-grid grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
        <label class="field prov-field-wide col-span-full">
          {tr('Combo name')}
          <Input bind:value={store.cfName} maxlength={MAX_COMBO_NAME_LENGTH} required placeholder={tr('e.g. smart-default')} />
          <small class="combo-char-count justify-self-end text-[11px] tabular-nums text-[var(--ink-3)]" aria-live="polite">{store.cfName.length}/{MAX_COMBO_NAME_LENGTH}</small>
        </label>
        <label class="field combo-config-col min-w-0">
          {tr('Routing strategy')}
          <SelectOptions bind:value={store.cfStrategy} items={store.strategyItems} display={{ ariaLabel: tr('Routing strategy') }} />
          <small class="text-[11.5px] leading-snug text-[var(--ink-2)]">{store.strategyHint}</small>
        </label>
        <label class="field combo-config-col min-w-0">
          {tr('Served model alias')}
          <Input value={store.editingCombo?.name ?? store.cfName} maxlength={120} placeholder={tr('e.g. auto or fast/*')} ariaLabel={tr('Served model alias')} readonly />
          <small class="text-[11.5px] leading-snug text-[var(--ink-2)]">{tr('The combo name is the model alias clients request.')}</small>
        </label>
        <label class="combo-retry-setting flex w-full cursor-pointer items-start gap-2 rounded-[10px] border border-[var(--rule)] bg-[var(--surface)] p-[9px_10px]">
          <Input type="checkbox" class="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" bind:checked={store.cfRetryUntilSuccess} />
          <span class="grid min-w-0 gap-[3px]">
            <strong class="text-xs font-semibold text-[var(--ink)]">{tr('Retry until success')}</strong>
            <small class="max-w-[62ch] text-[11.5px] leading-snug text-[var(--ink-2)]">{tr('Restart the combo after every target fails.')}</small>
            <small class="max-w-[62ch] text-[11.5px] leading-snug text-[var(--ink-2)]">{tr('A provider may have processed an earlier attempt; 400 and 413 stop retries.')}</small>
          </span>
        </label>
      </div>

      <section class="combo-targets-panel grid gap-2.5 rounded-[10px] border border-[var(--rule)] bg-[var(--surface-2)] p-3" aria-labelledby="combo-targets-title">
        <div class="combo-targets-head flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <strong id="combo-targets-title" class="text-xs font-semibold">{tr('Targets')}</strong>
          <span class="text-[11.5px] text-[var(--ink-2)]">{tr('Tries each target in order on failure.')}</span>
        </div>

        {#if store.cfTargets.length === 0}
          <p class="target-empty m-0 py-2.5 text-center text-xs text-[var(--ink-2)]">{tr('No targets configured')}</p>
        {/if}

        <div class="combo-target-rows grid gap-2" role="list">
          {#each store.cfTargets as target, i (target.key)}
            {@const issue = targetIssue(target)}
            <div
              role="listitem"
              class="combo-target-row {rowColumns(target.kind)} grid min-w-0 items-end gap-2 rounded-[9px] border border-[var(--rule)] bg-[var(--surface)] p-2 max-[700px]:grid-cols-[26px_minmax(0,1fr)] {issue ? 'border-l-[3px] border-l-[var(--fail)]' : ''} {store.dragKey === target.key ? 'opacity-45' : ''}"
              draggable="true"
              ondragstart={(event) => handleDragStart(event, target.key)}
              ondragover={(event) => handleDragOver(event, i)}
              ondrop={(event) => event.preventDefault()}
              ondragend={handleDragEnd}
            >
              <button
                type="button"
                class="target-drag-handle grid h-8 w-[26px] cursor-grab place-items-center rounded-[7px] border-0 bg-transparent p-0 text-[var(--ink-2)] active:cursor-grabbing hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus)]"
                aria-label={tr('Reorder targets')}
                title={tr('Drag to reorder targets')}
                onmousedown={() => (store.dragArmedKey = target.key)}
                onkeydown={(event) => handleDragKeydown(event, i)}
              >
                <GripVertical size={13} />
              </button>

              <div class="target-field-col {targetField}" aria-describedby={issue ? `target-error-${target.key}` : undefined}>
                <span class="target-field-label {targetLabel}">{tr(target.kind === 'combo' ? 'Combo target' : 'Provider')}</span>
                <ComboTargetSelect
                  providers={store.providerOptions}
                  combos={store.nestableCombos}
                  selection={{ kind: target.kind, providerId: target.providerId, comboId: target.comboId, targetKey: target.key }}
                  {tr}
                  actions={{ onTargetChange: applyTargetSelection }}
                />
              </div>

              {#if target.kind !== 'combo'}
                <div class="target-field-col {targetField}" aria-describedby={issue ? `target-error-${target.key}` : undefined}>
                  <span class="target-field-label {targetLabel}">{tr('Model')}</span>
                  <ComboTargetModelSelect
                    providerId={target.kind === 'provider' ? target.providerId : ''}
                    value={target.model}
                    disabledPlaceholder={target.kind === '' ? tr('Choose a target first.') : tr('Choose a provider first.')}
                    {tr}
                    onChange={(model) => (target.model = model)}
                  />
                </div>
              {/if}

              {#if target.kind === 'provider'}
                <Button
                  class="icon-action target-test-btn {iconAction} max-[700px]:col-start-2 max-[700px]:justify-self-start enabled:hover:bg-[var(--accent-tint)] enabled:hover:text-[var(--accent)]"
                  type="button"
                  title={tr('Test model')}
                  aria-label={tr('Test model {model}', { model: target.model || tr('target') })}
                  disabled={!target.providerId || !target.model.trim() || store.testingKey !== null}
                  onclick={() => void testTargetModel(target.key)}
                >
                  {#if store.testingKey === target.key}
                    <LoaderCircle size={14} class="spin" />
                  {:else}
                    <Play size={14} />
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

              <label class="switch max-[700px]:col-start-2 max-[700px]:justify-self-start" title={tr('Target enabled')}>
                <Input type="checkbox" bind:checked={target.enabled} />
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
              <Button class="icon-action danger {iconAction} max-[700px]:col-start-2 max-[700px]:justify-self-start" type="button" title={tr('Remove target')} aria-label={tr('Remove target')} onclick={() => removeTarget(i)}><svg class="icon"><use href="#i-trash" /></svg></Button>

              {#if issue}
                <p class="target-row-error [grid-column:2/-1] m-0 text-[11.5px] leading-snug text-[var(--fail)] max-[700px]:col-start-2" id={`target-error-${target.key}`} role="alert">{issue}</p>
              {/if}
            </div>
          {/each}
        </div>

        <Button class="{actionButton} target-add-btn justify-self-start" type="button" onclick={addTarget}>+ {tr('Add target')}</Button>
      </section>

      {#if store.cfError}<p class="form-error" role="alert">{store.cfError}</p>{/if}
    </div>

    <div class="modal-actions combo-editor-footer mt-3 flex flex-none flex-wrap justify-end gap-2 border-t border-[var(--rule)] pt-3.5">
      <Button class="{actionButton} combo-editor-cancel" type="button" onclick={requestClose}>{tr('Cancel')}</Button>
      <Button class="{primaryAction} combo-editor-save" type="submit" disabled={store.cfBusy}>
        {#if store.cfBusy}<LoaderCircle size={14} class="spin" />{/if}
        {store.cfBusy ? tr('Saving…') : tr('Save combo')}
      </Button>
    </div>
  </form>
</Dialog>

{#if discardOpen}
  <dialog class="modal" open role="alertdialog" aria-labelledby="discard-combo-title">
    <div class="modal-head"><div><h2 id="discard-combo-title">{tr('Discard unsaved changes?')}</h2><p>{tr('You have unsaved changes. Discard them and close?')}</p></div></div>
    <div class="modal-actions">
      <Button class="{actionButton}" type="button" onclick={keepEditing}>{tr('Keep editing')}</Button>
      <Button class="{dangerAction}" type="button" onclick={discardChanges}>{tr('Discard changes')}</Button>
    </div>
  </dialog>
{/if}
