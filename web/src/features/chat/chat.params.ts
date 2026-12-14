//! Pure chat parameter clamping and persistence parsing. Moved out of
//! chat.store.svelte.ts so the store keeps only reactive session and
//! streaming state.

export const CHAT_PARAMETERS_KEY = 'exoroute:chat:parameters';
export const CHAT_MAX_TOKENS_LIMIT = 131072;
export const CHAT_SYSTEM_PROMPT_LIMIT = 32 * 1024;
export const CHAT_PARAMETER_DEFAULTS = {
  temperature: 0.7,
  maxTokens: 4096,
  systemPrompt: 'You are a concise assistant testing the ExoRoute gateway.',
  streamEnabled: true,
};

export interface ChatParameters {
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  streamEnabled: boolean;
}

export function clampChatParameters(input: ChatParameters): ChatParameters {
  return {
    temperature: Math.min(2, Math.max(0, input.temperature)),
    maxTokens: Math.min(CHAT_MAX_TOKENS_LIMIT, Math.max(1, Math.round(input.maxTokens))),
    systemPrompt: input.systemPrompt.slice(0, CHAT_SYSTEM_PROMPT_LIMIT),
    streamEnabled: Boolean(input.streamEnabled),
  };
}

export function parseChatParameters(raw: string | null): ChatParameters | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const saved = parsed as { temperature?: unknown; maxTokens?: unknown; systemPrompt?: unknown; streamEnabled?: unknown };
    return clampChatParameters({
      temperature: typeof saved.temperature === 'number' ? saved.temperature : CHAT_PARAMETER_DEFAULTS.temperature,
      maxTokens: typeof saved.maxTokens === 'number' ? saved.maxTokens : CHAT_PARAMETER_DEFAULTS.maxTokens,
      systemPrompt: typeof saved.systemPrompt === 'string' ? saved.systemPrompt : CHAT_PARAMETER_DEFAULTS.systemPrompt,
      streamEnabled: typeof saved.streamEnabled === 'boolean' ? saved.streamEnabled : CHAT_PARAMETER_DEFAULTS.streamEnabled,
    });
  } catch {
    return null;
  }
}
