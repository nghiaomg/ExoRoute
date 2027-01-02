import type { SavedConversation, SavedConversationInput, SavedConversationSummary } from '../../types';
import { request } from '../core';

const path = (id: string) => `/conversations/${encodeURIComponent(id)}`;

export const conversationApi = {
  list: (query: string, signal?: AbortSignal) =>
    request<{ conversations: SavedConversationSummary[]; limit: number }>(
      `/conversations${query ? `?q=${encodeURIComponent(query)}` : ''}`,
      signal ? { signal } : {},
    ),
  get: (id: string) => request<SavedConversation>(path(id)),
  create: (input: SavedConversationInput) =>
    request<{ id: string }>('/conversations', { method: 'POST', body: JSON.stringify(input) }),
  replace: (id: string, input: SavedConversationInput) =>
    request<{ id: string }>(path(id), { method: 'PUT', body: JSON.stringify(input) }),
  update: (id: string, patch: { title?: string; pinned?: boolean }) =>
    request<{ ok: boolean }>(path(id), { method: 'PATCH', body: JSON.stringify(patch) }),
  remove: (id: string) => request<{ ok: boolean }>(path(id), { method: 'DELETE' }),
  removeAll: () => request<{ ok: boolean }>('/conversations', { method: 'DELETE' }),
};
