import { createSignal, For, Show } from 'solid-js';
import { ArrowDown, ArrowUp, Check, GripVertical, KeyRound, Pencil, Power, PowerOff, Trash2, UserRound, X } from 'lucide-solid';
import { formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ProviderKey } from '../../lib/types';

export interface ProviderKeyListPagingSolid {
  busyId?: string;
  deletingId?: string;
  positionOffset?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
}

export interface ProviderKeyListActionsSolid {
  onRemove: (key: ProviderKey) => void;
  onRename?: (key: ProviderKey, name: string) => void;
  onToggle?: (key: ProviderKey, enabled: boolean) => void;
  onMove?: (key: ProviderKey, delta: number) => void;
}

export interface ProviderKeyListSolidProps {
  keys: ProviderKey[];
  tr: Translate;
  locale: Locale;
  paging?: ProviderKeyListPagingSolid;
  showPositions?: boolean;
  actions: ProviderKeyListActionsSolid;
}

const deferredClineApiKeyTest = 'Cline API keys are saved without an automatic inference test; use Test model explicitly.';
const iconButton = 'shared-button button-control button-custom button-size-default inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function isDeferredClineApiKeyTest(key: ProviderKey): boolean {
  return key.credential_type === 'api_key' && key.last_test_passed === false && key.last_error === deferredClineApiKeyTest;
}

function keyStatus(key: ProviderKey): string {
  if (key.credential_type === 'oauth') return !key.enabled ? 'Account disabled' : key.invalid ? 'Reconnect required' : 'Ready';
  if (key.invalid) return 'Invalid';
  if (isDeferredClineApiKeyTest(key)) return 'Not tested';
  if (key.last_test_passed === false) return 'Test failed';
  return key.enabled ? 'Ready' : 'Disabled';
}

function keyErrorMessage(message: string, tr: Translate): string {
  const openRouterStatus = message.match(/^OpenRouter API key could not be verified \(HTTP (\d+)\)$/);
  if (openRouterStatus) return tr('OpenRouter API key could not be verified (HTTP {status}).', { status: openRouterStatus[1] });
  const commandCodeStatus = message.match(/^Command Code API key could not be verified \(HTTP (\d+)\)$/);
  if (commandCodeStatus) return tr('Command Code API key could not be verified (HTTP {status}).', { status: commandCodeStatus[1] });
  return message;
}

