import { For, Show } from 'solid-js';
import { LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../../lib/format';
import type { ProviderKey } from '../../../lib/types';
import { buttonClass } from '../../../components/ui/button-classes';
import { providerPlainInput, providerRemoveKeyButton } from '../dialogs/provider-dialog.classes';
import { createProviderKeyManagerDialogStore, type ProviderKeyManagerDialogSolidProps } from './provider-key-manager-dialog.store';

function lastUsed(key: ProviderKey, tr: Translate): string {
  if (!key.last_used_at) return tr('never used');
  const diff = Date.now() - new Date(key.last_used_at).getTime();
  if (diff < 60_000) return tr('just now');
  if (diff < 3_600_000) return tr('{count}m ago', { count: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return tr('{count}h ago', { count: Math.floor(diff / 3_600_000) });
  return tr('{count}d ago', { count: Math.floor(diff / 86_400_000) });
}

export default function ProviderKeyManagerDialogSolid(props: ProviderKeyManagerDialogSolidProps) {
  const {
    setDialog,
    keys,
    loading,
    busy,
    newKey,
    setNewKey,
    error,
    addKey,
    removeKey,
    close,
  } = createProviderKeyManagerDialogStore(props);

  return (
    <dialog ref={setDialog} class="modal" aria-labelledby="provider-key-dialog-title" onClose={props.onClose} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div class="modal-heading"><div><h2 id="provider-key-dialog-title">{props.tr('API keys')}</h2><p>{props.tr('Credentials for')} {props.getProvider().name}</p></div></div>
      <div class="modal-body">
        <Show when={loading()} fallback={<Show when={keys().length} fallback={<p class="m-0 text-xs leading-normal text-muted">{props.tr('No keys configured.')}</p>}>
          <For each={keys()}>{(key) => <div class="rounded-[10px] border border-rule bg-surface p-3">
            <div class="flex items-start justify-between gap-2"><div class="min-w-0 text-sm font-semibold">{key.name || props.tr('Unnamed key')}</div><button class={providerRemoveKeyButton} type="button" title={props.tr('Remove key')} disabled={busy()} onClick={() => void removeKey(key)}>×</button></div>
            <p class="mt-1 text-xs text-muted">{key.enabled ? (key.invalid ? props.tr('marked invalid') : key.last_test_passed === false ? props.tr('Test failed') : props.tr('healthy')) : props.tr('disabled')} · {lastUsed(key, props.tr)}</p>
          </div>}</For>
        </Show>}>
          <p class="m-0 text-xs leading-normal text-muted">{props.tr('Loading keys…')}</p>
        </Show>
        <form class="grid gap-2" onSubmit={(event) => void addKey(event)}>
          <label class="grid gap-1.5"><span class="text-xs text-muted">{props.tr('Paste a new API key…')}</span><input class={providerPlainInput} type="password" value={newKey()} autocomplete="off" onInput={(event) => setNewKey(event.currentTarget.value)} /></label>
          <button class={buttonClass('solid')} type="submit" disabled={busy() || !newKey().trim()}>{busy() ? <LoaderCircle size={14} class="animate-spin" /> : null}{busy() ? props.tr('Testing…') : props.tr('Add key')}</button>
        </form>
        <Show when={error()}><p class="m-0 text-xs text-fail" role="alert">{error()}</p></Show>
      </div>
      <div class="modal-actions"><button class={buttonClass()} type="button" disabled={busy()} onClick={close}>{props.tr('Close')}</button></div>
    </dialog>
  );
}
