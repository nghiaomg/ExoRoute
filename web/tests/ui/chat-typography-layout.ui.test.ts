import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardChatPage from '../../src/features/chat/DashboardChatPage.svelte';
import { workspaceChatApi } from '../../src/lib/api';
import type { Translate, WorkspaceChatModelsResult } from '../../src/lib/types';

const { streamChat } = vi.hoisted(() => ({ streamChat: vi.fn() }));
vi.mock('../../src/lib/api/workspace-chat-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api/workspace-chat-stream')>();
  return { ...actual, streamWorkspaceChat: streamChat };
});

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const modelsResult: WorkspaceChatModelsResult = {
  models: [{ provider_id: 'opencode-go', model: 'minimax-m3', id: 'ocg/minimax-m3' }],
  truncated: false,
};

function source(): string {
  return readFileSync(resolve(process.cwd(), 'src/features/chat/DashboardChatPage.svelte'), 'utf8');
}

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('chat typography and controls', () => {
  test('renders the compact new-conversation control and flat Parameters button', async () => {
    vi.spyOn(workspaceChatApi, 'chatModels').mockResolvedValue(modelsResult);
    render(DashboardChatPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Parameters' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Parameters' }).classList.contains('chat-parameters-button')).toBe(true);
    const newButton = screen.getByRole('button', { name: /Cuộc trò chuyện mới|New conversation/ });
    expect(newButton).toBeTruthy();
    expect(newButton.classList.contains('chat-new-button')).toBe(true);
  });

  test('shows the empty state and starter prompt cards', async () => {
    vi.spyOn(workspaceChatApi, 'chatModels').mockResolvedValue(modelsResult);
    render(DashboardChatPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await waitFor(() => expect(screen.getByText('Start chatting with AI')).toBeTruthy());
    expect(screen.getByText('Summarize text into 3 bullet points')).toBeTruthy();
    expect(screen.getByText('Write a Python retry decorator')).toBeTruthy();
    expect(screen.getByText('Explain SSE vs WebSocket')).toBeTruthy();
  });

  test('normalizes chat typography and controls in source', () => {
    const css = source();
    // + New conversation (compact 40px control on the current scale)
    expect(css).toContain('height: 40px;');
    expect(css).toContain('font-weight: 600;');
    expect(css).toContain('border-radius: 10px;');
    // Empty state heading
    expect(css).toContain('.chat-empty h2');
    expect(css).toContain('font-size: 19px;');
    expect(css).toContain('font-weight: 650;');
    // Starter prompt cards keep the 12px 14px padding rhythm
    expect(css).toContain('padding: 12px 14px;');
    expect(css).toContain('font-size: 12px;');
    // Flat Parameters button keeps its dedicated class on the shared action-button skin
    expect(css).toContain('chat-parameters-button');
    expect(css).toContain('class="action-button chat-parameters-button"');
    // Model selector is the shared SelectSearch on the toolbar
    expect(css).toContain('SelectSearch');
    expect(css).toContain('chat-toolbar');
    // No banned constructs in the chat stylesheet block
    expect(css).not.toMatch(/box-shadow|rgba?\(/);
  });
});
