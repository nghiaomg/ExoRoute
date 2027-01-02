import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardChatPage from '../../../src/features/chat/DashboardChatPage';
import { workspaceChatApi } from '../../../src/lib/api';
import type { WorkspaceChatStreamHandlers } from '../../../src/lib/api/endpoints/workspace-chat-stream';
import type { WorkspaceChatInput } from '../../../src/lib/types';
import { modelsResult, sendWithDefaultModel, tr } from '../support/chat-page-harness';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const { streamChat } = vi.hoisted(() => ({ streamChat: vi.fn() }));
vi.mock('../../../src/lib/api/endpoints/workspace-chat-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/api/endpoints/workspace-chat-stream')>();
  return { ...actual, streamWorkspaceChat: streamChat };
});

function replyWith(...replies: string[]) {
  let turn = 0;
  streamChat.mockImplementation(async (_input: unknown, handlers: WorkspaceChatStreamHandlers) => {
    handlers.onReasoningDelta?.('thinking it over');
    handlers.onTextDelta(replies[turn++] ?? 'extra');
    handlers.onDone({ model: 'minimax-m3', finish_reason: 'stop', input_tokens: 5, output_tokens: 2, cost_micro_usd: 1500, duration_ms: 12 });
  });
}

function setup() {
  vi.spyOn(workspaceChatApi, 'chatModels').mockResolvedValue(modelsResult);
  return render(DashboardChatPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
}

const sent = (call: number) => streamChat.mock.calls[call][0] as WorkspaceChatInput;

afterEach(() => { cleanupSolid(); vi.clearAllMocks(); vi.restoreAllMocks(); });

describe('chat reply actions', () => {
  test('renders the reply as markdown with its reasoning and usage', async () => {
    replyWith('**bold** and\n\n```js\nlet a = "<img>";\n```');
    const { container } = setup();
    await sendWithDefaultModel('hi');
    await waitFor(() => expect(container.querySelector('.chat-markdown strong')?.textContent).toBe('bold'));
    expect(container.querySelector('.md-pre code')?.textContent).toBe('let a = "<img>";');
    expect(container.querySelector('.chat-markdown img')).toBeNull();
    expect(container.querySelector('.chat-reasoning')?.textContent).toContain('thinking it over');
    expect(container.querySelector('.chat-stats')?.textContent).toContain('5 in · 2 out');
  });

  test('regenerates the last reply from the same message', async () => {
    replyWith('first answer', 'second answer');
    setup();
    await sendWithDefaultModel('hi');
    await fireEvent.click(await screen.findByRole('button', { name: 'Regenerate reply' }));
    await screen.findByText('second answer');
    expect(screen.queryByText('first answer')).toBeNull();
    expect(sent(1).message).toBe('hi');
    expect(sent(1).history).toBeNull();
  });

  test('editing a message replaces the turn that followed it', async () => {
    replyWith('first answer', 'edited answer');
    setup();
    await sendWithDefaultModel('hi');
    await screen.findByText('first answer');
    await fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
    const editor = screen.getByRole('textbox', { name: 'Edit message' });
    await fireEvent.input(editor, { target: { value: 'hello' } });
    await fireEvent.submit(editor.closest('form') as HTMLFormElement);
    await screen.findByText('edited answer');
    expect(screen.queryByText('first answer')).toBeNull();
    expect(sent(1).message).toBe('hello');
  });
});
