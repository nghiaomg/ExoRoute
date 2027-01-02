import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardChatPage from '../../../src/features/chat/DashboardChatPage';
import { workspaceChatApi } from '../../../src/lib/api';
import { conversationApi } from '../../../src/lib/api/endpoints/conversations';
import type { WorkspaceChatStreamHandlers } from '../../../src/lib/api/endpoints/workspace-chat-stream';
import { modelsResult, sendWithDefaultModel, tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const { streamChat } = vi.hoisted(() => ({ streamChat: vi.fn() }));
vi.mock('../../../src/lib/api/endpoints/workspace-chat-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/api/endpoints/workspace-chat-stream')>();
  return { ...actual, streamWorkspaceChat: streamChat };
});

function setup() {
  vi.spyOn(workspaceChatApi, 'chatModels').mockResolvedValue(modelsResult);
  streamChat.mockImplementation(async (_input: unknown, handlers: WorkspaceChatStreamHandlers) => {
    handlers.onTextDelta('answer');
    handlers.onDone({ model: 'm', finish_reason: 'stop', input_tokens: 1, output_tokens: 1, cost_micro_usd: null, duration_ms: 5 });
  });
  vi.spyOn(conversationApi, 'list').mockResolvedValue({ conversations: [], limit: 200 });
  const create = vi.spyOn(conversationApi, 'create').mockResolvedValue({ id: 'c1' });
  render(DashboardChatPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
  return create;
}

afterEach(() => { cleanupSolid(); localStorage.clear(); vi.clearAllMocks(); vi.restoreAllMocks(); });

describe('saving conversations', () => {
  test('stores nothing until saving is turned on', async () => {
    const create = setup();
    await sendWithDefaultModel('hi');
    await screen.findByText('answer');
    expect(create).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole('checkbox', { name: 'Save conversations' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].messages.map((message) => message.text)).toEqual(['hi', 'answer']);
  });

  test('never stores a temporary chat', async () => {
    localStorage.setItem('exoroute:chat:save_conversations', 'true');
    const create = setup();
    await fireEvent.click(await screen.findByRole('checkbox', { name: 'Temporary chat' }));
    await sendWithDefaultModel('secret');
    await screen.findByText('answer');
    await Promise.resolve();
    expect(create).not.toHaveBeenCalled();
  });
});
