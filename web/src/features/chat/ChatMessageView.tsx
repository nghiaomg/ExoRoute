import { createMemo, createSignal, Show } from 'solid-js';
import { Copy, Pencil, RefreshCw } from 'lucide-solid';
import { formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ChatMessage } from './chat.store';
import ChatMarkdown from './ChatMarkdown';

interface Props {
  message: ChatMessage;
  isLast: boolean;
  busy: boolean;
  tr: Translate;
  locale: Locale;
  onCopy: (text: string) => void;
  onRegenerate: () => void;
  onEdit: (text: string) => void;
}

const ACTION = 'inline-flex items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[12px] text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';
const CURSOR = 'chat-cursor ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-action align-[-2px]';

export default function ChatMessageView(props: Props) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const isUser = () => props.message.role === 'user';
  const isMarkdown = () => !isUser() && !props.message.error;
  const stats = createMemo(() => {
    const value = props.message.stats;
    if (!value) return '';
    const parts = [`${formatCount(value.durationMs, props.locale)} ms`];
    if (value.firstOutputMs != null) parts.push(`${props.tr('Time to first output')}: ${formatCount(value.firstOutputMs, props.locale)} ms`);
    if (value.inputTokens != null && value.outputTokens != null) parts.push(`${formatCount(value.inputTokens, props.locale)} in · ${formatCount(value.outputTokens, props.locale)} out`);
    if (value.costMicroUsd != null) parts.push(formatCostMicroUsd(value.costMicroUsd, props.locale));
    return parts.join(' · ');
  });

  function submitEdit(event: Event): void {
    event.preventDefault();
    const value = draft();
    setDraft(null);
    if (value?.trim()) props.onEdit(value);
  }

  return (
    <div class={`chat-msg flex flex-col gap-1 ${isUser() ? 'user items-end' : 'assistant items-start'}`}>
      <Show when={props.message.reasoning}>
        <details class="chat-reasoning w-full rounded-lg border border-rule px-3 py-2 text-[12px] text-muted">
          <summary class="cursor-pointer select-none">{props.tr('Reasoning')}</summary>
          <div class="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{props.message.reasoning}</div>
        </details>
      </Show>
      <Show when={draft() === null} fallback={
        <form class="grid w-full max-w-[85%] gap-2" onSubmit={submitEdit}>
          <textarea class="min-h-20 rounded-lg border border-rule bg-surface px-3 py-2 text-sm text-ink" aria-label={props.tr('Edit message')} value={draft() ?? ''} onInput={(event) => setDraft(event.currentTarget.value)} />
          <div class="flex justify-end gap-2">
            <button class={ACTION} type="button" onClick={() => setDraft(null)}>{props.tr('Cancel')}</button>
            <button class={ACTION} type="submit">{props.tr('Send')}</button>
          </div>
        </form>
      }>
        <div class={`chat-bubble break-words text-sm leading-6 ${isUser() ? 'max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-white' : 'w-full text-ink'} ${props.message.error ? 'error whitespace-pre-wrap text-fail' : ''}`}>
          <Show when={isMarkdown()} fallback={props.message.text}>
            <ChatMarkdown source={props.message.text} copyLabel={props.tr('Copy')} onCopy={props.onCopy} />
          </Show>
          <Show when={props.message.streaming}><span class={CURSOR} aria-hidden="true" /></Show>
        </div>
      </Show>
      <Show when={!props.message.streaming && draft() === null}>
        <div class="chat-msg-actions flex flex-wrap items-center gap-1">
          <button class={ACTION} type="button" aria-label={props.tr('Copy message')} title={props.tr('Copy message')} onClick={() => props.onCopy(props.message.text)}><Copy size={13} aria-hidden="true" /></button>
          <Show when={isUser()} fallback={
            <Show when={props.isLast}><button class={ACTION} type="button" disabled={props.busy} aria-label={props.tr('Regenerate reply')} title={props.tr('Regenerate reply')} onClick={props.onRegenerate}><RefreshCw size={13} aria-hidden="true" /></button></Show>
          }>
            <button class={ACTION} type="button" disabled={props.busy} aria-label={props.tr('Edit message')} title={props.tr('Edit message')} onClick={() => setDraft(props.message.text)}><Pencil size={13} aria-hidden="true" /></button>
          </Show>
          <Show when={stats()}><span class="chat-stats ml-1 text-[11px] tabular-nums text-muted">{stats()}</span></Show>
        </div>
      </Show>
    </div>
  );
}
