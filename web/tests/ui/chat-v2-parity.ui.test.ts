import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/features/chat/DashboardChatPage.svelte'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/features/chat/chat-v2.css'), 'utf8');

describe('chat v2 parity', () => {
  test('uses the chat.html layout classes', () => {
    for (const name of ['workspace', 'convos', 'convos-head', 'convo-list', 'convo-item', 'convo-main', 'convo-title', 'convo-snippet', 'chat', 'chat-head', 'chat-title', 'chat-tools', 'messages', 'msg-user', 'msg-ai', 'msg-text', 'intro', 'suggest', 'composer-wrap', 'composer-inner', 'composer', 'composer-meta', 'param-grid', 'check']) {
      expect(page, `missing ${name} class`).toContain(name);
    }
  });

  test('styles the chat.html layout classes', () => {
    for (const name of ['workspace', 'convos', 'convos-head', 'convo-list', 'convo-item', 'convo-title', 'convo-snippet', 'convo-meta', 'chat-head', 'chat-title', 'chat-tools', 'messages', 'msg-user', 'msg-ai', 'msg-text', 'msg-time', 'msg-foot', 'caret', 'intro', 'suggest', 'composer-wrap', 'composer-inner', 'composer', 'composer-meta', 'usage', 'modal-head', 'modal-body', 'param-grid', 'range-row', 'check']) {
      expect(css, `missing .${name} rule`).toContain(`.${name}`);
    }
  });

  test('keeps production composer and message hooks', () => {
    expect(page).toContain('chat-composer');
    expect(page).toContain('chat-bubble');
    expect(page).toContain('chat-new-button');
    expect(page).toContain('chat-parameters-button');
  });

});
