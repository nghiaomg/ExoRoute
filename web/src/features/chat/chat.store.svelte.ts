import { storageGet, storageSet } from '../../lib/storage';
import { CHAT_PARAMETER_DEFAULTS, CHAT_PARAMETERS_KEY, clampChatParameters, parseChatParameters } from './chat.params';
import { buildChatHistory } from './chat.history';
import { createDeltaBuffer } from './chat.streaming';
import { raceWithDeadline, CHAT_REQUEST_TIMEOUT_MS, MODEL_LIST_TIMEOUT_MS, type DeadlineRace } from './chat.deadline';
import { loadLastModelId, saveLastModelId, defaultModelId } from './chat.models';
import { IMAGE_MEDIA_TYPES, MAX_ATTACHMENT_BYTES, MAX_CHAT_ATTACHMENTS, MAX_TOTAL_ATTACHMENT_BYTES } from './chat.limits';
import { totalAttachmentBytes, validateDraft, type ChatDraft } from './chat.draft';
import { workspaceChatApi } from '../../lib/api';
import { streamWorkspaceChat } from '../../lib/api/workspace-chat-stream';
import type { Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { ChatAttachmentInput, ChatConversationMessage, WorkspaceChatInput, WorkspaceChatModelOption, WorkspaceChatModelsResult, WorkspaceChatUsage } from '../../lib/types';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';
export interface ChatMessage { id: number; role: 'user' | 'assistant'; text: string; streaming?: boolean; error?: boolean; reasoning?: string; usage?: WorkspaceChatUsage | null; durationMs?: number; model?: string; stopped?: boolean; }
export interface Session { id: number; title: string; modelLabel: string; messages: ChatMessage[]; }

export function createChatStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  interface ChatMessage {
    id: number;
    role: 'user' | 'assistant';
    text: string;
    streaming?: boolean;
    error?: boolean;
    reasoning?: string;
    usage?: WorkspaceChatUsage | null;
    durationMs?: number;
    model?: string;
    stopped?: boolean;
  }

  interface Session {
    id: number;
    title: string;
    modelLabel: string;
    messages: ChatMessage[];
  }

  let sessions = $state<Session[]>([]);
  let activeSessionId = $state<number | null>(null);
  let conversationSearch = $state('');
  let modelOptions = $state<WorkspaceChatModelOption[]>([]);
  let selectedModel = $state('');
  let messagesEl: HTMLElement;
  let inputEl: HTMLTextAreaElement;
  let composerText = $state('');
  let streaming = $state(false);
  let streamController: AbortController | null = null;
  // The turn in flight, owned by its session (not whichever session is active
  // when stop() runs) so stop/patches always hit the originating bubble.
  let activeTurn: { sessionId: number; assistantId: number; text: string; stopped: boolean } | null = null;
  let modelsRace: DeadlineRace<WorkspaceChatModelsResult> | null = null;
  let msgSeq = 0;
  let sessionSeq = 0;

  // Parameters dialog. The backend validates temperature in [0, 2] and
  // max_tokens in [1, 131072] (128 * 1024), and caps the system prompt at
  // 32k chars; the UI clamps to the same bounds before anything is sent.
  let paramsOpen = $state(false);
  let temperature = $state(CHAT_PARAMETER_DEFAULTS.temperature);
  let maxTokens = $state(CHAT_PARAMETER_DEFAULTS.maxTokens);
  let systemPrompt = $state(CHAT_PARAMETER_DEFAULTS.systemPrompt);
  let streamEnabled = $state(CHAT_PARAMETER_DEFAULTS.streamEnabled);

  // The testbench parameters survive reloads as a plain, non-sensitive UI
  // preference; a corrupted or half-typed record falls back field-by-field.
  function loadChatParameters(): void {
    const values = parseChatParameters(storageGet(CHAT_PARAMETERS_KEY));
    if (!values) return;
    temperature = values.temperature;
    maxTokens = values.maxTokens;
    systemPrompt = values.systemPrompt;
    streamEnabled = values.streamEnabled;
  }

  function saveChatParameters(): void {
    try {
      const values = clampChatParameters({ temperature, maxTokens, systemPrompt, streamEnabled });
      temperature = values.temperature;
      maxTokens = values.maxTokens;
      systemPrompt = values.systemPrompt;
      streamEnabled = values.streamEnabled;
      storageSet(CHAT_PARAMETERS_KEY, JSON.stringify(values));
    } catch {
      // Storage unavailable: keep the in-memory values for this session.
    }
  }

  function resetChatParameters(): void {
    temperature = CHAT_PARAMETER_DEFAULTS.temperature;
    maxTokens = CHAT_PARAMETER_DEFAULTS.maxTokens;
    systemPrompt = CHAT_PARAMETER_DEFAULTS.systemPrompt;
    streamEnabled = CHAT_PARAMETER_DEFAULTS.streamEnabled;
    saveChatParameters();
    showDashboardToast(translate('Defaults restored'));
  }
  let pendingAttachments = $state<ChatAttachmentInput[]>([]);
  // Initialize with null, never undefined: `Input.element` declares a fallback
  // (`$bindable(null)`), and Svelte 5 throws props_invalid_value when a bind
  // passes `undefined` to a prop that has one — which crashed the whole chat
  // page at mount, leaving the shell skeleton stuck.
  let fileInput = $state<HTMLInputElement | null>(null);

  const activeSession = $derived(sessions.find((s) => s.id === activeSessionId) ?? null);
  const messages = $derived(activeSession?.messages ?? []);
  const filteredSessions = $derived(
    conversationSearch.trim()
      ? sessions.filter((session) =>
          `${session.title} ${session.modelLabel}`.toLowerCase().includes(conversationSearch.trim().toLowerCase()),
        )
      : sessions,
  );

  function selectedOption(): WorkspaceChatModelOption | undefined {
    return modelOptions.find((m) => m.id === selectedModel);
  }

  function modelLabel(option: WorkspaceChatModelOption): string {
    return `${option.model} · ${option.provider_id}`;
  }

  /** Searchable picker rows: the model name as the label, with the full id kept searchable. */
  const modelItems = $derived(
    modelOptions.map((option) => ({
      label: option.model,
      hint: option.provider_id,
      keywords: option.id,
      value: option.id,
    })),
  );

  function scrollBottom() {
    requestAnimationFrame(() => {
      if (messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function patchActive(fn: (session: Session) => void) {
    sessions = sessions.map((s) => (s.id === activeSessionId ? (() => { const copy = { ...s, messages: [...s.messages] }; fn(copy); return copy; })() : s));
  }

  function patchMessage(sessionId: number, messageId: number, patch: Partial<ChatMessage>) {
    sessions = sessions.map((s) => s.id !== sessionId ? s : {
      ...s,
      messages: s.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
    });
  }

  function ensureSession(): Session {
    if (activeSession) return activeSession;
    sessionSeq += 1;
    const session: Session = {
      id: sessionSeq,
      title: 'New conversation',
      modelLabel: selectedOption() ? modelLabel(selectedOption()!) : '',
      messages: [],
    };
    sessions = [...sessions, session];
    activeSessionId = session.id;
    return session;
  }

  async function loadModels() {
    // A hung model list must not wedge the picker forever: race the shared
    // client against a page-owned deadline, cancelling any superseded load.
    modelsRace?.cancel();
    const race = raceWithDeadline((signal) => workspaceChatApi.chatModels(signal), MODEL_LIST_TIMEOUT_MS);
    modelsRace = race;
    const outcome = await race.outcome;
    if (modelsRace !== race) return;
    modelsRace = null;
    if (outcome.kind === 'ok') {
      modelOptions = outcome.value.models;
      selectedModel = defaultModelId(modelOptions, selectedModel, loadLastModelId());
      if (selectedModel) saveLastModelId(selectedModel);
      if (outcome.value.truncated) showDashboardToast(translate('Model list truncated'));
      onConnectionChange('loaded');
    } else if (outcome.kind === 'timeout' || outcome.kind === 'error') {
      onConnectionChange('error');
      showDashboardToast(outcome.kind === 'error' && outcome.error instanceof Error ? outcome.error.message : translate('Could not load chat models'));
    }
  }

  async function send(rawText?: string) {
    const text = (rawText ?? composerText).trim();
    const option = selectedOption();
    if (!text || streaming || !option) return;

    const session = ensureSession();
    const prior: ChatConversationMessage[] = session.messages
      .filter((m) => !m.streaming && !m.error && !m.stopped && m.id !== -1)
      .map((m) => ({
        id: String(m.id),
        role: m.role,
        text: m.text,
        error: m.error ? 'error' : null,
        stopped: m.stopped ?? false,
      }));
    const history = buildChatHistory(prior).history;
    const attachments = pendingAttachments;
    const clamped = clampChatParameters({ temperature, maxTokens, systemPrompt, streamEnabled });
    const draft: ChatDraft = {
      providerId: option.provider_id,
      modelId: option.id,
      message: text,
      systemPrompt: clamped.systemPrompt,
      thinkingMode: 'default',
      thinkingOverride: '',
      attachments,
      temperature: String(clamped.temperature),
      topP: '',
      maxTokens: String(clamped.maxTokens),
    };
    const validated = validateDraft(draft, []);
    if (!validated.ok) {
      showDashboardToast(translate(validated.errorKey));
      return;
    }
    const input: WorkspaceChatInput = {
      ...validated.input,
      history: history.length ? history : null,
    };

    if (session.title === 'New conversation') {
      session.title = text.length > 42 ? `${text.slice(0, 42)}…` : text;
      sessions = [...sessions];
    }
    session.modelLabel = modelLabel(option);

    msgSeq += 1;
    const userMsg: ChatMessage = { id: msgSeq, role: 'user', text };
    patchActive((s) => { s.messages.push(userMsg); });
    composerText = '';
    if (inputEl) inputEl.style.height = 'auto';
    scrollBottom();
    pendingAttachments = [];

    msgSeq += 1;
    const assistantId = msgSeq;
    patchActive((s) => { s.messages.push({ id: assistantId, role: 'assistant', text: '', streaming: true }); });
    scrollBottom();

    streaming = true;
    streamController = new AbortController();
    const controller = streamController;
    const turn = { sessionId: session.id, assistantId, text: '', stopped: false };
    activeTurn = turn;
    let accumulated = '';
    let accumulatedReasoning = '';
    let finished = false;
    const startedAt = Date.now();
    // Batch deltas per animation frame: a fast token stream must not
    // re-render the conversation once per token.
    const deltaBuffer = createDeltaBuffer((textDelta, reasoningDelta) => {
      if (finished) return;
      if (textDelta) accumulated += textDelta;
      if (reasoningDelta) accumulatedReasoning += reasoningDelta;
      turn.text = accumulated;
      patchMessage(session.id, assistantId, { text: accumulated, reasoning: accumulatedReasoning || undefined });
      scrollBottom();
    });

    const finish = (errorText?: string, done?: { reasoning?: string | null; usage?: WorkspaceChatUsage | null; durationMs?: number; model?: string }) => {
      if (finished) return;
      // Apply queued deltas before flipping the guard: the buffer callback
      // ignores work after finish, so pending text must land first.
      deltaBuffer.flush();
      finished = true;
      const wasStopped = turn.stopped || controller.signal.aborted === true;
      // A stale finish must not clear a newer turn's controller or streaming
      // state (stop() followed immediately by a new send in the same session).
      if (streamController === controller) {
        streaming = false;
        streamController = null;
      }
      if (activeTurn === turn) activeTurn = null;
      const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
      const patch: Partial<ChatMessage> = { streaming: false };
      if (done?.usage !== undefined) patch.usage = done.usage;
      if (done?.durationMs !== undefined) patch.durationMs = done.durationMs;
      if (done?.model) patch.model = done.model;
      if (done?.reasoning !== undefined && done.reasoning !== null) patch.reasoning = done.reasoning;
      else if (accumulatedReasoning) patch.reasoning = accumulatedReasoning;
      if (wasStopped) {
        patch.stopped = true;
        patch.text = accumulated ? translate('{text} ▌[stopped]', { text: accumulated }) : accumulated;
      } else if (errorText) {
        patch.error = true;
        patch.text = accumulated || errorText;
      } else {
        patch.text = accumulated;
      }
      patchMessage(session.id, assistantId, patch);
      if (!errorText && !wasStopped) showDashboardToast(translate('Responded via {model} ({duration}s)', { model: option.model, duration }));
      scrollBottom();
    };

    if (!streamEnabled) {
      const race = raceWithDeadline(
        (signal) => {
          const listener = () => controller.abort();
          if (signal.aborted) controller.abort();
          else signal.addEventListener('abort', listener, { once: true });
          return workspaceChatApi.chat(input, controller.signal).finally(() => {
            signal.removeEventListener('abort', listener);
          });
        },
        CHAT_REQUEST_TIMEOUT_MS,
      );
      const outcome = await race.outcome;
      if (outcome.kind === 'ok') {
        const result = outcome.value;
        accumulated = result.reply;
        accumulatedReasoning = result.reasoning ?? '';
        turn.text = accumulated;
        finish(undefined, { reasoning: result.reasoning ?? null, usage: result.usage ?? null, durationMs: result.duration_ms, model: result.model || undefined });
      } else if (outcome.kind === 'timeout') {
        controller.abort();
        finish(translate('Request timed out after {seconds} seconds. Check that the gateway is running and try again.', { seconds: Math.round(CHAT_REQUEST_TIMEOUT_MS / 1000) }));
      } else if (outcome.kind === 'error') {
        if (turn.stopped || controller.signal.aborted) finish();
        else finish(outcome.error instanceof Error ? outcome.error.message : translate('Chat request failed'));
      } else if (turn.stopped || controller.signal.aborted) {
        finish();
      }
      return;
    }

    try {
      await streamWorkspaceChat(input, {
        onTextDelta: (delta) => deltaBuffer.push(delta, ''),
        onReasoningDelta: (delta) => deltaBuffer.push('', delta),
        onDone: (done) => finish(undefined, {
          usage: done.input_tokens !== null || done.output_tokens !== null
            ? { input_tokens: done.input_tokens ?? 0, output_tokens: done.output_tokens ?? 0 }
            : null,
          durationMs: done.duration_ms,
          model: done.model || undefined,
        }),
        onError: (message) => finish(message),
      }, controller.signal);
    } catch (error) {
      if (turn.stopped || controller.signal.aborted) finish();
      else finish(error instanceof Error ? error.message : translate('Chat stream failed'));
    }
  }

  function stop() {
    const turn = activeTurn;
    if (turn) turn.stopped = true;
    streamController?.abort();
    streamController = null;
    streaming = false;
    if (turn) {
      patchMessage(turn.sessionId, turn.assistantId, {
        streaming: false,
        stopped: true,
        text: turn.text ? translate('{text} ▌[stopped]', { text: turn.text }) : turn.text,
      });
    }
    showDashboardToast(translate('Generation stopped'));
  }

  function newChat() {
    stop();
    activeSessionId = null;
    showDashboardToast(translate('New conversation started'));
  }

  function selectSession(id: number) {
    // Switching mid-turn would show the outgoing stream's bubble under the
    // incoming session; the history list disables itself while streaming too.
    if (streaming) return;
    activeSessionId = id;
  }

  function chooseModel(next: string) {
    selectedModel = next;
    if (next) saveLastModelId(next);
  }

  function autoGrow() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 140)}px`;
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  async function onAttach(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    (event.currentTarget as HTMLInputElement).value = '';
    if (!file) return;
    if (pendingAttachments.length >= MAX_CHAT_ATTACHMENTS) {
      showDashboardToast(translate('Too many attachments.'));
      return;
    }
    if (!(IMAGE_MEDIA_TYPES as readonly string[]).includes(file.type)) {
      showDashboardToast(translate('Only image attachments are supported here'));
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      showDashboardToast(translate('Attachment exceeds {size} MB', { size: Math.round(MAX_ATTACHMENT_BYTES / 1_000_000) }));
      return;
    }
    if (totalAttachmentBytes(pendingAttachments) + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
      showDashboardToast(translate('Attachments are too large.'));
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    // Re-check after the async read: another attach may have queued meanwhile.
    if (pendingAttachments.length >= MAX_CHAT_ATTACHMENTS) {
      showDashboardToast(translate('Too many attachments.'));
      return;
    }
    if (totalAttachmentBytes(pendingAttachments) + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
      showDashboardToast(translate('Attachments are too large.'));
      return;
    }
    pendingAttachments = [...pendingAttachments, {
      kind: 'image',
      media_type: file.type,
      data: dataUrl.split(',')[1] ?? '',
      filename: file.name,
    }];
    showDashboardToast(translate('Attached {name}', { name: file.name }));
  }


  function dispose() {
    if (activeTurn) activeTurn.stopped = true;
    streamController?.abort();
    streamController = null;
    modelsRace?.cancel();
  }
  return { dispose, loadChatParameters, saveChatParameters, loadModels, send, stop, newChat, selectSession, autoGrow, onKeydown, onAttach, selectedOption, modelLabel, resetChatParameters, chooseModel, get sessions() { return sessions; }, set sessions(value: typeof sessions) { sessions = value; }, get activeSessionId() { return activeSessionId; }, set activeSessionId(value: typeof activeSessionId) { activeSessionId = value; }, get conversationSearch() { return conversationSearch; }, set conversationSearch(value: typeof conversationSearch) { conversationSearch = value; }, get modelOptions() { return modelOptions; }, set modelOptions(value: typeof modelOptions) { modelOptions = value; }, get selectedModel() { return selectedModel; }, set selectedModel(value: typeof selectedModel) { selectedModel = value; }, get composerText() { return composerText; }, set composerText(value: typeof composerText) { composerText = value; }, get streaming() { return streaming; }, set streaming(value: typeof streaming) { streaming = value; }, get paramsOpen() { return paramsOpen; }, set paramsOpen(value: typeof paramsOpen) { paramsOpen = value; }, get temperature() { return temperature; }, set temperature(value: typeof temperature) { temperature = value; }, get maxTokens() { return maxTokens; }, set maxTokens(value: typeof maxTokens) { maxTokens = value; }, get systemPrompt() { return systemPrompt; }, set systemPrompt(value: typeof systemPrompt) { systemPrompt = value; }, get streamEnabled() { return streamEnabled; }, set streamEnabled(value: typeof streamEnabled) { streamEnabled = value; }, get pendingAttachments() { return pendingAttachments; }, set pendingAttachments(value: typeof pendingAttachments) { pendingAttachments = value; }, get messagesEl() { return messagesEl; }, set messagesEl(v: HTMLElement) { messagesEl = v; }, get inputEl() { return inputEl; }, set inputEl(v: HTMLTextAreaElement) { inputEl = v; }, get fileInput() { return fileInput; }, set fileInput(v: HTMLInputElement | null) { fileInput = v; }, get activeSession() { return activeSession; }, get messages() { return messages; }, get filteredSessions() { return filteredSessions; }, get modelItems() { return modelItems; } };
}
