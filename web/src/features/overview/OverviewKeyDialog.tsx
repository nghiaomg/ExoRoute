import SelectOptions from '../../components/ui/SelectOptions';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { noteDialogClosed, noteDialogOpened } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import { modalLayer } from '../../lib/modal-layer';
import '../../styles/dialog.css';
import { BANNER, FIELD, FIELD_LABEL, INPUT } from './overview.classes';
import type { OverviewStore } from './overview.store';

export interface OverviewKeyDialogSolidProps {
  tr: Translate;
  store: OverviewStore;
}

export default function OverviewKeyDialogSolid(props: OverviewKeyDialogSolidProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, { open: props.store.keyOpen, handleDismiss: false });
    else layer.update({ open: props.store.keyOpen, handleDismiss: false });
  });
  createEffect(() => {
    if (!props.store.keyOpen) return;
    noteDialogOpened();
    onCleanup(noteDialogClosed);
  });
  onCleanup(() => layer?.destroy());
  const store = props.store;
  return (
    <dialog
      ref={setDialog}
      class="modal"
      aria-labelledby="overview-key-title"
      onCancel={(event) => { event.preventDefault(); store.keyOpen = false; }}
      onClose={() => { store.keyOpen = false; }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (store.keySecret) store.keyOpen = false;
          else void store.createKey();
        }}
      >
        <div class="modal-heading">
          <div>
            <h2 id="overview-key-title">{props.tr('New API key')}</h2>
            <p>{props.tr('Create a client key for the gateway. The secret is shown once.')}</p>
          </div>
        </div>
        <div class="modal-body">
          <Show
            when={store.keySecret}
            fallback={
              <>
                <label class={FIELD}>
                  <span class={FIELD_LABEL}>{props.tr('Key name')}</span>
                  <input
                    class={INPUT}
                    type="text"
                    required
                    value={store.keyName}
                    onInput={(event) => { store.keyName = event.currentTarget.value; }}
                    placeholder={props.tr('e.g. mobile-app')}
                  />
                </label>
                <label class={FIELD}>
                  <span class={FIELD_LABEL}>{props.tr('Allowed model')}</span>
                  <SelectOptions class="w-full" display={{ ariaLabel: props.tr('Allowed model') }} value={store.keyModels} items={[{ value: 'all', label: props.tr('All models') }, ...store.keyModelOptions.map((model) => ({ value: model, label: model }))]} onValueChange={(next) => { store.keyModels = next; }} />
                </label>
              </>
            }
          >
            <div class={`${BANNER} border-[color-mix(in_srgb,var(--ok)_35%,var(--rule))] bg-ok-bg text-ok`}>
              <div class="min-w-0">
                <strong class="font-semibold">{props.tr('Your new key')}</strong>
                <p class="break-all opacity-90">{store.keySecret}</p>
                <Show when={store.keyWarning}>
                  <small>{store.keyWarning}</small>
                </Show>
              </div>
              <button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.copyKey()}>{props.tr('Copy')}</button>
            </div>
          </Show>
        </div>
        <div class="modal-actions">
          <button class={buttonClass()} type="button" onClick={() => { store.keyOpen = false; }}>{props.tr('Cancel')}</button>
          <button class={buttonClass('solid')} type="submit" disabled={store.keyBusy || (!store.keySecret && !store.keyName.trim())}>
            {store.keySecret ? props.tr('Done') : props.tr('Create key')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
