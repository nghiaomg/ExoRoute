import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/features/chat/DashboardChatPage.svelte'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/features/chat/chat-v2.css'), 'utf8');

const pageClasses = [
  'page-heading', 'heading-copy', 'heading-actions', 'action-button',
  'page-surface', 'chat-surface', 'chat-layout', 'chat-side', 'chat-new-btn',
  'chat-sessions', 'chat-session', 'chat-main', 'chat-model-bar',
  'chat-model-label', 'chat-model-select', 'chat-via', 'chat-messages',
  'chat-empty', 'chat-empty-icon', 'chat-suggestions', 'chat-suggestion',
  'chat-composer', 'icon-action', 'chat-send', 'chat-stop',
  'chat-settings-fields', 'range-value', 'chat-check',
];

const cssClasses = [...pageClasses, 'modal-heading'];

const legacyClasses = [
  'chat-shell', 'chat-history', 'chat-workspace', 'convos', 'workspace',
  'msg-user', 'msg-ai', 'msg-text', 'intro', 'suggest', 'composer-wrap',
];

describe('chat.html parity', () => {
  test('the page uses every chat.html layout class', () => {
    for (const name of pageClasses) {
      expect(page, `missing ${name} class`).toContain(name);
    }
  });

  test('the stylesheet defines every chat.html layout class', () => {
    for (const name of cssClasses) {
      expect(css, `missing .${name} rule`).toContain(`.${name}`);
    }
  });

  test('no obsolete chat classes remain', () => {
    for (const name of legacyClasses) {
      expect(page, `obsolete ${name} class in page`).not.toMatch(new RegExp(`[\\s"'\`]${name}[\\s"'\`]`));
      expect(css, `obsolete .${name} rule in css`).not.toContain(`.${name}`);
    }
  });

  test('production composer and message hooks stay intact', () => {
    expect(page).toContain('chat-composer');
    expect(page).toContain('chat-bubble');
    expect(page).toContain('chat-new-btn');
    expect(page).toContain('chat-parameters-button');
  });
});
