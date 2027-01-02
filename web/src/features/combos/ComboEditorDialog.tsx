import SelectOptions from '../../components/ui/SelectOptions';
import ComboQuotaRules from './ComboQuotaRules';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { LoaderCircle, Play, Trash2 } from 'lucide-solid';
import { COMBO_CLIENT_PROTOCOLS, WEIGHT_MAX, WEIGHT_MIN, normalizeWeight } from '../../lib/api';
import { labelProtocol } from '../../lib/format/labels';
import { modalLayer } from '../../lib/ui/modal-layer';
import type { Translate } from '../../lib/format';
import { buttonClass } from '../../components/ui/button-classes';
import type { CombosStore, TargetDraft } from './combos.store';
import { MAX_COMBO_NAME_LENGTH, MAX_COMBO_TARGETS } from './combo.types';
import { dialogHeadingClass, drawerHeadingClass, drawerOverlayClass, formErrorClass } from './ComboDialogs';
import ComboTargetModelSelectSolid from './ComboTargetModelSelect';
import ComboTargetSelectSolid from './ComboTargetSelect';

interface ComboEditorDialogSolidProps {
  store: CombosStore;
  tr: Translate;
}

const controlClass = 'min-h-[var(--control-height)] w-full rounded-control border border-rule bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-ink-2 focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';

