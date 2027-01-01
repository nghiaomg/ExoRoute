import type { ChatThinkingMode } from '../../lib/types';

export const MAX_CHAT_ATTACHMENTS = 8;
export const MAX_TOTAL_ATTACHMENT_BYTES = 8_000_000;
export const MAX_MESSAGE_CHARS = 128_000;

export const MAX_HISTORY_TURNS = 40;
export const MAX_HISTORY_CHARS = 256 * 1024;
export const MAX_MAX_TOKENS = 128 * 1024;
export const MAX_TEMPERATURE = 2;
export const MAX_TOP_P = 1;

export const THINKING_MODES: ReadonlyArray<{ value: ChatThinkingMode; labelKey: string }> = [
  { value: 'default', labelKey: 'Provider default' },
  { value: 'preserve', labelKey: 'Preserve thinking' },
  { value: 'remove', labelKey: 'Remove thinking' },
  { value: 'override', labelKey: 'Override thinking' },
];
