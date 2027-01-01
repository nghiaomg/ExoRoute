import type { ChatConversationMessage } from '../../lib/types';
import { nextId } from './chat.ids';
import type { ChatDraft } from './chat.draft';

export type ChatBranch = {
  
  originId: string;
  
  messages: ChatConversationMessage[];
};

export function branchFromEdit(
  conversation: ChatConversationMessage[],
  index: number,
  editedText: string,
): ChatConversationMessage[] {
  if (index < 0 || index >= conversation.length) return conversation;
  const original = conversation[index];
  if (original.role !== 'user') return conversation;
  const edited: ChatConversationMessage = {
    ...original,
    id: nextId(),
    text: editedText,
    edited: true,
  };
  return [...conversation.slice(0, index), edited];
}

export function draftFromConversation(draft: ChatDraft, editedText: string): ChatDraft {
  return { ...draft, message: editedText };
}

export function contextBeforeFinalUserTurn(
  conversation: ChatConversationMessage[],
): ChatConversationMessage[] {
  const copy = [...conversation];
  while (copy.length && copy[copy.length - 1].role === 'user') {
    copy.pop();
  }
  return copy;
}

export function dropTrailingAssistantTurns(
  conversation: ChatConversationMessage[],
): ChatConversationMessage[] {
  const result = [...conversation];
  while (result.length && result[result.length - 1].role === 'assistant') {
    result.pop();
  }
  return result;
}

export function continueInstruction(): string {
  return [
    'Continue the previous reply exactly where it stopped.',
    'Do not repeat what you already wrote; do not add commentary about continuing; just continue.',
  ].join('\n');
}
