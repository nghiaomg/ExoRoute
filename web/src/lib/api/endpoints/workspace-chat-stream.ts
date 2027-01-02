import type { WorkspaceChatInput } from '../../types';
import { adminSseDependencies, ApiError } from '../core';
import { getStoredLocale, t } from '../../i18n';
import { readSseFrames } from '../core/sse-frames';

const STREAM_PATH = '/workspace/chat/stream';

export interface WorkspaceChatStreamDone {
  model: string;
  finish_reason: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_micro_usd: number | null;
  duration_ms: number;
}

export type WorkspaceChatStreamHandlers = {
  onTextDelta: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  onDone: (done: WorkspaceChatStreamDone) => void;
  onError: (message: string) => void;
};

function localized(message: string, vars?: Record<string, string | number>): string {
  return t(getStoredLocale(), message, vars);
}

export async function streamWorkspaceChat(
  input: WorkspaceChatInput,
  handlers: WorkspaceChatStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {

  const response = await adminSseDependencies.authorizedRequest(STREAM_PATH, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(input),
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    const payload = await adminSseDependencies.readErrorPayload(response);
    adminSseDependencies.announceMustChangePassword(STREAM_PATH, payload);
    if (response.status === 401 || response.status === 403) {
      if (response.status === 401) adminSseDependencies.invalidateAdminAccess(true);
      const detail =
        response.status === 403 && payload.code !== 'admin_password_change_required'
          ? payload.detail
          : '';
      throw new ApiError(
        detail || localized('Your admin session has expired. Please sign in again.'),
        response.status,
        payload.mustChangePassword,
        false,
        payload.code,
      );
    }

    throw new ApiError(
      payload.detail || localized('Request failed ({status}).', { status: response.status }),
      response.status,
      payload.mustChangePassword,
      false,
      payload.code,
    );
  }
  if (!response.body) {
    throw new ApiError(localized('The chat stream ended unexpectedly.'), response.status);
  }

  await readSseFrames(response.body, (eventName, data) => {
    if (eventName === 'text-delta') {
      const payload = safeParse(data);
      if (payload && typeof payload.delta === 'string' && payload.delta) {
        handlers.onTextDelta(payload.delta);
      }
      return false;
    }
    if (eventName === 'reasoning-delta') {
      const payload = safeParse(data);
      if (payload && typeof payload.delta === 'string' && payload.delta) {
        handlers.onReasoningDelta?.(payload.delta);
      }
      return false;
    }
    if (eventName === 'done') {
      const payload = safeParse(data);
      handlers.onDone({
        model: typeof payload?.model === 'string' ? payload.model : '',
        finish_reason: typeof payload?.finish_reason === 'string' ? payload.finish_reason : '',
        input_tokens: numberOrNull(payload?.input_tokens),
        output_tokens: numberOrNull(payload?.output_tokens),
        cost_micro_usd: numberOrNull(payload?.cost_micro_usd),
        duration_ms: typeof payload?.duration_ms === 'number' ? payload.duration_ms : 0,
      });
      return true;
    }
    if (eventName === 'error') {
      const payload = safeParse(data);
      handlers.onError(
        typeof payload?.message === 'string' && payload.message
          ? payload.message
          : localized('The chat stream ended unexpectedly.'),
      );
      return true;
    }
    return false;
    }, handlers.onError, signal);
}

function safeParse(data: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(data) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export const workspaceChatStreamApi = { chatStream: streamWorkspaceChat };
