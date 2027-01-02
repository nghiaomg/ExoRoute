import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ChatCompare from '../../../src/features/chat/ChatCompare';
import { createCompare } from '../../../src/features/chat/chat.compare';
import type { ChatStore } from '../../../src/features/chat/chat.store';
import type { WorkspaceChatStreamHandlers } from '../../../src/lib/api/endpoints/workspace-chat-stream';
import type { WorkspaceChatInput } from '../../../src/lib/types';
import { tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const { streamChat } = vi.hoisted(() => ({ streamChat: vi.fn() }));
vi.mock('../../../src/lib/api/endpoints/workspace-chat-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/api/endpoints/workspace-chat-stream')>();
  return { ...actual, streamWorkspaceChat: streamChat };
});

afterEach(() => { cleanupSolid(); vi.clearAllMocks(); });

describe('model comparison', () => {
  test('streams each model into its own column and keeps failures separate', async () => {
    const chat = {
      stream: streamChat,
      modelOptions: [{ id: 'p/a', model: 'a' }, { id: 'p/b', model: 'b' }],
      buildInput: (message: string, _h: unknown, _a: unknown, option: { model: string }) => ({ message, model: option.model }),
    } as unknown as ChatStore;
    streamChat.mockImplementation(async (input: WorkspaceChatInput, handlers: WorkspaceChatStreamHandlers) => {
      if (input.model === 'b') return handlers.onError('b is down');
      handlers.onTextDelta('from a');
      handlers.onDone({ model: 'a', finish_reason: 'stop', input_tokens: 3, output_tokens: 4, cost_micro_usd: null, duration_ms: 7 });
    });
    const compare = createCompare(chat, () => tr);
    compare.addModel('p/a');
    compare.addModel('p/b');
    render(ChatCompare, { props: { compare, models: [{ label: 'a', value: 'p/a' }, { label: 'b', value: 'p/b' }], tr, locale: 'en', onCopy: () => {} } });

    await fireEvent.input(screen.getByRole('textbox', { name: 'Prompt to compare' }), { target: { value: 'hi' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Send to all' }));

    await waitFor(() => expect(screen.getByText('from a')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toBe('b is down');
    expect(screen.getByRole('article', { name: 'p/a' }).textContent).toContain('3 in · 4 out');
    expect(compare.running()).toBe(0);
  });
});
