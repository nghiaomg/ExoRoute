import { createEffect, createSignal, onCleanup, Show, type Accessor } from 'solid-js';
import { AlertTriangle, CheckCircle2, X } from 'lucide-solid';
import type { Translate } from '../../lib/format';

export interface ToastMessage { tone: 'success' | 'error'; title: string; message?: string }
interface ToastProps {
  toast?: ToastMessage | null | Accessor<ToastMessage | null | undefined>;
  tr: Translate;
  onDismiss?: () => void;
}

const AUTO_DISMISS_MS = 7000;
const MESSAGE_LIMIT = 160;

export default function Toast(props: ToastProps) {
  const [expanded, setExpanded] = createSignal(false);
  const [paused, setPaused] = createSignal(false);
  const [remaining, setRemaining] = createSignal(AUTO_DISMISS_MS);
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const toast = () => typeof props.toast === 'function' ? props.toast() ?? null : props.toast ?? null;

  function clearTimer(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
  }
  function scheduleDismiss(): void {
    clearTimer();
    const current = toast();
    if (!current || paused()) return;
    timer = setTimeout(() => { timer = undefined; props.onDismiss?.(); }, Math.max(0, deadline - Date.now()));
  }
  function pauseDismiss(): void {
    if (paused() || !toast()) return;
    setPaused(true);
    clearTimer();
    setRemaining(Math.max(0, deadline - Date.now()));
  }
  function resumeDismiss(): void {
    if (!paused() || !toast()) return;
    setPaused(false);
    deadline = Date.now() + remaining();
    scheduleDismiss();
  }
  function dismiss(): void { clearTimer(); props.onDismiss?.(); }

  createEffect(() => {
    const current = toast();
    setExpanded(false);
    setRemaining(AUTO_DISMISS_MS);
    setPaused(false);
    clearTimer();
    if (!current) return;
    deadline = Date.now() + AUTO_DISMISS_MS;
    timer = setTimeout(() => { timer = undefined; props.onDismiss?.(); }, AUTO_DISMISS_MS);
  });
  onCleanup(clearTimer);

  return <Show when={toast()}>{(current) => <div
    class={`fixed right-5 top-5 z-[9999] flex w-[min(400px,calc(100vw-32px))] items-start gap-2.5 rounded-md border border-[var(--rule)] border-s-4 bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-lg max-sm:left-3 max-sm:right-3 max-sm:top-3 max-sm:w-auto max-sm:px-3 ${current().tone === 'success' ? 'border-s-ok' : 'border-s-fail'}`}
    role={current().tone === 'error' ? 'alert' : 'status'}
    aria-live={current().tone === 'error' ? 'assertive' : 'polite'}
    aria-atomic="true"
    onMouseEnter={pauseDismiss}
    onMouseLeave={resumeDismiss}
    onFocusIn={pauseDismiss}
    onFocusOut={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resumeDismiss(); }}
  >
    <span class={`mt-px shrink-0 ${current().tone === 'success' ? 'text-ok' : 'text-fail'}`} aria-hidden="true">{current().tone === 'success' ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}</span>
    <div class="grid min-w-0 flex-1 gap-1"><strong class="text-sm font-semibold [overflow-wrap:anywhere]">{current().title}</strong>
      <Show when={current().message}>{(message) => <><small class={`text-xs text-muted [overflow-wrap:anywhere] ${!expanded() && message().length > MESSAGE_LIMIT ? 'line-clamp-2' : ''}`} title={message()}>{expanded() || message().length <= MESSAGE_LIMIT ? message() : `${message().slice(0, MESSAGE_LIMIT)}…`}</small>
        <Show when={message().length > MESSAGE_LIMIT}><button type="button" class="w-fit border-0 bg-transparent p-0 text-xs text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2" onClick={() => setExpanded((value) => !value)}>{props.tr(expanded() ? 'Show less' : 'Show all')}</button></Show></>}</Show>
    </div>
    <button class="inline-grid size-[26px] shrink-0 place-items-center rounded-full border border-[var(--rule)] bg-surface-sunken text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2" type="button" aria-label={props.tr('Dismiss notification')} title={props.tr('Dismiss notification')} onClick={dismiss}><X size={14} aria-hidden="true" /></button>
  </div>}</Show>;
}
