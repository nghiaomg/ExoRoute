import { createSignal, For, Show } from 'solid-js';
import { Check, Pencil, Pin, PinOff, Trash2 } from 'lucide-solid';
import type { Translate } from '../../lib/format';
import type { SavedConversationSummary } from '../../lib/types';
import type { SavedChats } from './chat.saved';

const PRIVACY = 'Saved chats are encrypted in this gateway’s database and included in backups. Attachments are not saved.';
const SEARCH_FROM = 6;
// Row actions stay out of the way until the row is hovered or focused; touch screens always show them.
const ACTIONS = 'flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100';
const ICON = 'grid size-6 shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-muted hover:bg-hover hover:text-ink';
const FIELD = 'h-8 min-w-0 rounded-lg border border-rule bg-surface px-2 text-[12px] text-ink';

interface Props {
  saved: SavedChats;
  tr: Translate;
  temporary: boolean;
  onTemporary: (temporary: boolean) => void;
}

export default function SavedChatsPanel(props: Props) {
  const [renaming, setRenaming] = createSignal('');
  const [confirming, setConfirming] = createSignal('');

  function rename(event: Event, item: SavedConversationSummary): void {
    event.preventDefault();
    const title = (event.currentTarget as HTMLFormElement).querySelector('input')?.value.trim();
    setRenaming('');
    if (title && title !== item.title) void props.saved.update(item.id, { title });
  }

  /** Deleting takes a second click on the same button. */
  function confirmed(id: string, action: () => void): void {
    if (confirming() !== id) {
      setConfirming(id);
      return;
    }
    setConfirming('');
    action();
  }

  return (
    <div class="saved-chats grid min-h-0 gap-2 border-t border-rule p-3">
      <label class="flex items-center gap-2 text-[12px] text-ink" title={props.tr(PRIVACY)}>
        <input type="checkbox" class="size-4 accent-action" checked={props.saved.enabled()} onChange={(event) => props.saved.setEnabled(event.currentTarget.checked)} />
        <span>{props.tr('Save conversations')}</span>
      </label>
      <Show when={props.saved.enabled()}>
        <label class="flex items-center gap-2 text-[12px] text-ink">
          <input type="checkbox" class="size-4 accent-action" checked={props.temporary} onChange={(event) => props.onTemporary(event.currentTarget.checked)} />
          <span>{props.tr('Temporary chat')}</span>
        </label>
      </Show>
      <Show when={!props.saved.enabled()}>
        <p class="m-0 text-[11px] leading-4 text-muted">{props.tr(PRIVACY)}</p>
      </Show>
      <Show when={props.saved.listError()}><p role="alert" class="m-0 text-[11px] text-fail">{props.saved.listError()}</p></Show>
      <Show when={props.saved.items().length || props.saved.query()}>
        <Show when={props.saved.items().length >= SEARCH_FROM || props.saved.query()}>
          <input class={FIELD} type="search" aria-label={props.tr('Search saved chats')} placeholder={props.tr('Search saved chats')} value={props.saved.query()} onChange={(event) => props.saved.search(event.currentTarget.value)} />
        </Show>
        <ul class="m-0 grid max-h-56 list-none content-start gap-0.5 overflow-y-auto p-0">
          <For each={props.saved.items()}>{(item) => (
            <li class="group flex min-w-0 items-center gap-1">
              <Show when={renaming() === item.id} fallback={<button type="button" title={item.title} class="min-w-0 flex-1 truncate rounded-md border-0 bg-transparent px-1.5 py-1 text-start text-[12px] text-ink hover:bg-hover" onClick={() => void props.saved.open(item.id)}>{item.title}</button>}>
                <form class="flex min-w-0 flex-1 gap-1" onSubmit={(event) => rename(event, item)}>
                  <input class={`${FIELD} flex-1`} aria-label={props.tr('Rename conversation')} maxlength="120" value={item.title} />
                  <button class={ICON} type="submit" aria-label={props.tr('Save')}><Check size={13} aria-hidden="true" /></button>
                </form>
              </Show>
              <div class={`${ACTIONS} ${confirming() === item.id ? 'opacity-100!' : ''}`}>
                <button class={ICON} type="button" aria-label={props.tr(item.pinned ? 'Unpin' : 'Pin')} title={props.tr(item.pinned ? 'Unpin' : 'Pin')} onClick={() => void props.saved.update(item.id, { pinned: !item.pinned })}>
                  <Show when={item.pinned} fallback={<Pin size={13} aria-hidden="true" />}><PinOff size={13} aria-hidden="true" /></Show>
                </button>
                <button class={ICON} type="button" aria-label={props.tr('Rename conversation')} title={props.tr('Rename conversation')} onClick={() => setRenaming(item.id)}><Pencil size={13} aria-hidden="true" /></button>
                <button class={`${ICON} ${confirming() === item.id ? 'text-fail' : ''}`} type="button" aria-label={props.tr(confirming() === item.id ? 'Confirm delete' : 'Delete conversation')} title={props.tr(confirming() === item.id ? 'Confirm delete' : 'Delete conversation')} onClick={() => confirmed(item.id, () => void props.saved.remove(item.id))}><Trash2 size={13} aria-hidden="true" /></button>
              </div>
            </li>
          )}</For>
        </ul>
        <button type="button" class="justify-self-start border-0 bg-transparent p-0 text-[11px] text-muted underline-offset-2 hover:text-fail hover:underline" onClick={() => confirmed('all', () => void props.saved.removeAll())}>{props.tr(confirming() === 'all' ? 'Click again to delete every saved chat' : 'Delete all saved chats')}</button>
      </Show>
    </div>
  );
}
