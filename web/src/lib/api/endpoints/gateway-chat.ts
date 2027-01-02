// Chat through the public gateway with a gateway API key, as any client would:
// routing, failover, limits and request logs all apply.

import type { WorkspaceChatInput } from '../../types';
import { getStoredLocale, t } from '../../i18n';
import { ApiError } from '../core';
import { readSseFrames } from '../core/sse-frames';
import type { WorkspaceChatStreamHandlers } from './workspace-chat-stream';

const MAX_MODELS = 1000;

async function gatewayError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null) as { error?: { message?: unknown } } | null;
  const detail = typeof body?.error?.message === 'string' ? body.error.message : '';
  return new ApiError(detail || t(getStoredLocale(), 'Request failed ({status}).', { status: response.status }), response.status);
}

export async function gatewayModels(apiKey: string): Promise<string[]> {
  const response = await fetch('/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'omit',
  });
  if (!response.ok) throw await gatewayError(response);
  const body = await response.json() as { data?: Array<{ id?: unknown }> };
  return (body.data ?? []).map((model) => model.id).filter((id): id is string => typeof id === 'string').slice(0, MAX_MODELS);
}

const REPLAY_PATHS = {
  chat_completions: '/v1/chat/completions',
  responses: '/v1/responses',
  messages: '/v1/messages',
} as const;

/** Sends a captured request body again, unstreamed, under another model. */
export async function gatewayReplay(
  apiKey: string,
  protocol: keyof typeof REPLAY_PATHS,
  body: Record<string, unknown>,
  model: string,
  signal?: AbortSignal,
): Promise<string> {
  const replayed: Record<string, unknown> = { ...body, model, stream: false };
  delete replayed.stream_options;
  const response = await fetch(REPLAY_PATHS[protocol], {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
    cache: 'no-store',
    credentials: 'omit',
    body: JSON.stringify(replayed),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw await gatewayError(response);
  return response.text();
}

function messagesOf(input: WorkspaceChatInput): unknown[] {
  const images = (input.attachments ?? []).filter((item) => item.kind === 'image');
  const content = images.length
    ? [{ type: 'text', text: input.message }, ...images.map((image) => ({ type: 'image_url', image_url: { url: `data:${image.media_type};base64,${image.data}` } }))]
    : input.message;
  return [
    ...(input.system_prompt ? [{ role: 'system', content: input.system_prompt }] : []),
    ...(input.history ?? []).map((entry) => ({ role: entry.role, content: entry.text })),
    { role: 'user', content },
  ];
}

interface Chunk {
  model?: string;
  error?: { message?: string };
  choices?: Array<{ finish_reason?: string | null; delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

export async function streamGatewayChat(
  apiKey: string,
  input: WorkspaceChatInput,
  handlers: WorkspaceChatStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const startedAt = Date.now();
  const response = await fetch('/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    cache: 'no-store',
    credentials: 'omit',
    body: JSON.stringify({
      model: input.model,
      messages: messagesOf(input),
      temperature: input.temperature,
      max_tokens: input.max_tokens,
      ...(input.reasoning_effort ? { reasoning_effort: input.reasoning_effort } : {}),
      stream: true,
      stream_options: { include_usage: true },
    }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !response.body) throw await gatewayError(response);

  let model = input.model;
  let finishReason = '';
  let usage: Chunk['usage'] = null;
  await readSseFrames(response.body, (_event, data) => {
    if (data === '[DONE]') {
      handlers.onDone({
        model,
        finish_reason: finishReason,
        input_tokens: usage?.prompt_tokens ?? null,
        output_tokens: usage?.completion_tokens ?? null,
        cost_micro_usd: null,
        duration_ms: Date.now() - startedAt,
      });
      return true;
    }
    let chunk: Chunk;
    try {
      chunk = JSON.parse(data) as Chunk;
    } catch {
      return false;
    }
    if (chunk.error) {
      handlers.onError(chunk.error.message || t(getStoredLocale(), 'The chat stream ended unexpectedly.'));
      return true;
    }
    model = chunk.model || model;
    usage = chunk.usage ?? usage;
    const choice = chunk.choices?.[0];
    finishReason = choice?.finish_reason || finishReason;
    // Providers name the field either way and same-protocol replies pass through.
    const reasoning = choice?.delta?.reasoning_content || choice?.delta?.reasoning;
    if (typeof reasoning === 'string' && reasoning) handlers.onReasoningDelta?.(reasoning);
    if (choice?.delta?.content) handlers.onTextDelta(choice.delta.content);
    return false;
  }, handlers.onError, signal);
}
