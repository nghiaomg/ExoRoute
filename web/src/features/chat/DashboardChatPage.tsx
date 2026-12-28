import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Paperclip, Plus, Send, SlidersHorizontal, Square, Video } from 'lucide-solid';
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

  return <div class="chat-page grid min-w-0 max-w-full gap-[13px]">
    <div class="page-heading flex min-w-0 items-center justify-between gap-3 max-[680px]:items-stretch max-[680px]:flex-col">
      <div class="heading-copy min-w-0">
        <h1 class="m-0 overflow-hidden text-ellipsis whitespace-nowrap text-chat-ink [font-size:clamp(1.35rem,1.9vw,1.8rem)] font-bold leading-[1.04] tracking-[-0.035em]">{props.tr('Chat')}</h1>
        <p class="m-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-chat-muted [font-size:clamp(0.75rem,0.82vw,0.875rem)] leading-[1.45]">{props.tr('Test models through the gateway before wiring them into production.')}</p>
      </div>
      <div class="heading-actions flex shrink-0 items-center gap-[8px]">
        <button class="action-button chat-parameters-button inline-flex min-h-[clamp(31px,2.95vw,41px)] items-center gap-[8px] rounded-full border-0 bg-chat-panel px-[clamp(9px,1.05vw,15px)] text-[12px]! text-chat-ink font-medium whitespace-nowrap hover:bg-chat-hover" type="button" onClick={() => { store.paramsOpen = true; }}>
          <span class="button-icon grid size-[clamp(21px,2vw,28px)] shrink-0 place-items-center rounded-full bg-chat-ink text-chat-soft"><SlidersHorizontal size={14} aria-hidden="true" /></span>
          <span class="button-label">{props.tr('Parameters')}</span>
        </button>
        <button class="action-button primary inline-flex min-h-[clamp(31px,2.95vw,41px)] items-center gap-[8px] rounded-full border-0 bg-chat-ink px-[clamp(9px,1.05vw,15px)] text-[12px]! text-chat-soft! font-medium whitespace-nowrap hover:bg-chat-dark" type="button" onClick={store.newChat}>
          <span class="button-icon grid size-[clamp(21px,2vw,28px)] shrink-0 place-items-center rounded-full bg-chat-soft text-chat-ink"><Plus size={16} aria-hidden="true" /></span>
          <span class="button-label">{props.tr('Cuộc trò chuyện mới')}</span>
        </button>
      </div>
    </div>

    <div class="page-surface chat-surface grid min-h-0 min-w-0 max-w-full grid-cols-[minmax(0,1fr)] content-start gap-[13px] overflow-auto px-px pb-1 pt-0.5">
      <div class="chat-layout surface grid h-[calc(100svh-320px)] min-h-[480px] min-w-0 grid-cols-[230px_minmax(0,1fr)] gap-[14px] border-0! bg-chat-panel! p-[14px] shadow-none! max-[680px]:h-auto max-[680px]:min-h-0 max-[680px]:grid-cols-1">
        <aside class="chat-side flex min-h-0 min-w-0 flex-col gap-[10px] max-[680px]:order-2" aria-label={props.tr('Conversations')}>
          <button class="chat-new-btn inline-flex min-h-[38px] items-center justify-center gap-[7px] rounded-xl border border-dashed border-chat-line bg-chat-soft text-[12px]! text-chat-muted font-medium transition-colors hover:border-chat-accent hover:bg-chat-active hover:text-chat-accent" type="button" onClick={store.newChat}>
            <Plus size={15} aria-hidden="true" />
            <span>{props.tr('Cuộc trò chuyện mới')}</span>
          </button>
          <div class="chat-sessions grid min-h-0 content-start gap-1.5 overflow-y-auto">
            <For each={store.sessions}>{(session) => <button
              type="button"
              class={`chat-session grid min-w-0 gap-[3px] rounded-[11px] border px-3 py-[10px] text-start transition-colors ${session.id === store.activeSessionId ? 'active border-chat-active-line bg-chat-active' : 'border-transparent bg-transparent hover:bg-chat-hover'}`}
              aria-current={session.id === store.activeSessionId ? 'true' : undefined}
              onClick={() => store.selectSession(session.id)}
            >
              <strong class="block overflow-hidden text-ellipsis whitespace-nowrap text-chat-ink [font-size:clamp(0.75rem,0.88vw,0.875rem)] font-semibold">{session.title}</strong>
              <span class="text-chat-muted [font-size:clamp(0.625rem,0.66vw,0.6875rem)]">{props.tr('{label} · {count} messages', { label: session.modelLabel || props.tr('no model'), count: session.messages.length })}</span>
            </button>}</For>
            <Show when={!store.sessions.length}>
              <div class="sidebar-empty grid justify-items-center gap-[8px] px-5 py-[30px] text-center text-chat-muted">
                <p class="m-0 mb-2 [font-size:clamp(0.75rem,0.82vw,0.875rem)]">{props.tr('No conversations yet.')}</p>
                <small class="[font-size:clamp(0.625rem,0.66vw,0.6875rem)]">{props.tr('Conversations you start appear here.')}</small>
              </div>
            </Show>
          </div>
        </aside>

        <section class="chat-main flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[13px] bg-chat-surface max-[680px]:min-h-[60svh]">
          <div class="chat-model-bar flex min-w-0 items-center gap-[10px] bg-chat-model-bar px-[14px] py-[10px]">
            <span class="chat-model-label shrink-0 text-chat-muted [font-size:clamp(0.625rem,0.66vw,0.6875rem)] font-semibold uppercase tracking-[0.04em]">{props.tr('Model')}</span>
            <div class="chat-model-select flex min-h-8 min-w-0 flex-1 items-center rounded-[9px] border border-chat-line bg-chat-panel px-[10px] text-chat-ink [font-size:clamp(0.6875rem,0.72vw,0.75rem)] font-medium">
              <SelectSearchSolid
                items={() => store.modelItems}
                value={() => store.selectedModel}
                onValueChange={(next) => { store.selectedModel = next; }}
                display={() => ({ placeholder: props.tr('Select a model'), disabled: store.streaming, pill: true, ariaLabel: props.tr('Select a model'), clearable: false, openOnClick: true, noOptionsText: props.tr('No models found yet'), inputClass: 'h-[30px]! min-h-[30px]! rounded-none! border-0! bg-transparent! px-0! py-0! shadow-none! [font:inherit]!' })}
              />
            </div>
            <span class="chat-via ml-auto shrink-0 text-chat-muted [font-size:clamp(0.625rem,0.66vw,0.6875rem)] whitespace-nowrap">{viaLabel()}</span>
          </div>

          <div class="chat-messages flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-[18px] [scrollbar-color:var(--color-chat-scrollbar)_transparent] [scrollbar-width:thin]" ref={(element) => { store.messagesEl = element; }} aria-live="polite">
            <Show when={store.messages.length === 0}>
              <div class="chat-empty m-auto grid justify-items-center gap-[8px] px-5 py-[30px] text-center text-chat-muted">
                <Video class="chat-empty-icon size-[34px] text-chat-line" aria-hidden="true" />
                <strong class="text-chat-ink [font-size:clamp(1rem,1.35vw,1.25rem)]">{props.tr('Start chatting with AI')}</strong>
                <p class="mb-2 mt-0 [font-size:clamp(0.75rem,0.82vw,0.875rem)]">{props.tr('Experiment with AI models through the ExoRoute Gateway.')}</p>
                <div class="chat-suggestions flex flex-wrap justify-center gap-[8px]">
                  <button type="button" class="chat-suggestion rounded-full border border-chat-line bg-chat-panel px-[13px] py-2 text-[11px]! text-chat-muted transition-colors hover:border-chat-accent hover:text-chat-accent" onClick={() => void store.send('Summarize this text in 3 bullet points: ExoRoute is a protocol gateway that normalizes client and provider formats, adds retries, combos, quota tracking, and per-key scoping.')}>{props.tr('Summarize text into 3 bullet points')}</button>
                  <button type="button" class="chat-suggestion rounded-full border border-chat-line bg-chat-panel px-[13px] py-2 text-[11px]! text-chat-muted transition-colors hover:border-chat-accent hover:text-chat-accent" onClick={() => void store.send('Write a Python retry decorator with exponential backoff')}>{props.tr('Write a Python retry decorator')}</button>
                  <button type="button" class="chat-suggestion rounded-full border border-chat-line bg-chat-panel px-[13px] py-2 text-[11px]! text-chat-muted transition-colors hover:border-chat-accent hover:text-chat-accent" onClick={() => void store.send('Explain SSE vs WebSocket for LLM streaming')}>{props.tr('Explain SSE vs WebSocket')}</button>
                </div>
              </div>
            </Show>
            <For each={store.messages}>{(message) => <div class={`chat-msg flex ${message.role === 'user' ? 'user justify-end' : 'assistant justify-start'}`}>
              <div class={`chat-bubble max-w-[min(78%,640px)] whitespace-pre-wrap break-words rounded-[15px] px-[15px] py-[11px] [font-size:clamp(0.75rem,0.82vw,0.875rem)] leading-[1.45] ${message.role === 'user' ? 'rounded-br-[5px] bg-chat-dark text-white' : 'rounded-bl-[5px] border border-chat-line bg-chat-panel text-chat-ink'} ${message.error ? 'error text-chat-danger' : ''}`}>
                {message.text}<Show when={message.streaming}><span class="chat-cursor ml-0.5 inline-block h-[14px] w-2 animate-pulse rounded-[2px] bg-chat-accent align-[-2px]" aria-hidden="true" /></Show>
              </div>
            </div>}</For>
          </div>

          <form class="chat-composer flex items-end gap-[9px] border-t border-chat-line bg-chat-soft px-[14px] py-3" onSubmit={(event) => { event.preventDefault(); void store.send(); }}>
            <button class="icon-action grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-chat-line bg-chat-panel text-chat-muted transition-colors hover:border-chat-accent hover:text-chat-accent" type="button" title={props.tr('Attach image')} onClick={() => store.fileInput?.click()}>
              <Paperclip size={14} aria-hidden="true" />
            </button>
            <input ref={(element) => { store.fileInput = element; }} type="file" accept="image/*" hidden onChange={store.onAttach} />
            <textarea
              ref={(element) => { store.inputEl = element; }}
              rows="1"
              value={store.composerText}
              placeholder={props.tr('Message the model… (Enter to send, Shift+Enter for newline)')}
              aria-label={props.tr('Message input')}
              class="min-h-10 max-h-[140px] min-w-0 flex-1 resize-none rounded-xl border border-chat-line bg-chat-panel px-[13px] py-[10px] text-chat-dark [font-size:clamp(0.75rem,0.82vw,0.875rem)]! leading-[1.45] placeholder:text-chat-muted focus:border-chat-accent focus:outline-none focus:ring-2 focus:ring-chat-accent/10 disabled:opacity-60"
              onInput={(event) => { store.composerText = event.currentTarget.value; store.autoGrow(); }}
              onKeyDown={store.onKeydown}
              disabled={store.streaming}
            />
            <Show when={store.streaming} fallback={<button class="chat-send grid size-10 shrink-0 place-items-center rounded-xl border-0 bg-chat-dark text-white transition-colors hover:bg-chat-accent disabled:cursor-not-allowed disabled:opacity-50" type="submit" title={props.tr('Send')} disabled={!store.composerText.trim() || !store.selectedModel}><Send size={17} aria-hidden="true" /></button>}>
              <button class="chat-stop grid size-10 shrink-0 place-items-center rounded-xl border-0 bg-chat-danger text-white transition-colors hover:bg-chat-danger/90" type="button" title={props.tr('Stop generating')} onClick={store.stop}><Square size={14} aria-hidden="true" /></button>
            </Show>
          </form>
        </section>
      </div>
    </div>

    <Show when={store.paramsOpen}>
      <dialog
        ref={setDialog}
        class="modal max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!"
        aria-labelledby="chat-parameters-title"
        onClick={(event) => { if (event.target === event.currentTarget) closeParameters(); }}
        onCancel={(event) => { event.preventDefault(); closeParameters(); }}
        onClose={closeParameters}
      >
        <div class="modal-card grid min-w-0 content-start">
          <div class="modal-heading flex items-start justify-between gap-3 px-5 pt-[18px]">
            <div>
              <h2 class="modal-title m-0 text-chat-ink [font-size:clamp(1rem,1.35vw,1.25rem)] tracking-[-0.035em]" id="chat-parameters-title">{props.tr('Chat parameters')}</h2>
            </div>
            <button class="modal-close" type="button" aria-label={props.tr('Close dialog')} onClick={closeParameters}>×</button>
          </div>
          <form class="grid gap-0 px-5 pb-5" onSubmit={(event) => { event.preventDefault(); store.saveChatParameters(); closeParameters(); showDashboardToast(props.tr('Parameters applied to the next request')); }}>
            <p class="modal-description m-0 text-chat-muted [font-size:clamp(0.6875rem,0.72vw,0.75rem)]">{props.tr('Applied to the next request through the gateway.')}</p>
            <div class="modal-fields grid grid-cols-2 gap-3 max-[680px]:grid-cols-1">
              <label class="chat-field grid gap-1.5 text-chat-muted [font-size:clamp(0.75rem,0.82vw,0.875rem)]">
                {props.tr('Temperature')}
                <input type="range" min="0" max="2" step="0.1" value={store.temperature} class="w-full accent-chat-accent" onInput={(event) => { store.temperature = Number(event.currentTarget.value); }} />
                <span class="range-value text-chat-muted [font-size:clamp(0.6875rem,0.72vw,0.75rem)] tabular-nums">{store.temperature.toFixed(1)}</span>
              </label>
              <label class="chat-field grid gap-1.5 text-chat-muted [font-size:clamp(0.75rem,0.82vw,0.875rem)]">
                {props.tr('Max tokens')}
                <input type="number" min="64" max="128000" step="64" value={store.maxTokens} class="rounded-[9px] border border-chat-line bg-chat-panel px-[10px] py-2 text-chat-ink" onInput={(event) => { store.maxTokens = Number(event.currentTarget.value); }} />
              </label>
              <label class="chat-field col-span-full grid gap-1.5 text-chat-muted [font-size:clamp(0.75rem,0.82vw,0.875rem)] max-[680px]:col-span-1">
                {props.tr('System prompt')}
                <textarea rows="3" placeholder={props.tr('You are a helpful routing assistant…')} value={store.systemPrompt} class="min-h-[92px] resize-y rounded-[9px] border border-chat-line bg-chat-panel px-[10px] py-2 leading-normal text-chat-ink" onInput={(event) => { store.systemPrompt = event.currentTarget.value; }} />
              </label>
              <label class="chat-check col-span-full flex flex-row items-center gap-[9px] text-chat-muted [font-size:clamp(0.75rem,0.82vw,0.875rem)] max-[680px]:col-span-1">
                <input type="checkbox" checked={store.streamEnabled} class="size-4 accent-chat-accent" onChange={(event) => { store.streamEnabled = event.currentTarget.checked; }} />
                <span>{props.tr('Stream response (SSE)')}</span>
              </label>
            </div>
            <div class="modal-actions mt-3 flex flex-wrap justify-end gap-[8px] border-t border-[var(--rule)] pt-3">
              <button class="page-action inline-flex min-h-9 items-center justify-center rounded-full border-0 bg-chat-soft px-[14px] text-chat-ink [font-size:clamp(0.75rem,0.82vw,0.875rem)] font-medium" type="button" onClick={store.resetChatParameters}>{props.tr('Reset to defaults')}</button>
              <button class="page-action inline-flex min-h-9 items-center justify-center rounded-full border-0 bg-chat-soft px-[14px] text-chat-ink [font-size:clamp(0.75rem,0.82vw,0.875rem)] font-medium" type="button" onClick={closeParameters}>{props.tr('Cancel')}</button>
              <button class="page-action primary inline-flex min-h-9 items-center justify-center rounded-full border-0 bg-chat-ink px-[14px] text-chat-soft [font-size:clamp(0.75rem,0.82vw,0.875rem)] font-medium" type="submit">{props.tr('Apply')}</button>
            </div>
          </form>
        </div>
      </dialog>
    </Show>
  </div>;
}
