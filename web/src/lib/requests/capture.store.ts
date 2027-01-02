import { createSignal, onCleanup } from 'solid-js';
import { ApiError } from '../api/core';
import { gatewayModels, gatewayReplay } from '../api/endpoints/gateway-chat';
import { requestApi } from '../api/endpoints/requests';
import type { CapturedContent } from '../types';

export type CaptureStatus = 'loading' | 'ready' | 'missing' | 'deleted' | 'failed';

/** One request's captured content and replays of it. The key stays in memory. */
export function createCapture(id: string) {
  const [status, setStatus] = createSignal<CaptureStatus>('loading');
  const [captured, setCaptured] = createSignal<CapturedContent | null>(null);
  const [error, setError] = createSignal('');
  const [models, setModels] = createSignal<string[]>([]);
  const [model, setModel] = createSignal('');
  const [replayed, setReplayed] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  let key = '';
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

  async function load(): Promise<void> {
    try {
      setCaptured(await requestApi.capture(id, controller.signal));
      setStatus('ready');
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(message(cause));
      setStatus(cause instanceof ApiError && cause.status === 404 ? 'missing' : 'failed');
    }
  }

  async function remove(): Promise<void> {
    try {
      await requestApi.deleteCapture(id);
      setCaptured(null);
      setStatus('deleted');
    } catch (cause) {
      setError(message(cause));
    }
  }

  async function connect(apiKey: string): Promise<void> {
    if (!apiKey.trim()) return;
    setError('');
    try {
      const available = await gatewayModels(apiKey.trim());
      key = apiKey.trim();
      setModels(available);
      setModel(available[0] ?? '');
    } catch (cause) {
      setError(message(cause));
    }
  }

  async function replay(): Promise<void> {
    const content = captured();
    if (!content || !model() || busy()) return;
    setBusy(true);
    setError('');
    setReplayed(null);
    try {
      const body = JSON.parse(content.request) as Record<string, unknown>;
      setReplayed(await gatewayReplay(key, content.protocol, body, model(), controller.signal));
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  void load();
  return { status, captured, error, models, model, setModel, replayed, busy, remove, connect, replay };
}
