import { createSignal, onCleanup, Show } from 'solid-js';
import { AlertTriangle, CheckCircle2, X } from 'lucide-solid';
import type { Translate } from '../../../lib/format';

export interface ModelTestToast { tone: 'success' | 'error'; title: string; message: string }

const AUTO_DISMISS_MS = 7000;
const MESSAGE_LIMIT = 160;
const toastBase = 'fixed right-5 top-5 z-[9999] flex w-[min(400px,calc(100vw-32px))] items-start gap-2.5 rounded-md border border-rule border-l-4 bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-lg max-sm:inset-x-3 max-sm:top-3 max-sm:w-auto max-sm:px-3';
const dismissButton = 'inline-grid size-6.5 shrink-0 place-items-center rounded-full border border-rule bg-surface-sunken text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';
const expandButton = 'w-fit border-0 bg-transparent p-0 text-xs text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';

export interface ProviderModelTestToastProps {
  toast: ModelTestToast;
  tr: Translate;
  onDismiss: () => void;
}

/** Transient test notice. Auto-dismisses after a delay that pauses while hovered or focused. */
export default function ProviderModelTestToast(props: ProviderModelTestToastProps) {
  const [expanded, setExpanded] = createSignal(false);
  let paused = false;
  let remaining = AUTO_DISMISS_MS;
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule(ms: number): void {
    deadline = Date.now() + ms;
    timer = setTimeout(() => { timer = undefined; props.onDismiss(); }, ms);
  }

  function clearTimer(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
  }

  function pause(): void {
    if (paused) return;
    paused = true;
    clearTimer();
    remaining = Math.max(0, deadline - Date.now());
  }

  function resume(): void {
    if (!paused) return;
    paused = false;
    schedule(remaining);
  }

  schedule(AUTO_DISMISS_MS);
  onCleanup(clearTimer);

  return (
    <div
      class={`${toastBase} ${props.toast.tone === 'success' ? 'border-l-ok' : 'border-l-fail'}`}
      role={props.toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={props.toast.tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocusIn={pause}
      onFocusOut={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resume(); }}
    >
      <span class={`mt-px shrink-0 ${props.toast.tone === 'success' ? 'text-ok' : 'text-fail'}`} aria-hidden="true">
        {props.toast.tone === 'success' ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
      </span>
      <div class="grid min-w-0 flex-1 gap-1">
        <strong class="text-sm font-semibold [overflow-wrap:anywhere]">{props.toast.title}</strong>
        <small
          class={`text-xs text-muted [overflow-wrap:anywhere] ${!expanded() && props.toast.message.length > MESSAGE_LIMIT ? 'line-clamp-2' : ''}`}
          title={props.toast.message}
        >
          {expanded() || props.toast.message.length <= MESSAGE_LIMIT ? props.toast.message : `${props.toast.message.slice(0, MESSAGE_LIMIT)}…`}
        </small>
        <Show when={props.toast.message.length > MESSAGE_LIMIT}>
          <button type="button" class={expandButton} onClick={() => setExpanded((value) => !value)}>
            {props.tr(expanded() ? 'Show less' : 'Show all')}
          </button>
        </Show>
      </div>
      <button
        class={dismissButton}
        aria-label={props.tr('Dismiss notification')}
        title={props.tr('Dismiss notification')}
        onClick={() => props.onDismiss()}
      >
        <X size={14} />
      </button>
    </div>
  );
}
