import type { ChatConversationMessage } from '../../lib/types';

export function conversationToMarkdown(
  conversation: ChatConversationMessage[],
  title: string,
): string {
  const lines: string[] = [`# ${title}`, ''];
  for (const message of conversation) {
    if (message.error) {
      lines.push(`> **${'Error'}:** ${message.error}`, '');
      continue;
    }
    const who = message.role === 'user' ? 'You' : message.model || 'Assistant';
    lines.push(`## ${who}`, '', message.text, '');
    if (message.reasoning) {
      lines.push('<details><summary>Reasoning</summary>', '', message.reasoning, '', '</details>', '');
    }
  }
  return lines.join('\n');
}

export function conversationToJson(conversation: ChatConversationMessage[]): string {
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      messages: conversation,
    },
    null,
    2,
  );
}
