import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/features/chat/DashboardChatPage.tsx'), 'utf8');
const theme = readFileSync(resolve(process.cwd(), 'src/styles/tailwind.css'), 'utf8');

const pageClasses = [
  'page-heading', 'heading-copy', 'heading-actions', 'chat-parameters-button',
  'page-surface', 'chat-surface', 'chat-layout', 'chat-side', 'chat-new-btn',
  'chat-sessions', 'chat-session', 'chat-main', 'chat-model-bar',
  'chat-model-label', 'chat-model-select', 'chat-via', 'chat-messages',
  'chat-empty', 'chat-empty-icon', 'chat-suggestions', 'chat-suggestion',
  'chat-composer', 'icon-action', 'chat-send', 'chat-stop', 'modal-fields',
  'range-value', 'chat-check',
];

const legacyClasses = [
  'chat-shell', 'chat-history', 'chat-workspace', 'convos', 'workspace',
  'msg-user', 'msg-ai', 'msg-text', 'intro', 'suggest', 'composer-wrap',
];

describe('Chat Solid and Tailwind parity', () => {
  test('keeps the production Chat interaction hooks', () => {
    for (const name of pageClasses) {
      expect(page, `missing ${name} hook`).toContain(name);
    }
    expect(page).toContain('chat-bubble');
    expect(page).toContain('chat-parameters-title');
  });

  test('uses Tailwind utilities and named palette tokens instead of page CSS', () => {
    expect(page).toContain('max-[680px]:grid-cols-1');
    expect(page).toContain('bg-chat-model-bar');
    expect(page).not.toContain('chat-v2.css');
    expect(page).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(theme).toContain('--color-chat-model-bar:');
    expect(theme).toContain('--color-chat-scrollbar:');
  });

  test('does not restore obsolete Chat layout classes', () => {
    for (const name of legacyClasses) {
      expect(page, `obsolete ${name} class in page`).not.toMatch(new RegExp(`[\\s"'\`]${name}[\\s"'\`]`));
    }
  });
});