export default function ComboEditorDialogSolid(props: ComboEditorDialogSolidProps) {
  const store = props.store;
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const [discardDialog, setDiscardDialog] = createSignal<HTMLDialogElement>();
  const [discardOpen, setDiscardOpen] = createSignal(false);
  let layer: ReturnType<typeof modalLayer> | undefined;
  let discardLayer: ReturnType<typeof modalLayer> | undefined;
  const nameLimit = () => Math.max(MAX_COMBO_NAME_LENGTH, store.editingCombo?.name.length ?? 0);

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: store.comboDialogOpen, handleDismiss: false, appendToBody: false });
    else layer.update({ open: store.comboDialogOpen, handleDismiss: false, appendToBody: false });
    element.dataset.preventClose = store.cfBusy ? 'true' : 'false';
  });
  createEffect(() => {
    const element = discardDialog();
    if (!element) return;
    if (!discardLayer) discardLayer = modalLayer(element, { open: discardOpen(), handleDismiss: false, appendToBody: false });
    else discardLayer.update({ open: discardOpen(), handleDismiss: false, appendToBody: false });
  });
  onCleanup(() => { layer?.destroy(); discardLayer?.destroy(); });

  function requestClose(): void {
    if (store.cfBusy) return;
    if (!store.cfDirty) {
      store.closeComboDialog();
      return;
    }
    setDiscardOpen(true);
  }
  function keepEditing(): void { setDiscardOpen(false); }
  function discardChanges(): void { setDiscardOpen(false); store.closeComboDialog(); }
  function targetIssue(target: TargetDraft): string {
    if (target.kind === 'combo') return target.comboId ? '' : props.tr('Choose a combo to nest as this target.');
    if (!target.providerId || !target.model.trim()) return props.tr('Select a provider and model for this target.');
    return '';
  }
  function handleDialogClick(event: MouseEvent): void {
    if (event.target === dialog()) { event.stopPropagation(); requestClose(); }
  }

  return (
    <>
      <dialog ref={setDialog} role="dialog" class={`modal modal--drawer ${drawerOverlayClass}`} aria-labelledby="combo-editor-title" data-drawer="true"
        onClick={handleDialogClick}
        onCancel={(event) => { event.preventDefault(); requestClose(); }}
        onClose={() => { if (store.comboDialogOpen && !store.cfBusy) requestClose(); }}>
        <div class="modal-card drawer-card combo-dialog max-w-[880px]!">
          <div class={drawerHeadingClass}>
            <div><h2 class="m-0 text-[17px] font-semibold" id="combo-editor-title">{store.editingCombo ? props.tr('Edit combo') : props.tr('New combo')}</h2></div>
            <button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={requestClose}>×</button>
          </div>
          <div class="drawer-body grid min-h-0 grid-cols-[minmax(0,1fr)] overflow-hidden">
            <form class="modal-form grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]" onSubmit={(event) => { event.preventDefault(); void store.saveCombo(); }}>
              <div class="modal-body m-0 grid min-h-0 min-w-0 content-start gap-4 overflow-x-hidden overflow-y-auto overscroll-contain p-0!">
                <p class="modal-description m-0 text-caption leading-normal text-muted">{props.tr('The combo name is the model alias clients request.')}</p>
                <div class="grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
                  <label class="grid min-w-0 content-start gap-1.5 text-xs font-medium text-ink">
                    {props.tr('Combo name')}
                    <input class={controlClass} value={store.cfName} maxlength={nameLimit()} required placeholder={props.tr('e.g. smart-default')} onInput={(event) => { store.cfName = event.currentTarget.value; }} />
                    <small class="justify-self-end text-micro tabular-nums text-ink-3">{store.cfName.length}/{nameLimit()}</small>
                  </label>
                  <div class="grid min-w-0 content-start gap-1.5 text-xs font-medium text-ink">
                    <label for="combo-strategy">{props.tr('Routing strategy')}</label>
                    <SelectOptions id="combo-strategy" class="w-full" display={{ ariaLabel: props.tr('Routing strategy') }} value={store.cfStrategy} items={store.strategyItems} onValueChange={(next) => { store.cfStrategy = next; }} />
                  </div>
                </div>
                <p class="m-0 rounded-lg border border-rule bg-surface-sunken px-3 py-2 text-xs leading-relaxed text-muted">{store.strategyHint}</p>
                <label class="grid gap-1.5 text-xs font-medium text-ink">
                  <span>{props.tr('Description')}</span>
                  <textarea class={`${controlClass} min-h-15 resize-y py-2`} aria-label={props.tr('Description')} value={store.cfDescription} rows={2} maxlength={200} onInput={(event) => { store.cfDescription = event.currentTarget.value; }} />
                </label>
                <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <label class="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" class="size-4 shrink-0 accent-accent" checked={store.cfEnabled} onChange={(event) => { store.cfEnabled = event.currentTarget.checked; }} />
                    <span class="text-xs font-medium text-ink">{props.tr('Enabled')}</span>
                  </label>
                  <label class="flex min-w-0 cursor-pointer items-center gap-2" title={props.tr('A provider may have processed an earlier attempt; 400 and 413 stop retries.')}>
                    <input type="checkbox" class="size-4 shrink-0 accent-accent" checked={store.cfRetryUntilSuccess} onChange={(event) => { store.cfRetryUntilSuccess = event.currentTarget.checked; }} />
                    <span class="text-xs font-medium text-ink">{props.tr('Retry until success')}</span>
                  </label>
                </div>
                <ComboQuotaRules store={store} tr={props.tr} controlClass={controlClass} />
                <fieldset class="grid min-w-0 gap-2 text-xs font-medium text-ink">
                  <legend class="mb-1">{props.tr('Accepted client protocols')}</legend>
                  <div class="flex flex-wrap gap-x-4 gap-y-2">
                    <For each={COMBO_CLIENT_PROTOCOLS}>{(protocol) => (
                      <label class="flex cursor-pointer items-center gap-2 font-normal">
                        <input type="checkbox" class="size-4 accent-accent" checked={store.cfAcceptedProtocols.includes(protocol)} onChange={(event) => {
                          const next = event.currentTarget.checked
                            ? [...store.cfAcceptedProtocols, protocol]
                            : store.cfAcceptedProtocols.filter((item) => item !== protocol);
                          store.cfAcceptedProtocols = COMBO_CLIENT_PROTOCOLS.filter((item) => next.includes(item));
                        }} />
                        <span>{labelProtocol(protocol, props.tr)}</span>
                      </label>
                    )}</For>
                  </div>
                </fieldset>

                <section class="grid grid-cols-[minmax(0,1fr)] gap-2.5" aria-labelledby="combo-targets-title">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <strong id="combo-targets-title" class="text-[12px] text-muted">{props.tr('Targets')}</strong>
                    <button class={buttonClass('default', 'sm')} type="button" disabled={store.cfTargets.length >= MAX_COMBO_TARGETS} onClick={store.addTarget}>+ {props.tr('Add target')}</button>
                  </div>
                  <Show when={store.cfTargets.length > 0} fallback={<p class="m-0 py-2.5 text-center text-xs text-muted">{props.tr('No targets configured')}</p>}>
                    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" role="list">
                      <For each={store.cfTargets}>{(target, index) => {
                        const issue = () => targetIssue(target);
                        return (
                          <div role="listitem" class={`combo-target-row grid min-w-0 items-end gap-2 rounded-[10px] border bg-surface-sunken p-2 max-[820px]:[&>*:not(:first-child)]:col-[2/-1] ${target.kind === 'combo' ? 'grid-cols-[26px_minmax(0,1fr)_minmax(54px,70px)_auto] max-[820px]:grid-cols-[26px_minmax(0,1fr)]' : 'grid-cols-[26px_minmax(0,1fr)_minmax(0,1.15fr)_minmax(54px,70px)_auto] max-[820px]:grid-cols-[26px_minmax(0,1fr)]'} ${issue() ? 'border-l-3 border-l-fail' : 'border-rule'} ${store.dragKey === target.key ? 'opacity-45' : ''}`}
                            aria-describedby={issue() ? `target-error-${target.key}` : undefined}
                            draggable="true"
                            onDragStart={(event) => store.handleDragStart(event, target.key)}
                            onDragOver={(event) => store.handleDragOver(event, index())}
                            onDrop={(event) => event.preventDefault()}
                            onDragEnd={store.handleDragEnd}>
                            <button type="button" class="grid h-8 w-6.5 cursor-grab place-items-center rounded-sm border-0 bg-transparent p-0 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] active:cursor-grabbing" aria-label={props.tr('Reorder targets')} title={props.tr('Drag to reorder targets')} onMouseDown={() => { store.dragArmedKey = target.key; }} onKeyDown={(event) => store.handleDragKeydown(event, index())}>
                              <span class="grid size-6 place-items-center rounded-sm border border-rule bg-surface font-mono text-micro font-semibold text-muted">{index() + 1}</span>
                            </button>
                            <div class="grid min-w-0 gap-1" aria-describedby={issue() ? `target-error-${target.key}` : undefined}>
                              <span class="text-micro font-semibold text-muted">{props.tr(target.kind === 'combo' ? 'Combo target' : 'Provider')}</span>
                              <ComboTargetSelectSolid
                                providers={store.providerOptions}
                                combos={store.nestableCombos}
                                selection={{ kind: target.kind, providerId: target.providerId, comboId: target.comboId, targetKey: target.key }}
                                tr={props.tr}
                                onTargetChange={store.applyTargetSelection}
                              />
                            </div>
                            <div class="grid min-w-0 gap-1" hidden={target.kind === 'combo'} aria-describedby={issue() ? `target-error-${target.key}` : undefined}>
                              <span class="text-micro font-semibold text-muted">{props.tr('Model')}</span>
                              <ComboTargetModelSelectSolid
                                getProviderId={() => target.kind === 'provider' ? target.providerId : ''}
                                getValue={() => target.model}
                                getDisabledPlaceholder={() => target.kind === '' ? props.tr('Choose a target first.') : props.tr('Choose a provider first.')}
                                tr={props.tr}
                                onChange={(model) => { target.model = model; }}
                              />
                            </div>
                            <label class="grid gap-1 text-micro font-semibold text-muted">
                              <span>{props.tr('Priority')}</span>
                              <input class={controlClass} type="number" min="0" max="4294967295" step="1" required value={target.priority ?? index() + 1} onInput={(event) => { target.priority = event.currentTarget.valueAsNumber; }} />
                            </label>
                            <div class="flex flex-wrap items-center justify-end gap-1.5">
                              <Show when={store.cfStrategy === 'weighted' && target.kind !== 'combo'}>
                                <input class={`${controlClass} w-16 px-2 tabular-nums`} type="number" min={WEIGHT_MIN} max={WEIGHT_MAX} step="1" aria-label={props.tr('Weight for target {number}', { number: index() + 1 })} title={props.tr('Relative selection weight, {min} to {max}', { min: WEIGHT_MIN, max: WEIGHT_MAX })} value={target.weight} onInput={(event) => { target.weight = normalizeWeight(event.currentTarget.valueAsNumber); }} />
                              </Show>
                              <Show when={target.kind === 'provider'}>
                                <button class="grid size-8 shrink-0 place-items-center rounded-lg border border-rule bg-surface text-muted transition-colors enabled:hover:bg-accent-tint enabled:hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-45" type="button" title={props.tr('Test model')} aria-label={props.tr('Test model {model}', { model: target.model || props.tr('target') })} disabled={!target.providerId || !target.model.trim() || store.testingKey !== null} onClick={() => void store.testTargetModel(target.key)}>
                                  {store.testingKey === target.key ? <LoaderCircle size={14} class="animate-spin" /> : <Play size={14} />}
                                </button>
                              </Show>
                              <label class="relative inline-flex h-7 w-11 cursor-pointer items-center" title={props.tr('Target enabled')}>
                                <input type="checkbox" class="peer sr-only" checked={target.enabled} aria-label={props.tr('Target enabled')} onChange={(event) => { target.enabled = event.currentTarget.checked; }} />
                                <span class="relative block h-5 w-9 rounded-full bg-track transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--focus-ring)] after:absolute after:start-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
                              </label>
                              <button class="grid size-8 shrink-0 place-items-center rounded-lg border border-rule bg-surface text-fail hover:bg-fail/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]" type="button" title={props.tr('Remove target')} aria-label={props.tr('Remove target')} onClick={() => store.removeTarget(index())}><Trash2 size={14} /></button>
                            </div>
                            <Show when={issue()}>{(message) => <p class="m-0 col-[2/-1] text-caption leading-snug text-fail [overflow-wrap:anywhere]" id={`target-error-${target.key}`} role="alert">{message()}</p>}</Show>
                          </div>
                        );
                      }}</For>
                    </div>
                  </Show>
                  <small class="text-micro text-muted">{props.tr('Lower priority numbers are tried first.')}</small>
                </section>
                <Show when={store.cfError}><p class={formErrorClass} role="alert">{store.cfError}</p></Show>
              </div>
              <div class="modal-actions m-0 px-4 py-3.5 sm:px-5">
                <button class={`${buttonClass()} combo-editor-cancel`} type="button" disabled={store.cfBusy} onClick={requestClose}>{props.tr('Cancel')}</button>
                <button class="btn btn--solid inline-flex items-center gap-1.5" type="submit" disabled={store.cfBusy}>
                  <Show when={store.cfBusy}><LoaderCircle size={14} class="animate-spin" /></Show>
                  {store.cfBusy ? props.tr('Saving…') : props.tr('Save combo')}
                </button>
              </div>
            </form>
          </div>
        </div>
      </dialog>

      <dialog ref={setDiscardDialog} class="modal" aria-labelledby="discard-combo-title" onClick={(event) => { if (event.target === discardDialog()) keepEditing(); }} onCancel={(event) => { event.preventDefault(); keepEditing(); }} onClose={() => setDiscardOpen(false)}>
        <div class="modal-card">
          <div class={dialogHeadingClass}><h2 class="m-0 text-[17px] font-semibold" id="discard-combo-title">{props.tr('Discard unsaved changes?')}</h2><button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={keepEditing}>×</button></div>
          <div class="modal-body"><p>{props.tr('You have unsaved changes. Discard them and close?')}</p></div>
          <div class="modal-actions"><button class={buttonClass()} type="button" onClick={keepEditing}>{props.tr('Keep editing')}</button><button class={buttonClass('danger')} type="button" onClick={discardChanges}>{props.tr('Discard changes')}</button></div>
        </div>
      </dialog>
    </>
  );
}
