import type {
  ChatAttachmentInput,
  ChatConversationMessage,
  ChatThinkingMode,
  WorkspaceChatInput,
} from '../../lib/types';
import { nextId } from './chat.ids';
import { buildChatHistory } from './chat.history';
import {
  MAX_CHAT_ATTACHMENTS,
  MAX_MAX_TOKENS,
  MAX_MESSAGE_CHARS,
  MAX_TEMPERATURE,
  MAX_TOP_P,
  MAX_TOTAL_ATTACHMENT_BYTES,
} from './chat.limits';
import { splitModelId } from './chat.models';

export interface ChatDraft {
  
  providerId: string;
  modelId: string;
  message: string;
  systemPrompt: string;
  thinkingMode: ChatThinkingMode;
  thinkingOverride: string;
  attachments: ChatAttachmentInput[];
  
  temperature: string;
  topP: string;
  maxTokens: string;
}

export function emptyDraft(): ChatDraft {
  return {
    providerId: '',
    modelId: '',
    message: '',
    systemPrompt: '',
    thinkingMode: 'default',
    thinkingOverride: '',
    attachments: [],
    temperature: '',
    topP: '',
    maxTokens: '',
  };
}

export type GenerationOptions =
  | { ok: true; temperature: number | null; top_p: number | null; max_tokens: number | null }
  | { ok: false; errorKey: string };

export function parseGenerationOptions(draft: ChatDraft): GenerationOptions {
  const temperature = draft.temperature.trim();
  if (temperature) {
    const value = Number(temperature);
    if (!Number.isFinite(value) || value < 0 || value > MAX_TEMPERATURE) {
      return { ok: false, errorKey: 'Temperature must be a number between 0 and 2.' };
    }
  }
  const topP = draft.topP.trim();
  if (topP) {
    const value = Number(topP);
    if (!Number.isFinite(value) || value < 0 || value > MAX_TOP_P) {
      return { ok: false, errorKey: 'Top P must be a number between 0 and 1.' };
    }
  }
  const maxTokens = draft.maxTokens.trim();
  if (maxTokens) {
    const value = Number(maxTokens);
    if (!Number.isInteger(value) || value < 1 || value > MAX_MAX_TOKENS) {
      return { ok: false, errorKey: 'Max tokens must be a whole number in the allowed range.' };
    }
  }
  return {
    ok: true,
    temperature: temperature ? Number(temperature) : null,
    top_p: topP ? Number(topP) : null,
    max_tokens: maxTokens ? Number(maxTokens) : null,
  };
}

export function totalAttachmentBytes(attachments: ChatAttachmentInput[]): number {
  return attachments.reduce((total, attachment) => {

    const stripped = attachment.data.replace(/=+$/, '');
    return total + Math.floor((stripped.length * 3) / 4);
  }, 0);
}

export type DraftValidation =
  | { ok: true; input: WorkspaceChatInput }
  | { ok: false; errorKey: string };

export function validateDraft(
  draft: ChatDraft,
  conversation: ChatConversationMessage[] = [],
): DraftValidation {
  const { prefix, model } = splitModelId(draft.modelId);
  if (!prefix || !model) {
    return { ok: false, errorKey: 'Select a model before sending.' };
  }

  const providerId = draft.providerId.trim() || prefix;
  const message = draft.message.trim();
  if (!message) {
    return { ok: false, errorKey: 'Type a message before sending.' };
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return { ok: false, errorKey: 'Message is too long.' };
  }
  if (draft.attachments.length > MAX_CHAT_ATTACHMENTS) {
    return { ok: false, errorKey: 'Too many attachments.' };
  }
  if (totalAttachmentBytes(draft.attachments) > MAX_TOTAL_ATTACHMENT_BYTES) {
    return { ok: false, errorKey: 'Attachments are too large.' };
  }
  if (draft.thinkingMode === 'override' && !draft.thinkingOverride.trim()) {
    return { ok: false, errorKey: 'Thinking override text is required.' };
  }
  const options = parseGenerationOptions(draft);
  if (!options.ok) {
    return options;
  }
  return {
    ok: true,
    input: {
      provider_id: providerId,
      model,
      message,
      system_prompt: draft.systemPrompt.trim() || null,
      thinking_mode: draft.thinkingMode,
      thinking_override: draft.thinkingMode === 'override' ? draft.thinkingOverride : null,
      attachments: draft.attachments,
      history: buildChatHistory(conversation).history,
      temperature: options.temperature,
      top_p: options.top_p,
      max_tokens: options.max_tokens,
    },
  };
}

export function userMessageFromDraft(draft: ChatDraft): ChatConversationMessage {
  return {
    id: nextId(),
    role: 'user',
    text: draft.message,
    attachmentCount: draft.attachments.length,
  };
}

export function assistantMessageFromResult(
  result: import('../../lib/types').WorkspaceChatResult,
): ChatConversationMessage {
  return {
    id: nextId(),
    role: 'assistant',
    text: result.reply,
    reasoning: result.reasoning ?? null,
    model: result.model,
    finish_reason: result.finish_reason,
    usage: result.usage ?? null,
    duration_ms: result.duration_ms,
  };
}

export function errorMessage(text: string): ChatConversationMessage {
  return {
    id: nextId(),
    role: 'assistant',
    text: '',
    error: text,
  };
}

export function removeAttachment(
  attachments: ChatAttachmentInput[],
  index: number,
): ChatAttachmentInput[] {
  return attachments.filter((_, position) => position !== index);
}
