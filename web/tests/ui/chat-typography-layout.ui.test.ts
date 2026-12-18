import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const source = readFileSync(resolve(process.cwd(), 'src/features/chat/DashboardChatPage.svelte'), 'utf8');

describe('chat typography and controls', () => {
  test('normalizes chat typography and controls in source', () => {
    expect(source).toContain('chat-parameters-button');
    expect(source).toContain('chat-new-button');
    expect(source).toContain('Start chatting with AI');
    expect(source).not.toMatch(/!important|#[0-9a-fA-F]{3,8}\b/);
  });
});
