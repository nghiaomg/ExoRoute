import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { MessageSquare, Paperclip, Plus, Send, SlidersHorizontal, Square } from 'lucide-solid';
import SelectSearchSolid from '../../components/ui/SelectSearch';
import { noteDialogClosed, noteDialogOpened, showDashboardToast } from '../../lib/dashboard-ui';
import { modalLayer } from '../../lib/modal-layer';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { createChatStore, type ConnectionState } from './chat.store';
import '../../styles/dialog.css';

export interface DashboardChatPageProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
}

export default function DashboardChatPage(props: DashboardChatPageProps) {
  const store = createChatStore(() => props.tr, props.onConnectionChange);
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;

  onMount(() => {
    store.loadChatParameters();
    void store.loadModels();
  });

  createEffect(() => {
    const open = store.paramsOpen;
    const element = dialog();
    if (!element) return;
    if (!open) {
      layer?.update({ open: false, handleDismiss: false, appendToBody: false });
      layer?.destroy();
      layer = undefined;
      return;
    }
    layer?.destroy();
    const activeLayer = modalLayer(element, { open: true, handleDismiss: false, appendToBody: false });
    layer = activeLayer;
    onCleanup(() => {
      activeLayer.update({ open: false, handleDismiss: false, appendToBody: false });
      activeLayer.destroy();
      if (layer === activeLayer) layer = undefined;
    });
  });

  createEffect(() => {
    if (!store.paramsOpen) return;
    noteDialogOpened();
    onCleanup(noteDialogClosed);
  });

  onCleanup(() => {
    layer?.destroy();
    store.dispose();
  });

  const viaLabel = () => store.selectedOption()?.provider_id ?? '';
  const closeParameters = () => { store.paramsOpen = false; };

  return <div class="chat-page grid min-w-0 max-w-full gap-4">
    <header class="page-heading flex min-w-0 flex-wrap items-end justify-between gap-3">
      <div class="heading-copy min-w-0">
        <h1 class="m-0 text-2xl font-semibold tracking-tight text-chat-ink">{props.tr('Chat')}</h1>
        <p class="m-0 mt-1 text-sm text-chat-muted">{props.tr('Test models through the gateway before wiring them into production.')}</p>
      </div>
      <div class="heading-actions flex shrink-0 items-center gap-2">
        <button class="chat-parameters-button inline-flex h-9 items-center gap-2 rounded-lg border border-chat-line bg-chat-panel px-3 text-sm font-medium text-chat-ink transition-colors hover:bg-chat-hover" type="button" onClick={() => { store.paramsOpen = true; }}>
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{props.tr('Parameters')}</span>
        </button>
      </div>
    </header>

    <div class="page-surface chat-surface min-w-0 max-w-full">
      <div class="chat-layout grid h-[calc(100dvh-12.5rem)] min-h-[28rem] min-w-0 grid-cols-[16rem_minmax(0,1fr)] overflow-hidden rounded-xl border border-chat-line bg-chat-panel max-[680px]:h-auto max-[680px]:min-h-0 max-[680px]:grid-cols-1">
        <aside class="chat-side flex min-h-0 min-w-0 flex-col border-r border-chat-line bg-chat-soft max-[680px]:order-2 max-[680px]:border-r-0 max-[680px]:border-t" aria-label={props.tr('Conversations')}>
          <div class="p-3">
            <button class="chat-new-btn inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-chat-dark text-sm font-medium text-white transition-colors hover:bg-chat-accent" type="button" onClick={store.newChat}>
              <Plus size={15} aria-hidden="true" />
              <span>{props.tr('New conversation')}</span>
            </button>
          </div>
          <div class="chat-sessions grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto px-2 pb-3">
            <For each={store.sessions}>{(session) => <button
              type="button"
              class={`chat-session grid min-w-0 gap-0.5 rounded-lg px-2.5 py-2 text-start transition-colors ${session.id === store.activeSessionId ? 'active bg-chat-active text-chat-ink' : 'text-chat-ink hover:bg-chat-hover'}`}
              aria-current={session.id === store.activeSessionId ? 'true' : undefined}
              onClick={() => store.selectSession(session.id)}
            >
              <strong class="block truncate text-sm font-medium">{session.title}</strong>
              <span class="truncate text-xs text-chat-muted">{props.tr('{label} · {count} messages', { label: session.modelLabel || props.tr('no model'), count: session.messages.length })}</span>
            </button>}</For>
            <Show when={!store.sessions.length}>
              <div class="sidebar-empty grid gap-1 px-2.5 py-6 text-sm text-chat-muted">
                <p class="m-0">{props.tr('No conversations yet.')}</p>
                <small class="text-xs">{props.tr('Conversations you start appear here.')}</small>
              </div>
            </Show>
          </div>
        </aside>

        <section class="chat-main flex min-h-0 min-w-0 flex-col">
          <div class="chat-model-bar flex min-w-0 items-center gap-3 border-b border-chat-line bg-chat-model-bar px-4 py-2.5">
            <span class="chat-model-label shrink-0 text-xs font-medium text-chat-muted">{props.tr('Model')}</span>
            <div class="chat-model-select min-w-0 max-w-md flex-1">
              <SelectSearchSolid
                items={() => store.modelItems}
                value={() => store.selectedModel}
                onValueChange={(next) => { store.selectedModel = next; }}
                display={() => ({ placeholder: props.tr('Select a model'), disabled: store.streaming, pill: true, ariaLabel: props.tr('Select a model'), clearable: false, openOnClick: true, noOptionsText: props.tr('No models found yet'), inputClass: 'h-8! min-h-8! rounded-lg! border-chat-line! bg-chat-panel! px-2.5! py-0! text-sm! shadow-none!' })}
              />
            </div>
            <span class="chat-via ml-auto hidden min-w-0 truncate text-xs text-chat-muted sm:block">{viaLabel()}</span>
          </div>

          <div class="chat-messages flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-color:var(--color-chat-scrollbar)_transparent] [scrollbar-width:thin]" ref={(element) => { store.messagesEl = element; }} aria-live="polite">
            <div class="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5 px-4 py-6">
              <Show when={store.messages.length === 0}>
                <div class="chat-empty m-auto grid justify-items-center gap-3 py-8 text-center">
                  <MessageSquare class="chat-empty-icon size-8 text-chat-muted" aria-hidden="true" />
                  <strong class="text-lg font-semibold text-chat-ink">{props.tr('Start chatting with AI')}</strong>
                  <p class="m-0 text-sm text-chat-muted">{props.tr('Experiment with AI models through the ExoRoute Gateway.')}</p>
                  <Show when={!store.selectedModel}>
                    <p class="m-0 text-sm font-medium text-chat-accent">{props.tr('Choose a model above to start chatting.')}</p>
                  </Show>
                  <div class="chat-suggestions mt-2 flex flex-wrap justify-center gap-2">
                    <button type="button" class="chat-suggestion rounded-lg border border-chat-line bg-chat-panel px-3 py-2 text-sm text-chat-ink transition-colors hover:border-chat-accent hover:text-chat-accent disabled:cursor-not-allowed disabled:opacity-50" disabled={!store.selectedModel || store.streaming} onClick={() => void store.send('Summarize this text in 3 bullet points: ExoRoute is a protocol gateway that normalizes client and provider formats, adds retries, combos, quota tracking, and per-key scoping.')}>{props.tr('Summarize text into 3 bullet points')}</button>
                    <button type="button" class="chat-suggestion rounded-lg border border-chat-line bg-chat-panel px-3 py-2 text-sm text-chat-ink transition-colors hover:border-chat-accent hover:text-chat-accent disabled:cursor-not-allowed disabled:opacity-50" disabled={!store.selectedModel || store.streaming} onClick={() => void store.send('Write a Python retry decorator with exponential backoff')}>{props.tr('Write a Python retry decorator')}</button>
                    <button type="button" class="chat-suggestion rounded-lg border border-chat-line bg-chat-panel px-3 py-2 text-sm text-chat-ink transition-colors hover:border-chat-accent hover:text-chat-accent disabled:cursor-not-allowed disabled:opacity-50" disabled={!store.selectedModel || store.streaming} onClick={() => void store.send('Explain SSE vs WebSocket for LLM streaming')}>{props.tr('Explain SSE vs WebSocket')}</button>
                  </div>
                </div>
              </Show>
              <For each={store.messages}>{(message) => <div class={`chat-msg flex ${message.role === 'user' ? 'user justify-end' : 'assistant justify-start'}`}>
                <div class={`chat-bubble whitespace-pre-wrap break-words text-sm leading-6 ${message.role === 'user' ? 'max-w-[85%] rounded-2xl rounded-br-md bg-chat-dark px-4 py-2.5 text-white' : 'w-full text-chat-ink'} ${message.error ? 'error text-chat-danger' : ''}`}>
                  {message.text}<Show when={message.streaming}><span class="chat-cursor ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-chat-accent align-[-2px]" aria-hidden="true" /></Show>
                </div>
              </div>}</For>
            </div>
          </div>

          <form class="chat-composer mx-auto w-full max-w-3xl px-4 pt-2 pb-4" onSubmit={(event) => { event.preventDefault(); void store.send(); }}>
            <div class="flex items-end gap-2 rounded-2xl border border-chat-line bg-chat-panel p-2 shadow-sm transition-colors focus-within:border-chat-accent">
              <button class="grid size-8 shrink-0 place-items-center rounded-lg p-0 text-chat-muted transition-colors hover:bg-chat-hover hover:text-chat-ink" type="button" title={props.tr('Attach image')} onClick={() => store.fileInput?.click()}>
                <Paperclip size={16} aria-hidden="true" />
              </button>
              <input ref={(element) => { store.fileInput = element; }} type="file" accept="image/*" hidden onChange={store.onAttach} />
              <textarea
                ref={(element) => { store.inputEl = element; }}
                rows="1"
                value={store.composerText}
                placeholder={props.tr('Message the model… (Enter to send, Shift+Enter for newline)')}
                aria-label={props.tr('Message input')}
                class="max-h-40 min-h-8 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-sm leading-6 text-chat-dark placeholder:text-chat-muted focus:outline-none disabled:opacity-60"
                onInput={(event) => { store.composerText = event.currentTarget.value; store.autoGrow(); }}
                onKeyDown={store.onKeydown}
                disabled={store.streaming}
              />
              <Show when={store.streaming} fallback={<button class="chat-send grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-chat-dark text-white transition-colors hover:bg-chat-accent disabled:cursor-not-allowed disabled:opacity-40" type="submit" title={props.tr('Send')} disabled={!store.composerText.trim() || !store.selectedModel}><Send size={15} aria-hidden="true" /></button>}>
                <button class="chat-stop grid size-8 shrink-0 place-items-center rounded-lg border-0 bg-chat-danger text-white transition-colors hover:opacity-90" type="button" title={props.tr('Stop generating')} onClick={store.stop}><Square size={13} aria-hidden="true" /></button>
              </Show>
            </div>
          </form>
        </section>
      </div>
    </div>

    <Show when={store.paramsOpen}>
      <dialog
        ref={setDialog}
        class="modal max-[720px]:fixed max-[720px]:inset-0 max-[720px]:m-0 max-[720px]:h-[100dvh] max-[720px]:max-h-[100dvh] max-[720px]:w-full max-[720px]:max-w-none max-[720px]:rounded-none max-[720px]:border-0"
        aria-labelledby="chat-parameters-title"
        onClick={(event) => { if (event.target === event.currentTarget) closeParameters(); }}
        onCancel={(event) => { event.preventDefault(); closeParameters(); }}
        onClose={closeParameters}
      >
        <div class="modal-card grid min-w-0 content-start">
          <div class="flex items-start justify-between gap-3 px-5 pt-4">
            <h2 class="m-0 text-lg font-semibold tracking-tight text-chat-ink" id="chat-parameters-title">{props.tr('Chat parameters')}</h2>
            <button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={closeParameters}>×</button>
          </div>
          <form class="grid gap-0 px-5 pb-5" onSubmit={(event) => { event.preventDefault(); store.saveChatParameters(); closeParameters(); showDashboardToast(props.tr('Parameters applied to the next request')); }}>
            <p class="modal-description m-0 text-sm text-chat-muted">{props.tr('Applied to the next request through the gateway.')}</p>
            <div class="modal-fields grid grid-cols-2 gap-4 pt-4 max-[680px]:grid-cols-1">
              <label class="chat-field grid gap-1.5 text-sm text-chat-ink">
                {props.tr('Temperature')}
                <input type="range" min="0" max="2" step="0.1" value={store.temperature} class="w-full accent-chat-accent" onInput={(event) => { store.temperature = Number(event.currentTarget.value); }} />
                <span class="range-value text-xs text-chat-muted tabular-nums">{store.temperature.toFixed(1)}</span>
              </label>
              <label class="chat-field grid gap-1.5 text-sm text-chat-ink">
                {props.tr('Max tokens')}
                <input type="number" min="64" max="128000" step="64" value={store.maxTokens} class="h-9 rounded-lg border border-chat-line bg-chat-panel px-2.5 text-sm text-chat-ink" onInput={(event) => { store.maxTokens = Number(event.currentTarget.value); }} />
              </label>
              <label class="chat-field col-span-full grid gap-1.5 text-sm text-chat-ink max-[680px]:col-span-1">
                {props.tr('System prompt')}
                <textarea rows="3" placeholder={props.tr('You are a helpful routing assistant…')} value={store.systemPrompt} class="min-h-20 resize-y rounded-lg border border-chat-line bg-chat-panel px-2.5 py-2 text-sm leading-6 text-chat-ink" onInput={(event) => { store.systemPrompt = event.currentTarget.value; }} />
              </label>
              <label class="chat-check col-span-full flex items-center gap-2 text-sm text-chat-ink max-[680px]:col-span-1">
                <input type="checkbox" checked={store.streamEnabled} class="size-4 accent-chat-accent" onChange={(event) => { store.streamEnabled = event.currentTarget.checked; }} />
                <span>{props.tr('Stream response (SSE)')}</span>
              </label>
            </div>
            <div class="modal-actions mt-4 flex flex-wrap justify-end gap-2 border-t border-rule pt-4">
              <button class="inline-flex h-9 items-center justify-center rounded-lg border border-chat-line bg-chat-panel px-3.5 text-sm font-medium text-chat-ink hover:bg-chat-hover" type="button" onClick={store.resetChatParameters}>{props.tr('Reset to defaults')}</button>
              <button class="inline-flex h-9 items-center justify-center rounded-lg border border-chat-line bg-chat-panel px-3.5 text-sm font-medium text-chat-ink hover:bg-chat-hover" type="button" onClick={closeParameters}>{props.tr('Cancel')}</button>
              <button class="inline-flex h-9 items-center justify-center rounded-lg border-0 bg-chat-dark px-3.5 text-sm font-medium text-white hover:bg-chat-accent" type="submit">{props.tr('Apply')}</button>
            </div>
          </form>
        </div>
      </dialog>
    </Show>
  </div>;
}
