import { createMemo, createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { storageGet, storageSet } from '../../lib/browser/storage';
import { CHAT_MAX_TOKENS_LIMIT, CHAT_PARAMETER_DEFAULTS, CHAT_PARAMETERS_KEY, CHAT_SYSTEM_PROMPT_LIMIT, clampChatParameters, parseChatParameters } from './chat.params';
import { workspaceChatApi } from '../../lib/api';
import { streamWorkspaceChat, type WorkspaceChatStreamHandlers } from '../../lib/api/endpoints/workspace-chat-stream';
import { gatewayModels, streamGatewayChat } from '../../lib/api/endpoints/gateway-chat';
import type { Translate } from '../../lib/format';
import { copyText } from '../../lib/browser/clipboard';
import { buildChatHistory } from './chat.history';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { ChatAttachmentInput, ChatReplyStats, SavedConversation, ReasoningEffort, WorkspaceChatInput, WorkspaceChatModelOption } from '../../lib/types';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';
export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string;
  attachments?: ChatAttachmentInput[];
  stats?: ChatReplyStats;
  streaming?: boolean;
  error?: boolean;
}
interface Session {
  id: number;
  title: string;
  modelLabel: string;
  messages: ChatMessage[];
  /** Id of the stored copy, once saved. */
  savedId?: string;
  /** Never saved. */
  temporary?: boolean;
}

interface ChatState {
  sessions: Session[];
  activeSessionId: number | null;
  modelOptions: WorkspaceChatModelOption[];
  selectedModel: string;
  composerText: string;
  streaming: boolean;
  paramsOpen: boolean;
  temperature: number;
  effort: ReasoningEffort | '';
  maxTokens: number;
  systemPrompt: string;
  streamEnabled: boolean;
  pendingAttachments: ChatAttachmentInput[];
  fileInput: HTMLInputElement | null;
}

