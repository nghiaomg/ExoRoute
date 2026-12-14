import { storageGet, storageSet } from '../../lib/storage';
import { CHAT_MAX_TOKENS_LIMIT, CHAT_PARAMETER_DEFAULTS, CHAT_PARAMETERS_KEY, CHAT_SYSTEM_PROMPT_LIMIT, clampChatParameters, parseChatParameters } from './chat.params';
import { workspaceChatApi } from '../../lib/api';
import { streamWorkspaceChat } from '../../lib/api/workspace-chat-stream';
import type { Translate } from '../../lib/format';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { ChatAttachmentInput, WorkspaceChatInput, WorkspaceChatModelOption } from '../../lib/types';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';
export interface ChatMessage { id: number; role: 'user' | 'assistant'; text: string; streaming?: boolean; error?: boolean; }
export interface Session { id: number; title: string; modelLabel: string; messages: ChatMessage[]; }

export function createChatStore(getTr: () => Translate, onConnectionChange: (state: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  interface ChatMessage {
    id: number;
    role: 'user' | 'assistant';
    text: string;
    streaming?: boolean;
    error?: boolean;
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

  /** Searchable picker rows: same text as the old select, plus the full id kept searchable. */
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
    try {
      const result = await workspaceChatApi.chatModels();
      modelOptions = result.models;
      if (!selectedModel && modelOptions.length) selectedModel = modelOptions[0].id;
      onConnectionChange('loaded');
    } catch (error) {
      onConnectionChange('error');
      showDashboardToast(error instanceof Error ? error.message : translate('Could not load chat models'));
    }
  }

  function buildInput(text: string, history: { role: 'user' | 'assistant'; text: string }[]): WorkspaceChatInput {
    const option = selectedOption();
    return {
      provider_id: option?.provider_id ?? '',
      model: option?.model ?? '',
      message: text,
      system_prompt: systemPrompt.trim().slice(0, CHAT_SYSTEM_PROMPT_LIMIT) || null,
      history: history.length ? history : null,
      temperature: Math.min(2, Math.max(0, temperature)),
      max_tokens: Math.min(CHAT_MAX_TOKENS_LIMIT, Math.max(1, Math.round(maxTokens))),
      ...(pendingAttachments.length ? { attachments: pendingAttachments } : {}),
    };
  }

  async function send(rawText?: string) {
    const text = (rawText ?? composerText).trim();
    const option = selectedOption();
    if (!text || streaming || !option) return;
    if (!option.provider_id || !option.model) {
      showDashboardToast(translate('Select a model first'));
      return;
    }

    const session = ensureSession();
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

    const history = session.messages
      .filter((m) => !m.streaming && !m.error && m.id !== userMsg.id)
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    const attachments = pendingAttachments;
    pendingAttachments = [];

    msgSeq += 1;
    const assistantId = msgSeq;
    patchActive((s) => { s.messages.push({ id: assistantId, role: 'assistant', text: '', streaming: true }); });
    scrollBottom();

    const input = buildInput(text, history);
    if (attachments.length) input.attachments = attachments;

    streaming = true;
    streamController = new AbortController();
    let accumulated = '';
    const startedAt = Date.now();

    const finish = (errorText?: string) => {
      streaming = false;
      streamController = null;
      const duration = ((Date.now() - startedAt) / 1000).toFixed(1);
      patchMessage(session.id, assistantId, errorText
        ? { streaming: false, error: true, text: accumulated || errorText }
        : { streaming: false, text: accumulated });
      if (!errorText) showDashboardToast(translate('Responded via {model} ({duration}s)', { model: option.model, duration }));
      scrollBottom();
    };

    if (!streamEnabled) {
      try {
        const result = await workspaceChatApi.chat(input, streamController.signal);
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
          patchMessage(session.id, assistantId, { text: accumulated });
          scrollBottom();
        },
        onDone: () => finish(),
        onError: (message) => finish(message),
      }, streamController.signal);
    } catch (error) {
      if (!streamController?.signal.aborted) finish(error instanceof Error ? error.message : translate('Chat stream failed'));
    }
  }

  function stop() {
    streamController?.abort();
    streamController = null;
    streaming = false;
    if (activeSession) {
      patchMessage(activeSession.id, activeSession.messages[activeSession.messages.length - 1]?.id ?? -1, { streaming: false });
      const last = activeSession.messages[activeSession.messages.length - 1];
      if (last?.streaming) {
        sessions = sessions.map((s) => s.id !== activeSession.id ? s : {
          ...s,
          messages: s.messages.map((m) => m.id === last.id ? { ...m, streaming: false, text: translate('{text} ▌[stopped]', { text: m.text }) } : m),
        });
      }
    }
    showDashboardToast(translate('Generation stopped'));
  }

  function newChat() {
    stop();
    activeSessionId = null;
    showDashboardToast(translate('New conversation started'));
  }

  function selectSession(id: number) {
    activeSessionId = id;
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
    pendingAttachments = [...pendingAttachments, {
      kind: 'image',
      media_type: file.type,
      data: dataUrl.split(',')[1] ?? '',
      filename: file.name,
    }];
    showDashboardToast(translate('Attached {name}', { name: file.name }));
  }


  function dispose() { streamController?.abort(); }
  return { dispose, loadChatParameters, saveChatParameters, loadModels, send, stop, newChat, selectSession, autoGrow, onKeydown, onAttach, selectedOption, modelLabel, resetChatParameters, get sessions() { return sessions; }, set sessions(value: typeof sessions) { sessions = value; }, get activeSessionId() { return activeSessionId; }, set activeSessionId(value: typeof activeSessionId) { activeSessionId = value; }, get conversationSearch() { return conversationSearch; }, set conversationSearch(value: typeof conversationSearch) { conversationSearch = value; }, get modelOptions() { return modelOptions; }, set modelOptions(value: typeof modelOptions) { modelOptions = value; }, get selectedModel() { return selectedModel; }, set selectedModel(value: typeof selectedModel) { selectedModel = value; }, get composerText() { return composerText; }, set composerText(value: typeof composerText) { composerText = value; }, get streaming() { return streaming; }, set streaming(value: typeof streaming) { streaming = value; }, get paramsOpen() { return paramsOpen; }, set paramsOpen(value: typeof paramsOpen) { paramsOpen = value; }, get temperature() { return temperature; }, set temperature(value: typeof temperature) { temperature = value; }, get maxTokens() { return maxTokens; }, set maxTokens(value: typeof maxTokens) { maxTokens = value; }, get systemPrompt() { return systemPrompt; }, set systemPrompt(value: typeof systemPrompt) { systemPrompt = value; }, get streamEnabled() { return streamEnabled; }, set streamEnabled(value: typeof streamEnabled) { streamEnabled = value; }, get pendingAttachments() { return pendingAttachments; }, set pendingAttachments(value: typeof pendingAttachments) { pendingAttachments = value; }, get messagesEl() { return messagesEl; }, set messagesEl(v: HTMLElement) { messagesEl = v; }, get inputEl() { return inputEl; }, set inputEl(v: HTMLTextAreaElement) { inputEl = v; }, get fileInput() { return fileInput; }, set fileInput(v: HTMLInputElement | null) { fileInput = v; }, get activeSession() { return activeSession; }, get messages() { return messages; }, get filteredSessions() { return filteredSessions; }, get modelItems() { return modelItems; } };
}