export default function ProviderKeyListSolid(props: ProviderKeyListSolidProps) {
  const [renamingId, setRenamingId] = createSignal('');
  const [renameDraft, setRenameDraft] = createSignal('');
  const [dragId, setDragId] = createSignal('');
  const [dragArmedId, setDragArmedId] = createSignal('');
  const [dragOrder, setDragOrder] = createSignal<ProviderKey[] | null>(null);
  let dragStartIndex = -1;
  const busyId = () => props.paging?.busyId ?? '';
  const deletingId = () => props.paging?.deletingId ?? '';
  const positionOffset = () => props.paging?.positionOffset ?? 0;
  const hasPreviousPage = () => props.paging?.hasPreviousPage ?? false;
  const hasNextPage = () => props.paging?.hasNextPage ?? false;
  const orderedKeys = () => dragOrder() ?? props.keys;

  function startRename(key: ProviderKey): void {
    setRenamingId(key.id);
    setRenameDraft(key.name);
  }
  function commitRename(key: ProviderKey): void {
    const name = renameDraft().trim();
    setRenamingId('');
    if (!name || name === key.name || !props.actions.onRename) return;
    props.actions.onRename(key, name);
  }
  function canMove(index: number, direction: -1 | 1): boolean {
    return direction === -1 ? index > 0 || hasPreviousPage() : index < props.keys.length - 1 || hasNextPage();
  }
  function handleDragStart(event: DragEvent, keyId: string, index: number): void {
    if (dragArmedId() !== keyId || busyId()) { event.preventDefault(); return; }
    setDragArmedId('');
    setDragId(keyId);
    dragStartIndex = index;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', keyId);
      event.dataTransfer.effectAllowed = 'move';
    }
  }
  function handleDragOver(event: DragEvent, index: number): void {
    if (!dragId() || !props.actions.onMove) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const from = orderedKeys().findIndex((item) => item.id === dragId());
    if (from < 0 || from === index) return;
    const moved = orderedKeys()[from];
    const next = [...orderedKeys()];
    next.splice(from, 1);
    next.splice(index, 0, moved);
    setDragOrder(next);
  }
  function handleDragEnd(): void {
    const movedId = dragId();
    setDragId('');
    setDragArmedId('');
    const currentOrder = orderedKeys();
    const toIndex = currentOrder.findIndex((item) => item.id === movedId);
    const reorderedKey = currentOrder[toIndex];
    setDragOrder(null);
    const fromIndex = dragStartIndex;
    dragStartIndex = -1;
    if (!movedId || !props.actions.onMove || busyId()) return;
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    props.actions.onMove(reorderedKey, toIndex - fromIndex);
  }
  function handleDragKeydown(event: KeyboardEvent, key: ProviderKey, index: number): void {
    if (!props.actions.onMove) return;
    if (event.key === 'ArrowUp' && canMove(index, -1)) { event.preventDefault(); props.actions.onMove(key, -1); }
    else if (event.key === 'ArrowDown' && canMove(index, 1)) { event.preventDefault(); props.actions.onMove(key, 1); }
  }

  return (
    <div class="grid gap-2">
      <For each={orderedKeys()}>{(key, index) => {
        const account = () => key.credential_type === 'oauth';
        const status = () => keyStatus(key);
        const invalid = () => key.invalid || (key.last_test_passed === false && !isDeferredClineApiKeyTest(key));
        return (
          <article
            class={`grid gap-2 rounded-lg border bg-surface p-3 transition-opacity sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${dragId() === key.id ? 'border-accent opacity-60' : 'border-[var(--rule)]'}`}
            draggable={Boolean(props.actions.onMove)}
            onDragStart={(event) => handleDragStart(event, key.id, index())}
            onDragOver={(event) => handleDragOver(event, index())}
            onDrop={(event) => event.preventDefault()}
            onDragEnd={handleDragEnd}
          >
            <div class="flex min-w-0 items-center gap-2">
              <Show when={props.actions.onMove}>
                <button type="button" class="inline-grid size-[22px] shrink-0 cursor-grab place-items-center rounded border-0 bg-transparent p-0 text-text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-50" aria-label={props.tr(account() ? 'Reorder accounts' : 'Reorder keys')} title={props.tr(account() ? 'Reorder accounts' : 'Drag to reorder keys')} disabled={busyId() === key.id} onMouseDown={() => setDragArmedId(key.id)} onKeyDown={(event) => handleDragKeydown(event, key, index())}><GripVertical size={14} /></button>
                <Show when={props.showPositions !== false}><span class="inline-grid size-5 shrink-0 place-items-center rounded-full bg-surface-sunken font-mono text-[10px] text-muted" title={props.tr('Fallback position {position}', { position: positionOffset() + index() + 1 })}>{positionOffset() + index() + 1}</span></Show>
              </Show>
              <span class="inline-grid size-7 shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface-sunken text-muted">{account() ? <UserRound size={14} /> : <KeyRound size={14} />}</span>
              <Show when={renamingId() === key.id} fallback={<div class="grid min-w-0 gap-0.5">
                <strong class="truncate text-[13px] font-semibold text-ink">{key.name}</strong>
                <Show when={key.credential_type}><small class="text-[11px] text-muted">{props.tr(account() ? 'OAuth account' : 'API key')}</small></Show>
                <small class="text-[11px] text-muted">{props.tr('Created')} {formatDate(key.created_at, props.locale)}{key.last_used_at ? ` · ${props.tr('Last used')} ${formatDate(key.last_used_at, props.locale)}` : ''}</small>
                <Show when={(key.invalid || key.last_test_passed === false) && key.last_error}><small class="text-[11px] text-fail [overflow-wrap:anywhere]">{keyErrorMessage(key.last_error ?? '', props.tr)}</small></Show>
              </div>}>
                <form class="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(event) => { event.preventDefault(); commitRename(key); }}>
                  <input class="input min-w-0 flex-1" value={renameDraft()} maxlength={256} aria-label={props.tr(account() ? 'Account name' : 'Key name')} onInput={(event) => setRenameDraft(event.currentTarget.value)} />
                  <button type="submit" class={iconButton} aria-label={props.tr(account() ? 'Save account name' : 'Save key name')} title={props.tr(account() ? 'Save account name' : 'Save key name')}><Check size={14} /></button>
                  <button type="button" class={iconButton} aria-label={props.tr('Cancel')} title={props.tr('Cancel')} onClick={() => setRenamingId('')}><X size={14} /></button>
                </form>
              </Show>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-1">
              <span class={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${invalid() ? 'border-fail/30 bg-fail/10 text-fail' : 'border-[var(--rule)] bg-surface-sunken text-muted'}`}>
                {status() === 'Ready' ? <Check size={11} aria-hidden="true" /> : invalid() ? <X size={11} aria-hidden="true" /> : <PowerOff size={11} aria-hidden="true" />}{props.tr(status())}
              </span>
              <Show when={props.actions.onMove}>
                <button class={iconButton} aria-label={props.tr('Move “{name}” up in the fallback order', { name: key.name })} title={props.tr('Move up')} disabled={busyId() === key.id || !canMove(index(), -1)} onClick={() => props.actions.onMove?.(key, -1)}><ArrowUp size={14} /></button>
                <button class={iconButton} aria-label={props.tr('Move “{name}” down in the fallback order', { name: key.name })} title={props.tr('Move down')} disabled={busyId() === key.id || !canMove(index(), 1)} onClick={() => props.actions.onMove?.(key, 1)}><ArrowDown size={14} /></button>
              </Show>
              <Show when={props.actions.onToggle}><button class={iconButton} aria-label={props.tr(account() ? (key.enabled ? 'Disable account “{name}”' : 'Enable account “{name}”') : (key.enabled ? 'Disable key “{name}”' : 'Enable key “{name}”'), { name: key.name })} title={props.tr(key.enabled ? 'Disable' : 'Enable')} disabled={busyId() === key.id} onClick={() => props.actions.onToggle?.(key, !key.enabled)}>{key.enabled ? <PowerOff size={14} /> : <Power size={14} />}</button></Show>
              <Show when={props.actions.onRename}><button class={iconButton} aria-label={props.tr(account() ? 'Rename account “{name}”' : 'Rename key “{name}”', { name: key.name })} title={props.tr('Rename')} disabled={busyId() === key.id} onClick={() => startRename(key)}><Pencil size={14} /></button></Show>
              <button class={`${iconButton} hover:border-fail/35 hover:bg-fail/10 hover:text-fail`} aria-label={props.tr(account() ? 'Disconnect account “{name}”' : 'Remove provider key “{name}”', { name: key.name })} title={props.tr(account() ? 'Disconnect account “{name}”' : 'Remove provider key “{name}”', { name: key.name })} disabled={deletingId() === key.id || busyId() === key.id} onClick={() => props.actions.onRemove(key)}><Trash2 size={14} /></button>
            </div>
          </article>
        );
      }}</For>
    </div>
  );
}