export function createChatStore(
  getTr: () => Translate,
  onConnectionChange: (state: ConnectionState) => void,
  onTurnEnd: (sessionId: number) => void = () => {},
) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const [state, setState] = createStore<ChatState>({
    sessions: [],
    activeSessionId: null,
    modelOptions: [],
    selectedModel: '',
    composerText: '',
    streaming: false,
    paramsOpen: false,
    temperature: CHAT_PARAMETER_DEFAULTS.temperature,
    effort: '',
    maxTokens: CHAT_PARAMETER_DEFAULTS.maxTokens,
    systemPrompt: CHAT_PARAMETER_DEFAULTS.systemPrompt,
    streamEnabled: CHAT_PARAMETER_DEFAULTS.streamEnabled,
    pendingAttachments: [],
    fileInput: null,
  });
  const [messagesEl, setMessagesEl] = createSignal<HTMLElement>();
  const [inputEl, setInputEl] = createSignal<HTMLTextAreaElement>();
  let streamController: AbortController | null = null;
  let msgSeq = 0;
  let sessionSeq = 0;

  const activeSession = createMemo(() => state.sessions.find((session) => session.id === state.activeSessionId) ?? null);
  const messages = createMemo(() => activeSession()?.messages ?? []);
  const modelItems = createMemo(() => state.modelOptions.map((option) => ({
    label: option.model,
    hint: option.provider_id,
    keywords: option.id,
    value: option.id,
  })));

  function selectedOption(): WorkspaceChatModelOption | undefined {
    return state.modelOptions.find((model) => model.id === state.selectedModel);
  }

  function modelLabel(option: WorkspaceChatModelOption): string {
    return `${option.model} · ${option.provider_id}`;
  }

  function loadChatParameters(): void {
    const values = parseChatParameters(storageGet(CHAT_PARAMETERS_KEY));
    if (!values) return;
    setState('temperature', values.temperature);
    setState('maxTokens', values.maxTokens);
    setState('systemPrompt', values.systemPrompt);
    setState('streamEnabled', values.streamEnabled);
  }

  function saveChatParameters(): void {
    try {
      const values = clampChatParameters({
        temperature: state.temperature,
        maxTokens: state.maxTokens,
        systemPrompt: state.systemPrompt,
        streamEnabled: state.streamEnabled,
      });
      setState(values);
      storageSet(CHAT_PARAMETERS_KEY, JSON.stringify(values));
    } catch {
      // Storage may be unavailable; the in-memory parameters still apply.
    }
  }

  function resetChatParameters(): void {
    setState({
      temperature: CHAT_PARAMETER_DEFAULTS.temperature,
      maxTokens: CHAT_PARAMETER_DEFAULTS.maxTokens,
      systemPrompt: CHAT_PARAMETER_DEFAULTS.systemPrompt,
      streamEnabled: CHAT_PARAMETER_DEFAULTS.streamEnabled,
    });
    saveChatParameters();
    showDashboardToast(translate('Defaults restored'));
  }

  function scrollBottom(): void {
    requestAnimationFrame(() => {
      const element = messagesEl();
      if (element) element.scrollTop = element.scrollHeight;
    });
  }

  function updateSession(sessionId: number, update: (session: Session) => Session): void {
    setState('sessions', (sessions) => sessions.map((session) => session.id === sessionId ? update({ ...session, messages: [...session.messages] }) : session));
  }

  function patchMessage(sessionId: number, messageId: number, patch: Partial<ChatMessage>): void {
    updateSession(sessionId, (session) => ({
      ...session,
      messages: session.messages.map((message) => message.id === messageId ? { ...message, ...patch } : message),
    }));
  }

  function ensureSession(): number {
    const current = activeSession();
    if (current) return current.id;
    sessionSeq += 1;
    const option = selectedOption();
    const session: Session = {
      id: sessionSeq,
      title: 'New conversation',
      modelLabel: option ? modelLabel(option) : '',
      messages: [],
    };
    setState('sessions', (sessions) => [...sessions, session]);
    setState('activeSessionId', session.id);
    return session.id;
  }

  // The key lives only in memory; leaving the page forgets it.
  const [viaGateway, setViaGateway] = createSignal(false);
  const [gatewayKey, setGatewayKey] = createSignal('');
  let providerOptions: WorkspaceChatModelOption[] = [];

  function stream(input: WorkspaceChatInput, handlers: WorkspaceChatStreamHandlers, signal?: AbortSignal): Promise<void> {
    return viaGateway()
      ? streamGatewayChat(gatewayKey(), input, handlers, signal)
      : streamWorkspaceChat(input, handlers, signal);
  }

  function showOptions(options: WorkspaceChatModelOption[]): void {
    setState('modelOptions', options);
    if (!options.some((option) => option.id === state.selectedModel)) setState('selectedModel', options[0]?.id ?? '');
  }

  function useGateway(next: boolean): void {
    if (next === viaGateway() || state.streaming) return;
    if (next) providerOptions = state.modelOptions;
    setViaGateway(next);
    setGatewayKey('');
    showOptions(next ? [] : providerOptions);
  }

  async function connectGateway(apiKey: string): Promise<void> {
    const key = apiKey.trim();
    if (!key) return;
    try {
      const models = await gatewayModels(key);
      if (!viaGateway()) return;
      setGatewayKey(key);
      showOptions(models.map((id) => ({ id, model: id, provider_id: 'gateway' })));
      showDashboardToast(translate('{count} models available through the gateway', { count: models.length }));
    } catch (error) {
      showDashboardToast(error instanceof Error ? error.message : translate('Could not load chat models'));
    }
  }

  async function loadModels(): Promise<void> {
    try {
      const result = await workspaceChatApi.chatModels();
      setState('modelOptions', result.models);
      if (!state.selectedModel && result.models.length) setState('selectedModel', result.models[0].id);
      onConnectionChange('loaded');
    } catch (error) {
      onConnectionChange('error');
      showDashboardToast(error instanceof Error ? error.message : translate('Could not load chat models'));
    }
  }

  function buildInput(text: string, history: { role: 'user' | 'assistant'; text: string }[], attachments: ChatAttachmentInput[], option = selectedOption()): WorkspaceChatInput {
    return {
      provider_id: option?.provider_id ?? '',
      model: option?.model ?? '',
      message: text,
      system_prompt: state.systemPrompt.trim().slice(0, CHAT_SYSTEM_PROMPT_LIMIT) || null,
      history: history.length ? history : null,
      temperature: Math.min(2, Math.max(0, state.temperature)),
      max_tokens: Math.min(CHAT_MAX_TOKENS_LIMIT, Math.max(1, Math.round(state.maxTokens))),
      ...(state.effort ? { reasoning_effort: state.effort } : {}),
      ...(attachments.length ? { attachments } : {}),
    };
  }

  async function send(rawText?: string): Promise<void> {
    const text = (rawText ?? state.composerText).trim();
    const option = selectedOption();
    if (!text || state.streaming || !option) return;
    if (!option.provider_id || !option.model) {
      showDashboardToast(translate('Select a model first'));
      return;
    }

    const sessionId = ensureSession();
    const currentSession = state.sessions.find((session) => session.id === sessionId);
    if (currentSession?.title === 'New conversation') {
      updateSession(sessionId, (session) => ({ ...session, title: text.length > 42 ? `${text.slice(0, 42)}…` : text }));
    }
    const attachments = state.pendingAttachments;
    setState('pendingAttachments', []);
    setState('composerText', '');
    const inputElement = inputEl();
    if (inputElement) inputElement.style.height = 'auto';
    await runTurn(sessionId, text, attachments);
  }

  /** Appends the user turn to the session and streams the reply to it. */
  async function runTurn(sessionId: number, text: string, attachments: ChatAttachmentInput[]): Promise<void> {
    const option = selectedOption();
    if (!option) return;
    const prior = state.sessions.find((item) => item.id === sessionId)?.messages ?? [];
    const history = buildChatHistory(prior.map((message) => ({ ...message, id: String(message.id), error: message.error ? message.text : null }))).history;

    msgSeq += 1;
    const userMessage: ChatMessage = { id: msgSeq, role: 'user', text, attachments };
    msgSeq += 1;
    const assistantId = msgSeq;
    updateSession(sessionId, (session) => ({
      ...session,
      modelLabel: modelLabel(option),
      messages: [...session.messages, userMessage, { id: assistantId, role: 'assistant', text: '', streaming: true }],
    }));
    scrollBottom();

    const input = buildInput(text, history, attachments);
    setState('streaming', true);
    const controller = new AbortController();
    streamController = controller;
    let accumulated = '';
    let reasoning = '';
    let firstOutputMs: number | null = null;
    let finished = false;
    const startedAt = Date.now();
    const noteOutput = (): void => { firstOutputMs ??= Date.now() - startedAt; };

    const finish = (errorText?: string, stats?: Omit<ChatReplyStats, 'firstOutputMs'>): void => {
      if (finished) return;
      finished = true;
      if (streamController === controller) streamController = null;
      setState('streaming', false);
      const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
      patchMessage(sessionId, assistantId, errorText
        ? { streaming: false, error: true, text: accumulated || errorText }
        : { streaming: false, text: accumulated, stats: stats && { ...stats, firstOutputMs } });
      if (!errorText) showDashboardToast(translate('Responded via {model} ({duration}s)', { model: option.model, duration }));
      scrollBottom();
      onTurnEnd(sessionId);
    };

    if (!state.streamEnabled && !viaGateway()) {
      try {
        const result = await workspaceChatApi.chat(input, controller.signal);
        accumulated = result.reply;
        patchMessage(sessionId, assistantId, { reasoning: result.reasoning ?? undefined });
        finish(undefined, {
          inputTokens: result.usage?.input_tokens ?? null,
          outputTokens: result.usage?.output_tokens ?? null,
          costMicroUsd: result.cost_micro_usd ?? null,
          durationMs: result.duration_ms,
        });
      } catch (error) {
        finish(error instanceof Error ? error.message : translate('Chat request failed'));
      }
      return;
    }

    try {
      await stream(input, {
        onTextDelta: (delta) => {
          noteOutput();
          accumulated += delta;
          patchMessage(sessionId, assistantId, { text: accumulated });
          scrollBottom();
        },
        onReasoningDelta: (delta) => {
          noteOutput();
          reasoning += delta;
          patchMessage(sessionId, assistantId, { reasoning });
          scrollBottom();
        },
        onDone: (done) => finish(undefined, {
          inputTokens: done.input_tokens,
          outputTokens: done.output_tokens,
          costMicroUsd: done.cost_micro_usd,
          durationMs: done.duration_ms,
        }),
        onError: (message) => finish(message),
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) finish(error instanceof Error ? error.message : translate('Chat stream failed'));
    }
  }

  /** Drops the turn that begins at `userIndex` and sends it again. */
  async function resendFrom(userIndex: number, text: string): Promise<void> {
    const session = activeSession();
    const original = session?.messages[userIndex];
    if (!session || state.streaming || original?.role !== 'user' || !text.trim()) return;
    updateSession(session.id, (current) => ({ ...current, messages: current.messages.slice(0, userIndex) }));
    await runTurn(session.id, text.trim(), original.attachments ?? []);
  }

  async function regenerate(assistantId: number): Promise<void> {
    const list = messages();
    const userIndex = list.findIndex((message) => message.id === assistantId) - 1;
    if (userIndex >= 0) await resendFrom(userIndex, list[userIndex].text);
  }

  async function editMessage(userId: number, text: string): Promise<void> {
    await resendFrom(messages().findIndex((message) => message.id === userId), text);
  }

  async function copy(text: string): Promise<void> {
    try {
      if (!(await copyText(text))) throw new Error('clipboard unavailable');
      showDashboardToast(translate('Copied to clipboard'));
    } catch {
      showDashboardToast(translate('Copy failed'));
    }
  }

  function stop(): void {
    streamController?.abort();
    streamController = null;
    setState('streaming', false);
    const session = activeSession();
    const last = session?.messages.at(-1);
    if (session && last?.streaming) {
      patchMessage(session.id, last.id, { streaming: false, text: translate('{text} ▌[stopped]', { text: last.text }) });
      onTurnEnd(session.id);
    }
    showDashboardToast(translate('Generation stopped'));
  }

  function newChat(): void {
    stop();
    setState('activeSessionId', null);
    showDashboardToast(translate('New conversation started'));
  }

  function selectSession(id: number): void {
    setState('activeSessionId', id);
  }

  function setSavedId(sessionId: number, savedId: string): void {
    updateSession(sessionId, (session) => ({ ...session, savedId }));
  }

  function setTemporary(temporary: boolean): void {
    const sessionId = ensureSession();
    updateSession(sessionId, (session) => ({ ...session, temporary }));
  }

  /** Shows a stored conversation, reusing the session that already holds it. */
  function openSaved(saved: SavedConversation): void {
    const open = state.sessions.find((session) => session.savedId === saved.id);
    if (open) {
      setState('activeSessionId', open.id);
      return;
    }
    sessionSeq += 1;
    const session: Session = {
      id: sessionSeq,
      savedId: saved.id,
      title: saved.title,
      modelLabel: saved.model_label,
      messages: saved.messages.map((message) => {
        msgSeq += 1;
        return { ...message, id: msgSeq };
      }),
    };
    setState('sessions', (sessions) => [...sessions, session]);
    setState('activeSessionId', session.id);
    scrollBottom();
  }

  function renameSaved(savedId: string, title: string): void {
    const session = state.sessions.find((item) => item.savedId === savedId);
    if (session) updateSession(session.id, (current) => ({ ...current, title }));
  }

  /** Detaches open sessions from deleted copies so they are not saved again. */
  function forgetSaved(savedId?: string): void {
    for (const session of state.sessions) {
      if (session.savedId && (savedId === undefined || session.savedId === savedId)) {
        updateSession(session.id, (current) => ({ ...current, savedId: undefined, temporary: true }));
      }
    }
  }

  function autoGrow(): void {
    const element = inputEl();
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  async function onAttach(event: Event): Promise<void> {
    const element = event.currentTarget as HTMLInputElement;
    const file = element.files?.[0];
    element.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showDashboardToast(translate('Only image attachments are supported here'));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showDashboardToast(translate('Attachment exceeds 4 MB'));
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    setState('pendingAttachments', (attachments) => [...attachments, {
      kind: 'image',
      media_type: file.type,
      data: dataUrl.split(',')[1] ?? '',
      filename: file.name,
    }]);
    showDashboardToast(translate('Attached {name}', { name: file.name }));
  }

  function dispose(): void {
    streamController?.abort();
    streamController = null;
  }

  return {
    dispose, loadChatParameters, saveChatParameters, loadModels, send, regenerate, editMessage, copy, stop, newChat, selectSession, autoGrow, onKeydown, onAttach,
    selectedOption, modelLabel, buildInput, stream, useGateway, connectGateway,
    get viaGateway() { return viaGateway(); },
    get gatewayConnected() { return Boolean(gatewayKey()); }, resetChatParameters, setSavedId, setTemporary, openSaved, renameSaved, forgetSaved,
    get sessions() { return state.sessions; },
    set sessions(value: Session[]) { setState('sessions', value); },
    get activeSessionId() { return state.activeSessionId; },
    set activeSessionId(value: number | null) { setState('activeSessionId', value); },
    get modelOptions() { return state.modelOptions; },
    set modelOptions(value: WorkspaceChatModelOption[]) { setState('modelOptions', value); },
    get selectedModel() { return state.selectedModel; },
    set selectedModel(value: string) { setState('selectedModel', value); },
    get composerText() { return state.composerText; },
    set composerText(value: string) { setState('composerText', value); },
    get streaming() { return state.streaming; },
    set streaming(value: boolean) { setState('streaming', value); },
    get paramsOpen() { return state.paramsOpen; },
    set paramsOpen(value: boolean) { setState('paramsOpen', value); },
    get effort() { return state.effort; },
    set effort(value: ReasoningEffort | '') { setState('effort', value); },
    get temperature() { return state.temperature; },
    set temperature(value: number) { setState('temperature', value); },
    get maxTokens() { return state.maxTokens; },
    set maxTokens(value: number) { setState('maxTokens', value); },
    get systemPrompt() { return state.systemPrompt; },
    set systemPrompt(value: string) { setState('systemPrompt', value); },
    get streamEnabled() { return state.streamEnabled; },
    set streamEnabled(value: boolean) { setState('streamEnabled', value); },
    get pendingAttachments() { return state.pendingAttachments; },
    set pendingAttachments(value: ChatAttachmentInput[]) { setState('pendingAttachments', value); },
    get messagesEl() { return messagesEl(); },
    set messagesEl(value: HTMLElement | undefined) { setMessagesEl(() => value); },
    get inputEl() { return inputEl(); },
    set inputEl(value: HTMLTextAreaElement | undefined) { setInputEl(() => value); },
    get fileInput() { return state.fileInput; },
    set fileInput(value: HTMLInputElement | null) { setState('fileInput', value); },
    get activeSession() { return activeSession(); },
    get messages() { return messages(); },
    get modelItems() { return modelItems(); },
  };
}

export type ChatStore = ReturnType<typeof createChatStore>;
