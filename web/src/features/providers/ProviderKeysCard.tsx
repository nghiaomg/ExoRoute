import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { AlertTriangle, KeyRound, LoaderCircle, RefreshCw, Trash2, UserRound } from 'lucide-solid';
import { providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { Provider, ProviderKey } from '../../lib/types';
import { modalLayer } from '../../lib/modal-layer';
import { buttonClass } from '../../components/ui/button-classes';
import ProviderKeyListSolid from './ProviderKeyList';

export interface ProviderKeysCardSolidProps {
  provider: Provider;
  tr: Translate;
  locale: Locale;
  credentialType?: ProviderKey['credential_type'];
  refreshToken?: number;
  onProviderChanged: () => void;
  onAddKey?: () => void;
}

const actionButton = 'secondary-button button-size-compact inline-flex cursor-pointer items-center justify-center gap-1 rounded-[var(--radius-sm)] border border-transparent bg-transparent min-h-7.5 px-2 py-0 text-caption font-medium leading-none text-ink no-underline transition-colors hover:border-rule-strong hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';
const compactButton = 'inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[var(--radius-sm)] border border-transparent bg-transparent min-h-7 px-2 py-0 text-[11.5px] font-medium leading-none text-ink no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:not-disabled:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';
const addKeyCta = 'inline-flex cursor-pointer items-center justify-center gap-1 h-7.5 rounded-[8px] border border-accent bg-accent px-2 py-0 text-caption font-medium text-accent-contrast no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50';

export default function ProviderKeysCardSolid(props: ProviderKeysCardSolidProps) {
  const [keys, setKeys] = createSignal<ProviderKey[]>([]);
  const [keyToRemove, setKeyToRemove] = createSignal<ProviderKey | null>(null);
  const [nextCursor, setNextCursor] = createSignal<string | null>(null);
  const [pageCursors, setPageCursors] = createSignal<Array<string | null>>([null]);
  const [loading, setLoading] = createSignal(true);
  const [errorMessage, setErrorMessage] = createSignal('');
  const [busyId, setBusyId] = createSignal('');
  const [deletingId, setDeletingId] = createSignal('');
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let generation = 0;
  let loadedProviderId = '';
  let lastRefreshToken = 0;
  let lastApiKeyCount: number | undefined;
  let layer: ReturnType<typeof modalLayer> | undefined;

  const isFreebuff = () => props.provider.id === 'freebuff' || props.provider.adapter_id === 'freebuff';
  const accounts = () => props.credentialType === 'oauth';

  createEffect(() => {
    const element = dialog();
    if (!element) return;
    const options = { open: keyToRemove() !== null, handleDismiss: !deletingId(), appendToBody: false };
    if (!layer) layer = modalLayer(element, options);
    else layer.update(options);
    element.dataset.preventClose = deletingId() ? 'true' : 'false';
  });
  onCleanup(() => { generation += 1; layer?.destroy(); });

  createEffect(() => {
    const current = props.provider;
    const refreshToken = props.refreshToken ?? 0;
    if (current.id !== loadedProviderId
      || (refreshToken !== 0 && refreshToken !== lastRefreshToken)
      || (current.api_key_count !== undefined && lastApiKeyCount !== undefined && current.api_key_count !== lastApiKeyCount)) {
      loadedProviderId = current.id;
      lastRefreshToken = refreshToken;
      lastApiKeyCount = current.api_key_count;
      setPageCursors([null]);
      setNextCursor(null);
      setBusyId('');
      setDeletingId('');
      void load();
    } else if (lastApiKeyCount === undefined && current.api_key_count !== undefined) {
      lastApiKeyCount = current.api_key_count;
    }
  });

  async function load(): Promise<void> {
    const providerId = props.provider.id;
    const currentGeneration = ++generation;
    const cursor = pageCursors()[pageCursors().length - 1] ?? undefined;
    const credentialType = props.credentialType;
    setLoading(true);
    try {
      const page = credentialType
        ? await providerApi.providerKeys(providerId, cursor, 50, credentialType)
        : await providerApi.providerKeys(providerId, cursor, 50);
      if (currentGeneration !== generation) return;
      setKeys(page.keys);
      setNextCursor(page.next_cursor ?? null);
      setErrorMessage('');
    } catch (error) {
      if (currentGeneration === generation) setErrorMessage(localizedError(error, credentialType === 'oauth' ? 'Could not load connected accounts.' : 'Could not load provider keys.', props.tr));
    } finally {
      if (currentGeneration === generation) setLoading(false);
    }
  }

  async function nextPage(): Promise<void> {
    const cursor = nextCursor();
    if (!cursor || loading()) return;
    setPageCursors((current) => [...current, cursor]);
    await load();
  }
  async function previousPage(): Promise<void> {
    if (pageCursors().length <= 1 || loading()) return;
    setPageCursors((current) => current.slice(0, -1));
    await load();
  }
  async function renameKey(key: ProviderKey, name: string): Promise<void> {
    if (busyId()) return;
    setBusyId(key.id);
    setErrorMessage('');
    try { await providerApi.updateProviderKey(props.provider.id, key.id, { name }); await load(); }
    catch (error) { setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Update failed' : 'Could not update this provider key.', props.tr)); }
    finally { setBusyId(''); }
  }
  async function toggleKey(key: ProviderKey, enabled: boolean): Promise<void> {
    if (busyId()) return;
    setBusyId(key.id);
    setErrorMessage('');
    try { await providerApi.updateProviderKey(props.provider.id, key.id, { enabled }); await load(); }
    catch (error) { setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Update failed' : 'Could not update this provider key.', props.tr)); }
    finally { setBusyId(''); }
  }
  async function reorderKey(key: ProviderKey, delta: number): Promise<void> {
    if (busyId() || !delta) return;
    const step = delta > 0 ? 1 : -1;
    let remaining = Math.abs(delta);
    setBusyId(key.id);
    setErrorMessage('');
    try {
      while (remaining > 0) {
        const list = keys();
        const index = list.findIndex((item) => item.id === key.id);
        const neighbor = list[index + step];
        if (index < 0 || !neighbor) break;
        await providerApi.swapProviderKeyOrder(props.provider.id, key.id, neighbor.id);
        setKeys((current) => current.with(index, neighbor).with(index + step, key));
        remaining -= 1;
      }
      await load();
    } catch (error) {
      setErrorMessage(localizedError(error, 'Could not change the fallback order.', props.tr));
      await load();
    } finally { setBusyId(''); }
  }
  function askRemove(key: ProviderKey): void { if (!deletingId()) setKeyToRemove(key); }
  async function confirmRemove(): Promise<void> {
    const key = keyToRemove();
    if (!key || deletingId()) return;
    setDeletingId(key.id);
    setErrorMessage('');
    try {
      await providerApi.deleteProviderKey(props.provider.id, key.id);
      setKeys((current) => current.filter((item) => item.id !== key.id));
      if (!keys().length && pageCursors().length > 1) setPageCursors((current) => current.slice(0, -1));
      setKeyToRemove(null);
      await load();
      props.onProviderChanged();
    } catch (error) {
      setErrorMessage(localizedError(error, props.credentialType === 'oauth' ? 'Could not disconnect account.' : 'Could not remove this provider key.', props.tr));
    } finally { setDeletingId(''); }
  }

  return (
    <>
      <section class="grid min-w-0 gap-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0"><h3 class="text-sm font-semibold text-ink">{props.tr(accounts() ? 'Connected accounts' : 'API keys')}</h3><Show when={!accounts()}><p class="mt-0.5 text-xs leading-normal text-muted">{props.tr(props.provider.key_strategy === 'round_robin' ? 'Each request starts at the next enabled key, then falls back to the following keys.' : 'Keys are tried in this order. The first enabled key serves requests and the following keys are fallbacks.')}</p></Show></div>
          <div class="flex flex-wrap items-center gap-2"><Show when={!accounts()}><button class={actionButton} type="button" onClick={props.onAddKey}><KeyRound size={14} />{props.tr('Add API key')}</button></Show><button class={actionButton} type="button" disabled={loading()} onClick={() => void load()}><RefreshCw size={14} />{props.tr(accounts() ? 'Refresh' : 'Refresh keys')}</button></div>
        </div>
        <Show when={isFreebuff()}><div class="mb-2 flex items-start gap-2 rounded-lg border border-warn/35 bg-warn/10 p-2.5 text-xs leading-normal text-warn" role="alert"><AlertTriangle size={15} class="mt-px shrink-0" /><span>{props.tr('High ban risk: Codebuff accounts may be banned when used with Freebuff. Use a secondary account.')}</span></div></Show>
        <Show when={errorMessage()}><div class="grid justify-items-center gap-2 rounded-lg border border-fail/30 bg-fail/10 p-4 text-center text-xs text-fail" role="alert"><p>{errorMessage()}</p><button class={actionButton} type="button" onClick={() => void load()}><RefreshCw size={14} />{props.tr('Retry')}</button></div></Show>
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
        <div class="modal-head"><div><h2 id="provider-key-remove-title">{props.tr('Are you absolutely sure?')}</h2><p>{props.tr(accounts() ? 'Disconnect account “{name}”?' : 'Remove provider key “{name}”?', { name: keyToRemove()?.name ?? '' })}</p></div></div>
        <div class="modal-actions"><button class={buttonClass()} type="button" disabled={Boolean(deletingId())} onClick={() => setKeyToRemove(null)}>{props.tr('Cancel')}</button><button class={buttonClass('danger')} type="button" disabled={Boolean(deletingId())} onClick={() => void confirmRemove()}>{deletingId() ? <LoaderCircle size={14} class="animate-spin" /> : <Trash2 size={14} />}{deletingId() ? props.tr('Removing…') : props.tr(accounts() ? 'Disconnect account' : 'Remove key')}</button></div>
      </dialog>
    </>
  );
}
