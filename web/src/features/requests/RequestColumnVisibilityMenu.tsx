import { createEffect, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { ArrowDown, ArrowUp, Columns3, LockKeyhole } from 'lucide-solid';
import { buttonClass } from '../../components/ui/button-classes';
import CheckboxSolid from '../../components/ui/Checkbox';
import type { Translate } from '../../lib/format';
import { REQUEST_COLUMNS, type HideableRequestField, type RequestColumn, type RequestColumnLayout } from './request.visibility';

interface RequestColumnVisibilityMenuProps {
  tr: Translate;
  layout: RequestColumnLayout;
  onToggle: (column: HideableRequestField) => void;
  onMove: (column: RequestColumn, delta: -1 | 1) => void;
  onReset: () => void;
}

export default function RequestColumnVisibilityMenu(props: RequestColumnVisibilityMenuProps) {
  const [open, setOpen] = createSignal(false);
  const panelId = `request-columns-${createUniqueId()}`;
  let root!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  let panel!: HTMLDivElement;
  const hiddenCount = () => Object.values(props.layout.hidden).filter(Boolean).length;

  createEffect(() => {
    if (!open()) return;
    queueMicrotask(() => panel?.focus());
    const closeOutside = (event: MouseEvent) => {
      if (!root.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.focus();
    };
    document.addEventListener('click', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape);
    onCleanup(() => {
      document.removeEventListener('click', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape);
    });
  });

  function move(column: RequestColumn, delta: -1 | 1, event: MouseEvent): void {
    const button = event.currentTarget as HTMLButtonElement;
    props.onMove(column, delta);
    queueMicrotask(() => {
      if (button.disabled) button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    });
  }

  return (
    <div class="req-vis-container relative max-[720px]:static" ref={root}>
      <button class={`${buttonClass('default', 'default', 'gap-1.5')} req-vis-trigger aria-expanded:border-accent`} type="button" ref={trigger} aria-haspopup="dialog" aria-expanded={open()} aria-controls={open() ? panelId : undefined} onClick={() => setOpen((value) => !value)}>
        <Columns3 size={15} aria-hidden="true" />{props.tr('Columns')}<Show when={hiddenCount()}><span class="req-vis-badge min-w-4.5 rounded-full bg-accent-tint px-1 text-center text-micro text-accent">{hiddenCount()}</span></Show>
      </button>
      <Show when={open()}>
        <div class="req-vis-dropdown absolute end-0 top-[calc(100%+6px)] z-30 max-h-[min(70vh,420px)] w-[min(300px,calc(100vw-30px))] overflow-y-auto rounded-(--radius) border border-rule bg-surface p-2.5 shadow-(--shadow) max-[720px]:static max-[720px]:mt-1.5 max-[720px]:w-auto" role="dialog" tabindex="-1" id={panelId} aria-labelledby={`${panelId}-title`} ref={panel}>
          <div class="req-vis-header flex flex-wrap items-center justify-between gap-2 border-b border-rule px-1 pt-1 pb-2">
            <h3 id={`${panelId}-title`} class="m-0 text-sm font-semibold">{props.tr('Columns')}</h3>
            <button class="border-0 bg-transparent p-0 text-body text-ink underline-offset-[3px] hover:underline" type="button" onClick={props.onReset}>{props.tr('Reset to default')}</button>
          </div>
          <div class="req-vis-pinned flex items-center gap-2 px-1 pt-2 pb-1 text-body text-muted"><LockKeyhole size={14} aria-hidden="true" />{props.tr('Model')}</div>
          <ul class="req-vis-options m-0 grid list-none gap-0.5 p-0">
            <For each={props.layout.order}>{(column, index) => {
              const label = () => props.tr(REQUEST_COLUMNS[column].label);
              return <li class="req-vis-option flex items-center justify-between gap-1.5 rounded-control px-1 py-1 hover:bg-hover">
                <CheckboxSolid checked={!props.layout.hidden[column]} disabled={false} label={label()} description="" className="" ariaLabel="" onCheckedChange={() => props.onToggle(column)} />
                <div class="req-vis-move flex gap-1" role="group" aria-label={label()}>
                  <button class={buttonClass('default', 'icon')} type="button" title={props.tr('Move up')} aria-label={`${label()}: ${props.tr('Move up')}`} disabled={index() === 0} onClick={(event) => move(column, -1, event)}><ArrowUp size={14} aria-hidden="true" /></button>
                  <button class={buttonClass('default', 'icon')} type="button" title={props.tr('Move down')} aria-label={`${label()}: ${props.tr('Move down')}`} disabled={index() === props.layout.order.length - 1} onClick={(event) => move(column, 1, event)}><ArrowDown size={14} aria-hidden="true" /></button>
                </div>
              </li>;
            }}</For>
          </ul>
          <div class="req-vis-extra mt-1.5 border-t border-rule px-1 pt-2 pb-0.5"><CheckboxSolid checked={!props.layout.hidden.combo} disabled={false} label={props.tr('Combo')} description="" className="" ariaLabel="" onCheckedChange={() => props.onToggle('combo')} /></div>
        </div>
      </Show>
    </div>
  );
}
