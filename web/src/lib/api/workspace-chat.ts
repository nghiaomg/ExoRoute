import type { WorkspaceChatInput, WorkspaceChatModelsResult, WorkspaceChatResult } from '../types';
import { request, TRANSFER_API_REQUEST_TIMEOUT_MS } from './core';

/**
 * Workspace chat endpoints. The relay deliberately persists nothing, so this
 * client keeps every conversation turn in memory only.
 */
export const workspaceChatApi = {
  chat: (input: WorkspaceChatInput, signal?: AbortSignal) =>
    request<WorkspaceChatResult>('/workspace/chat', {
      method: 'POST',
      body: JSON.stringify(input),
      // A one-shot generation may legitimately run for minutes; the default
      // 30s admin timeout would kill it client-side while the server kept
      // the turn (and its admission permit) alive. The store supplies the
      // abort signal for Stop; transport keeps this timeout armed alongside.
      timeoutMs: TRANSFER_API_REQUEST_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
    }),
  chatModels: (signal?: AbortSignal) =>
    request<WorkspaceChatModelsResult>('/workspace/chat/models', signal ? { signal } : {}),
};
