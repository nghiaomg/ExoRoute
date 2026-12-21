<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import Input from "../../components/ui/Input.svelte";
  import SelectOptions from "../../components/ui/SelectOptions.svelte";
  import { LoaderCircle, Play, Trash2 } from '@lucide/svelte';
  import { WEIGHT_MAX, WEIGHT_MIN, normalizeWeight } from '../../lib/api';
  import type { Translate } from '../../lib/format';
  import type { TargetDraft, CombosStore } from './combos.store.svelte';
  import { MAX_COMBO_NAME_LENGTH, MAX_COMBO_TARGETS } from './combo.types';
  import ComboTargetModelSelect from './ComboTargetModelSelect.svelte';
  import ComboTargetSelect from './ComboTargetSelect.svelte';

  let { store, tr }: { store: CombosStore; tr: Translate } = $props();
  let discardOpen = $state(false);
  const addTarget = () => store.addTarget();
  const removeTarget = (i: number) => store.removeTarget(i);
  const applyTargetSelection = (key: number, kind: 'provider' | 'combo', providerId: string, comboId: string) => store.applyTargetSelection(key, kind, providerId, comboId);
  const handleDragStart = (e: DragEvent, key: number) => store.handleDragStart(e, key);
  const handleDragOver = (e: DragEvent, i: number) => store.handleDragOver(e, i);
  const handleDragEnd = () => store.handleDragEnd();
  const handleDragKeydown = (e: KeyboardEvent, i: number) => store.handleDragKeydown(e, i);
  const testTargetModel = (key: number) => store.testTargetModel(key);
  const iconAction = 'grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-2)] transition-colors enabled:hover:bg-[var(--hover)] enabled:hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-45';
  const targetField = 'grid min-w-0 gap-1';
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
  variant="drawer"
  ariaLabelledBy="combo-editor-title"
  class="combo-dialog"
  actions={{ onClose: requestClose }}
>
  <form class="modal-form combo-editor-form grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]" onsubmit={(e) => { e.preventDefault(); void store.saveCombo(); }}>
    <div class="modal-body combo-editor-body grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-x-hidden overflow-y-auto overscroll-contain">
      <p class="modal-description m-0 text-[11.5px] leading-normal text-[var(--ink-2)]">{tr('The combo name is the model alias clients request.')}</p>
      <div class="field-row combo-config-grid grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
        <label class="field min-w-0">
          {tr('Combo name')}
          <Input bind:value={store.cfName} maxlength={Math.max(MAX_COMBO_NAME_LENGTH, store.editingCombo?.name.length ?? 0)} required placeholder={tr('e.g. smart-default')} />
          <small class="combo-char-count justify-self-end text-[11px] tabular-nums text-[var(--ink-3)]">{store.cfName.length}/{Math.max(MAX_COMBO_NAME_LENGTH, store.editingCombo?.name.length ?? 0)}</small>
        </label>
        <div class="field min-w-0">
          <span>{tr('Routing strategy')}</span>
          <SelectOptions bind:value={store.cfStrategy} items={store.strategyItems} display={{ ariaLabel: tr('Routing strategy') }} />
          <label class="check"><Input type="checkbox" bind:checked={store.cfEnabled} /> <span>{tr('Enabled')}</span></label>
        </div>
      </div>
      <p class="strategy-hint m-0">{store.strategyHint}</p>
      <label class="field">
        <span>{tr('Description')}</span>
        <textarea bind:value={store.cfDescription} rows="2" maxlength="200"></textarea>
      </label>
      <label class="combo-retry-setting flex min-w-0 cursor-pointer items-center gap-2" title={tr('A provider may have processed an earlier attempt; 400 and 413 stop retries.')}>
        <Input type="checkbox" class="size-4 shrink-0 accent-[var(--accent)]" bind:checked={store.cfRetryUntilSuccess} />
        <span class="text-[12px] font-medium text-[var(--ink)]">{tr('Retry until success')}</span>
      </label>
      <section class="combo-targets-panel grid grid-cols-[minmax(0,1fr)] gap-2.5" aria-labelledby="combo-targets-title">
        <div class="row row--between flex-wrap">
          <strong id="combo-targets-title" class="field-label">{tr('Targets')}</strong>
          <button class="btn btn--sm target-add-btn" type="button" disabled={store.cfTargets.length >= MAX_COMBO_TARGETS} onclick={addTarget}>+ {tr('Add target')}</button>
        </div>

        {#if store.cfTargets.length === 0}
          <p class="target-empty m-0 py-2.5 text-center text-xs text-[var(--ink-2)]">{tr('No targets configured')}</p>
        {/if}

        <div class="combo-target-rows grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" role="list">
          {#each store.cfTargets as target, i (target.key)}
            {@const issue = targetIssue(target)}
            <div
              role="listitem"
              class="combo-target-row grid min-w-0 items-end gap-2 rounded-[10px] border border-[var(--rule)] bg-[var(--surface-2)] p-2 {issue ? 'border-l-[3px] border-l-[var(--fail)]' : ''} {store.dragKey === target.key ? 'opacity-45' : ''}"
              class:combo-target-nested={target.kind === 'combo'}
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
                <span class="target-order">{i + 1}</span>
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

              <label class="field">
                <span>{tr('Priority')}</span>
                <input class="input" type="number" min="0" max="4294967295" step="1" required bind:value={target.priority} />
              </label>
              <div class="combo-target-controls">
              {#if store.cfStrategy === 'weighted' && target.kind !== 'combo'}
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

              {#if target.kind === 'provider'}
                <Button
                  class="icon-action target-test-btn {iconAction} enabled:hover:bg-[var(--accent-tint)] enabled:hover:text-[var(--accent)]"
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

              <label class="switch" title={tr('Target enabled')}>
                <Input type="checkbox" bind:checked={target.enabled} />
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
              <Button class="icon-action danger {iconAction}" type="button" title={tr('Remove target')} aria-label={tr('Remove target')} onclick={() => removeTarget(i)}><Trash2 size={14} /></Button>

              </div>

              {#if issue}
                <p class="target-row-error [grid-column:2/-1] m-0 text-[11.5px] leading-snug text-[var(--fail)] [overflow-wrap:anywhere]" id={`target-error-${target.key}`} role="alert">{issue}</p>
              {/if}
            </div>
          {/each}
        </div>

        <small class="muted">{tr('Lower priority numbers are tried first.')}</small>
      </section>

      {#if store.cfError}<p class="form-error" role="alert">{store.cfError}</p>{/if}
    </div>

    <div class="modal-actions combo-editor-footer">
      <button class="btn combo-editor-cancel" type="button" onclick={requestClose}>{tr('Cancel')}</button>
      <button class="btn btn--solid combo-editor-save" type="submit" disabled={store.cfBusy}>
        {#if store.cfBusy}<LoaderCircle size={14} class="spin" />{/if}
        {store.cfBusy ? tr('Saving…') : tr('Save combo')}
      </button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={discardOpen} role="alertdialog" ariaLabelledBy="discard-combo-title"
  copy={{ title: tr('Discard unsaved changes?'), closeLabel: tr('Close dialog') }} actions={{ onClose: keepEditing }}>
  <div class="modal-body"><p>{tr('You have unsaved changes. Discard them and close?')}</p></div>
  <div class="modal-actions">
    <button class="btn" type="button" onclick={keepEditing}>{tr('Keep editing')}</button>
    <button class="btn btn--danger" type="button" onclick={discardChanges}>{tr('Discard changes')}</button>
  </div>
</Dialog>
