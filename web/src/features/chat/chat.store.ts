import { createMemo, createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { storageGet, storageSet } from '../../lib/browser/storage';
import { CHAT_MAX_TOKENS_LIMIT, CHAT_PARAMETER_DEFAULTS, CHAT_PARAMETERS_KEY, CHAT_SYSTEM_PROMPT_LIMIT, clampChatParameters, parseChatParameters } from './chat.params';
import { workspaceChatApi } from '../../lib/api';
import { streamWorkspaceChat } from '../../lib/api/endpoints/workspace-chat-stream';
import type { Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { ChatAttachmentInput, WorkspaceChatInput, WorkspaceChatModelOption } from '../../lib/types';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';
interface ChatMessage { id: number; role: 'user' | 'assistant'; text: string; streaming?: boolean; error?: boolean; }
interface Session { id: number; title: string; modelLabel: string; messages: ChatMessage[]; }

interface ChatState {
  sessions: Session[];
  activeSessionId: number | null;
  modelOptions: WorkspaceChatModelOption[];
  selectedModel: string;
  composerText: string;
  streaming: boolean;
  paramsOpen: boolean;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  streamEnabled: boolean;
  pendingAttachments: ChatAttachmentInput[];
  fileInput: HTMLInputElement | null;
}

export function createChatStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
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

  function buildInput(text: string, history: { role: 'user' | 'assistant'; text: string }[], attachments: ChatAttachmentInput[]): WorkspaceChatInput {
    const option = selectedOption();
    return {
      provider_id: option?.provider_id ?? '',
      model: option?.model ?? '',
      message: text,
      system_prompt: state.systemPrompt.trim().slice(0, CHAT_SYSTEM_PROMPT_LIMIT) || null,
      history: history.length ? history : null,
      temperature: Math.min(2, Math.max(0, state.temperature)),
      max_tokens: Math.min(CHAT_MAX_TOKENS_LIMIT, Math.max(1, Math.round(state.maxTokens))),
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
    updateSession(sessionId, (session) => ({ ...session, modelLabel: modelLabel(option) }));

    msgSeq += 1;
    const userMessageId = msgSeq;
    updateSession(sessionId, (session) => ({ ...session, messages: [...session.messages, { id: userMessageId, role: 'user', text }] }));
    setState('composerText', '');
    const inputElement = inputEl();
    if (inputElement) inputElement.style.height = 'auto';
    scrollBottom();

    const session = state.sessions.find((item) => item.id === sessionId);
    const history = (session?.messages ?? [])
      .filter((message) => !message.streaming && !message.error && message.id !== userMessageId)
      .slice(-12)
      .map((message) => ({ role: message.role, text: message.text }));
    const attachments = state.pendingAttachments;
    setState('pendingAttachments', []);

    msgSeq += 1;
    const assistantId = msgSeq;
    updateSession(sessionId, (current) => ({ ...current, messages: [...current.messages, { id: assistantId, role: 'assistant', text: '', streaming: true }] }));
    scrollBottom();

    const input = buildInput(text, history, attachments);
    setState('streaming', true);
    const controller = new AbortController();
    streamController = controller;
    let accumulated = '';
    let finished = false;
    const startedAt = Date.now();

    const finish = (errorText?: string): void => {
      if (finished) return;
      finished = true;
      if (streamController === controller) streamController = null;
      setState('streaming', false);
      const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
      patchMessage(sessionId, assistantId, errorText
        ? { streaming: false, error: true, text: accumulated || errorText }
        : { streaming: false, text: accumulated });
      if (!errorText) showDashboardToast(translate('Responded via {model} ({duration}s)', { model: option.model, duration }));
      scrollBottom();
    };

    if (!state.streamEnabled) {
      try {
        const result = await workspaceChatApi.chat(input, controller.signal);
        accumulated = result.reply;
        finish();
      } catch (error) {
        finish(error instanceof Error ? error.message : translate('Chat request failed'));
      }
      return;
    }

    try {
      await streamWorkspaceChat(input, {
        onTextDelta: (delta) => {
          accumulated += delta;
          patchMessage(sessionId, assistantId, { text: accumulated });
          scrollBottom();
        },
        onDone: () => finish(),
        onError: (message) => finish(message),
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) finish(error instanceof Error ? error.message : translate('Chat stream failed'));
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
    dispose, loadChatParameters, saveChatParameters, loadModels, send, stop, newChat, selectSession, autoGrow, onKeydown, onAttach,
    selectedOption, modelLabel, resetChatParameters,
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
