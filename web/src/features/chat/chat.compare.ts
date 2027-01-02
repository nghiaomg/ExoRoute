import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { streamWorkspaceChat } from '../../lib/api/endpoints/workspace-chat-stream';
import type { Translate } from '../../lib/format';
import type { ChatStore } from './chat.store';
import { emptyCompareColumn, type CompareColumn } from './chat.streaming';

export const MIN_COMPARED = 2;
export const MAX_COMPARED = 4;

export type ComparedColumn = CompareColumn & { cost_micro_usd: number | null };

/** Sends one prompt to several models at once. Nothing is kept or saved. */
export function createCompare(chat: ChatStore, getTr: () => Translate) {
  const [models, setModels] = createSignal<string[]>([]);
  const [prompt, setPrompt] = createSignal('');
  const [columns, setColumns] = createStore<ComparedColumn[]>([]);
  const [running, setRunning] = createSignal(0);
  let controller: AbortController | null = null;

  function addModel(id: string): void {
    if (id && !models().includes(id) && models().length < MAX_COMPARED) setModels([...models(), id]);
  }

  function removeModel(id: string): void {
    setModels(models().filter((model) => model !== id));
  }

  async function runColumn(index: number, modelId: string, text: string, signal: AbortSignal): Promise<void> {
    const option = chat.modelOptions.find((model) => model.id === modelId);
    const fail = (detail: string) => setColumns(index, { state: 'error', detail });
    if (!option) return void fail(getTr()('Select a model first'));
    try {
      await streamWorkspaceChat(chat.buildInput(text, [], [], option), {
        onTextDelta: (delta) => setColumns(index, 'text', (value) => value + delta),
        onReasoningDelta: (delta) => setColumns(index, 'reasoning', (value) => value + delta),
        onDone: (done) => setColumns(index, {
          state: 'done',
          duration_ms: done.duration_ms,
          cost_micro_usd: done.cost_micro_usd,
          usage: done.input_tokens === null || done.output_tokens === null ? null : { input_tokens: done.input_tokens, output_tokens: done.output_tokens },
        }),
        onError: fail,
      }, signal);
    } catch (error) {
      if (!signal.aborted) fail(error instanceof Error ? error.message : getTr()('Chat stream failed'));
    }
  }

  async function run(): Promise<void> {
    const text = prompt().trim();
    const targets = models();
    if (!text || targets.length < MIN_COMPARED || running()) return;
    controller = new AbortController();
    const { signal } = controller;
    setColumns(targets.map((id) => ({ ...emptyCompareColumn(id), cost_micro_usd: null })));
    setRunning(targets.length);
    await Promise.all(targets.map((id, index) => runColumn(index, id, text, signal).finally(() => setRunning((count) => count - 1))));
  }

  function stop(): void {
    controller?.abort();
    controller = null;
    columns.forEach((column, index) => {
      if (column.state === 'running') setColumns(index, 'state', 'stopped');
    });
  }

  return { models, addModel, removeModel, prompt, setPrompt, columns, running, run, stop };
}

export type Compare = ReturnType<typeof createCompare>;
