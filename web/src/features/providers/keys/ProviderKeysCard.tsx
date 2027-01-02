import { Show } from 'solid-js';
import { KeyRound, LoaderCircle, RefreshCw, Trash2, UserRound } from 'lucide-solid';
import { buttonClass } from '../../../components/ui/button-classes';
import ProviderKeyListSolid from './ProviderKeyList';
import { createProviderKeysCardStore, type ProviderKeysCardSolidProps } from './provider-keys-card.store';

const actionButton = 'secondary-button button-size-compact inline-flex cursor-pointer items-center justify-center gap-1 rounded-control border border-transparent bg-transparent min-h-7.5 px-2 py-0 text-caption font-medium leading-none text-ink no-underline transition-colors hover:border-rule-strong hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';

const compactButton = 'inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-control border border-transparent bg-transparent min-h-7 px-2 py-0 text-[11.5px] font-medium leading-none text-ink no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:not-disabled:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';

const addKeyCta = 'inline-flex cursor-pointer items-center justify-center gap-1 h-7.5 rounded-[8px] border border-action bg-action px-2 py-0 text-caption font-medium text-action-contrast no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50';

export default function ProviderKeysCardSolid(props: ProviderKeysCardSolidProps) {
  const {
    keys,
    keyToRemove,
    setKeyToRemove,
    nextCursor,
    pageCursors,
    loading,
    errorMessage,
    busyId,
    deletingId,
    dialog,
    setDialog,
    accounts,
    load,
    nextPage,
    previousPage,
    renameKey,
    toggleKey,
    reorderKey,
    askRemove,
    confirmRemove,
  } = createProviderKeysCardStore(props);

  return (
    <>
      <section class="grid min-w-0 gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0"><h3 class="text-sm font-semibold text-ink">{props.tr(accounts() ? 'Connected accounts' : 'API keys')}</h3><Show when={!accounts()}><p class="mt-0.5 text-xs leading-normal text-muted">{props.tr(props.provider.key_strategy === 'round_robin' ? 'Each request starts at the next enabled key, then falls back to the following keys.' : 'Keys are tried in this order. The first enabled key serves requests and the following keys are fallbacks.')}</p></Show></div>
          <div class="flex flex-wrap items-center gap-2"><Show when={!accounts()}><button class={actionButton} type="button" onClick={props.onAddKey}><KeyRound size={14} />{props.tr('Add API key')}</button></Show><button class={actionButton} type="button" disabled={loading()} onClick={() => void load()}><RefreshCw size={14} />{props.tr(accounts() ? 'Refresh' : 'Refresh keys')}</button></div>
        </div>
        <Show when={errorMessage()}><div class="grid justify-items-center gap-2 rounded-lg border border-fail/35 bg-fail/10 p-4 text-center text-xs text-fail" role="alert"><p>{errorMessage()}</p><button class={actionButton} type="button" onClick={() => void load()}><RefreshCw size={14} />{props.tr('Retry')}</button></div></Show>
        <Show when={!errorMessage()}>
          <Show when={!loading()} fallback={<div class="flex items-center gap-2 rounded-lg border border-rule bg-surface-sunken p-4 text-xs text-muted"><LoaderCircle size={15} class="animate-spin" />{props.tr(accounts() ? 'Loading connected accounts…' : 'Loading provider keys…')}</div>}>
            <Show when={keys().length} fallback={<div class="grid justify-items-center gap-2 rounded-lg border border-dashed border-rule-strong bg-surface-sunken p-6 text-center text-xs text-muted"><Show when={accounts()} fallback={<KeyRound size={19} />}><UserRound size={19} /></Show><Show when={pageCursors().length > 1 || nextCursor()} fallback={<Show when={accounts()} fallback={<><p>{props.tr('Add a key to start sending requests')}</p><button class={addKeyCta} type="button" onClick={props.onAddKey}>+ {props.tr('Add API key')}</button></>}><p>{props.tr('No {provider} accounts connected yet.', { provider: props.provider.name })}</p></Show>}><p>{props.tr('No matching credentials on this page.')}</p></Show></div>}>
              <ProviderKeyListSolid keys={keys()} tr={props.tr} locale={props.locale} paging={{ busyId: busyId(), deletingId: deletingId(), positionOffset: (pageCursors().length - 1) * 50, hasPreviousPage: pageCursors().length > 1, hasNextPage: Boolean(nextCursor()) }} showPositions={!props.provider.capabilities?.oauth_accounts || !props.provider.capabilities?.api_keys} actions={{ onRemove: askRemove, onRename: renameKey, onToggle: toggleKey, onMove: (_key, delta) => void reorderKey(_key, delta) }} />
            </Show>
          </Show>
        </Show>
        <Show when={pageCursors().length > 1 || nextCursor()}><div class="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3 text-xs text-muted"><button class={compactButton} type="button" disabled={loading() || pageCursors().length <= 1} onClick={() => void previousPage()}>{props.tr(accounts() ? 'Previous' : 'Previous keys')}</button><span>{props.tr('Page {current}', { current: pageCursors().length })}</span><button class={compactButton} type="button" disabled={loading() || !nextCursor()} onClick={() => void nextPage()}>{props.tr(accounts() ? 'Next' : 'Next keys')}</button></div></Show>
      </section>
      <dialog ref={setDialog} class="modal" role="alertdialog" aria-labelledby="provider-key-remove-title" onClose={() => setKeyToRemove(null)} onClick={(event) => { if (event.target === dialog()) setKeyToRemove(null); }} onCancel={(event) => { event.preventDefault(); if (!deletingId()) setKeyToRemove(null); }}>
        <div class="modal-heading"><div><h2 id="provider-key-remove-title">{props.tr('Are you absolutely sure?')}</h2><p>{props.tr(accounts() ? 'Disconnect account “{name}”?' : 'Remove provider key “{name}”?', { name: keyToRemove()?.name ?? '' })}</p></div></div>
        <div class="modal-actions"><button class={buttonClass()} type="button" disabled={Boolean(deletingId())} onClick={() => setKeyToRemove(null)}>{props.tr('Cancel')}</button><button class={buttonClass('danger')} type="button" disabled={Boolean(deletingId())} onClick={() => void confirmRemove()}>{deletingId() ? <LoaderCircle size={14} class="animate-spin" /> : <Trash2 size={14} />}{deletingId() ? props.tr('Removing…') : props.tr(accounts() ? 'Disconnect account' : 'Remove key')}</button></div>
      </dialog>
    </>
  );
}
