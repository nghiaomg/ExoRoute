import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { AlertTriangle, LoaderCircle } from 'lucide-solid';
import type { Translate } from '../../lib/format';

interface OverviewNoticeSolidProps {
  tr: Translate;
  message?: string;
  busy?: boolean;
  onRefresh: () => void;
  onDismiss: () => void;
}

const DISMISS_SECONDS = 30;

export default function OverviewNoticeSolid(props: OverviewNoticeSolidProps) {
  const [remaining, setRemaining] = createSignal(DISMISS_SECONDS);
  const [visible, setVisible] = createSignal(true);
  let countdown: ReturnType<typeof setInterval> | undefined;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;

  function dismiss(): void {
    if (!visible()) return;
    setVisible(false);
    if (countdown) clearInterval(countdown);
    exitTimer = setTimeout(props.onDismiss, 180);
  }

  createEffect(() => {
    if (props.busy) return;
    setRemaining(DISMISS_SECONDS);
    if (countdown) clearInterval(countdown);
    countdown = setInterval(() => {
      setRemaining((value) => value - 1);
      if (remaining() <= 1) dismiss();
    }, 1000);
    onCleanup(() => { if (countdown) clearInterval(countdown); });
  });
  onCleanup(() => {
    if (countdown) clearInterval(countdown);
    if (exitTimer) clearTimeout(exitTimer);
  });

  return (
    <Show when={visible()}>
      <div
        class="overview-notice flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-warn/40 border-s-4 border-s-warn bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] leading-[1.45] text-warn"
        role="alert"
        aria-live="polite"
        aria-atomic="true"
      >
        <AlertTriangle class="size-4.5 shrink-0 max-[560px]:hidden" size={18} aria-hidden="true" />
        <div class="min-w-0 flex-[1_1_260px] break-words">
          <strong class="font-bold tracking-tight">{props.tr('Telemetry partially available')}</strong>
          <p class="m-0 mt-0.5">
            {props.message || props.tr('Live telemetry is warming up or some events were dropped, so totals may be incomplete.')}
          </p>
        </div>
        <div class="ml-auto flex flex-wrap items-center justify-end gap-2 max-[560px]:ml-0 max-[560px]:w-full">
          <span class="mr-auto text-caption whitespace-nowrap tabular-nums">
            {props.tr('Auto-dismiss in {seconds}s', { seconds: remaining() })}
          </span>
          <button
            class="notice-retry inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded border border-warn bg-transparent px-3 py-1.5 font-semibold text-warn transition-colors hover:bg-warn hover:text-[var(--accent-ink)] focus-visible:outline-2 focus-visible:outline-warn disabled:cursor-progress disabled:opacity-65"
            type="button"
            disabled={props.busy}
            onClick={props.onRefresh}
          >
            <Show when={props.busy}>
              <LoaderCircle size={14} class="animate-spin" aria-hidden="true" />
            </Show>
            {props.busy ? props.tr('Retrying…') : props.tr('Retry now')}
          </button>
          <button
            class="notice-dismiss grid size-8 place-items-center rounded border border-transparent bg-transparent text-base text-warn hover:border-warn focus-visible:outline-2 focus-visible:outline-warn"
            type="button"
            aria-label={props.tr('Dismiss warning')}
            title={props.tr('Dismiss')}
            onClick={dismiss}
          >
            ×
          </button>
        </div>
        <div class="h-1 basis-full overflow-hidden rounded-full bg-warn/20" aria-hidden="true">
          <i
            class="block h-full bg-warn transition-[width] duration-1000"
            style={{ width: `${(remaining() / DISMISS_SECONDS) * 100}%` }}
          />
        </div>
      </div>
    </Show>
  );
}
