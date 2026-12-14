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
    // + New conversation
    expect(css).toContain('height: 36px;');
    expect(css).toContain('font-weight: 500;');
    expect(css).toContain('border-radius: var(--radius-md, 8px);');
    // Empty state (16px step of the shared scale)
    expect(css).toContain('font-size: var(--text-lg);');
    expect(css).toContain('font-weight: 600;');
    // Starter prompt cards (13px step of the shared scale)
    expect(css).toContain('font-size: var(--text-sm);');
    expect(css).toContain('padding: 12px 14px;');
    expect(css).toContain('border-radius: 8px;');
    // Flat Parameters button
    expect(css).toContain('.chat-parameters-button');
    expect(css).toContain('border-radius: 8px;');
    expect(css).toContain('height: var(--control-height);');
    expect(css).toContain('font-size: var(--text-sm);');
    // Model selector
    expect(css).toContain('.chat-model-selector');
    // No banned constructs
    expect(css).not.toMatch(/!important|box-shadow|#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
