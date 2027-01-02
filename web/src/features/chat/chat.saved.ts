import { createSignal } from 'solid-js';
import { conversationApi } from '../../lib/api/endpoints/conversations';
import { downloadBlobFile } from '../../lib/browser/download';
import { storageGet, storageSetBestEffort } from '../../lib/browser/storage';
import type { Translate } from '../../lib/format';
import type { SavedChatMessage, SavedConversationSummary } from '../../lib/types';
import { showDashboardErrorToast } from '../../lib/ui/dashboard-ui';
import { conversationToJson, conversationToMarkdown } from './chat.export';
import type { ChatStore } from './chat.store';

const ENABLED_KEY = 'exoroute:chat:save_conversations';

/** Saving is off until the operator turns it on in this browser. */
export function createSavedChats(chat: ChatStore, getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const [enabled, setEnabledSignal] = createSignal(storageGet(ENABLED_KEY) === 'true');
  const [items, setItems] = createSignal<SavedConversationSummary[]>([]);
  const [query, setQuery] = createSignal('');
  const [listError, setListError] = createSignal('');
  let listGeneration = 0;
  // Saves run one at a time, so a conversation is never created twice.
  let queue: Promise<void> = Promise.resolve();

  async function attempt(operation: () => Promise<void>): Promise<void> {
    try {
      await operation();
    } catch (error) {
      showDashboardErrorToast(error instanceof Error ? error.message : translate('Could not update saved conversations.'));
    }
  }

  async function refresh(): Promise<void> {
    const generation = ++listGeneration;
    // A list that cannot load is reported in its panel: it runs on page load
    // and must not replace the notice of what the operator is doing.
    try {
      const result = await conversationApi.list(query().trim());
      if (generation !== listGeneration) return;
      setItems(result.conversations);
      setListError('');
    } catch (error) {
      if (generation === listGeneration) setListError(error instanceof Error ? error.message : translate('Could not update saved conversations.'));
    }
  }

  function transcript(sessionId: number): SavedChatMessage[] {
    const session = chat.sessions.find((item) => item.id === sessionId);
    return (session?.messages ?? [])
      .filter((message) => !message.streaming)
      .map(({ role, text, reasoning, error, stats }) => ({ role, text, reasoning, error, stats }));
  }

  function persist(sessionId: number): Promise<void> {
    queue = queue.then(() => attempt(async () => {
      const session = chat.sessions.find((item) => item.id === sessionId);
      const messages = transcript(sessionId);
      if (!enabled() || !session || session.temporary || !messages.length) return;
      const input = { title: session.title, model_label: session.modelLabel, messages };
      if (session.savedId) await conversationApi.replace(session.savedId, input);
      else chat.setSavedId(sessionId, (await conversationApi.create(input)).id);
      await refresh();
    }));
    return queue;
  }

  function setEnabled(next: boolean): void {
    setEnabledSignal(next);
    storageSetBestEffort(ENABLED_KEY, String(next));
    if (next && chat.activeSessionId !== null) void persist(chat.activeSessionId);
  }

  function search(value: string): void {
    setQuery(value);
    void refresh();
  }

  async function open(id: string): Promise<void> {
    await attempt(async () => {
      chat.openSaved(await conversationApi.get(id));
    });
  }

  async function update(id: string, patch: { title?: string; pinned?: boolean }): Promise<void> {
    await attempt(async () => {
      await conversationApi.update(id, patch);
      if (patch.title) chat.renameSaved(id, patch.title);
      await refresh();
    });
  }

  async function remove(id: string): Promise<void> {
    await attempt(async () => {
      await conversationApi.remove(id);
      chat.forgetSaved(id);
      await refresh();
    });
  }

  async function removeAll(): Promise<void> {
    await attempt(async () => {
      await conversationApi.removeAll();
      chat.forgetSaved();
      await refresh();
    });
  }

  function exportActive(format: 'md' | 'json'): void {
    const session = chat.activeSession;
    if (!session?.messages.length) return;
    const conversation = session.messages.map((message) => ({
      id: String(message.id),
      role: message.role,
      text: message.error ? '' : message.text,
      reasoning: message.reasoning,
      model: message.role === 'assistant' ? session.modelLabel : undefined,
      error: message.error ? message.text : null,
    }));
    const body = format === 'md' ? conversationToMarkdown(conversation, session.title) : conversationToJson(conversation);
    downloadBlobFile(`conversation.${format}`, new Blob([body], { type: format === 'md' ? 'text/markdown' : 'application/json' }));
  }

  return { enabled, setEnabled, items, query, listError, search, refresh, persist, open, update, remove, removeAll, exportActive };
}

export type SavedChats = ReturnType<typeof createSavedChats>;
