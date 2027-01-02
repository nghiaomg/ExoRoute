import { createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { modalLayer, type ModalLayerOptions } from '../../lib/ui/modal-layer';
import '../../styles/dialog.css';

export type DialogVariant = 'standard' | 'wide' | 'drawer';
export interface DialogActions { onClose?: () => void | boolean }
export interface DialogCopy { title: string; kicker?: string; closeLabel: string }
export interface DialogProps {
  open: boolean;
  copy: DialogCopy;
  variant?: DialogVariant;
  preventClose?: boolean;
  class?: string;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  actions?: DialogActions;
  children?: JSX.Element;
}

export default function Dialog(props: DialogProps) {
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  let layer: ReturnType<typeof modalLayer> | undefined;
  const options = (open: boolean): ModalLayerOptions => ({ open, handleDismiss: false, appendToBody: false });
  createEffect(() => {
    const element = dialog();
    if (!element) return;
    if (!layer) layer = modalLayer(element, options(props.open));
    else layer.update(options(props.open));
  });
  onCleanup(() => layer?.destroy());

  function requestClose(): void {
    if (props.preventClose) return;
    const verdict = props.actions?.onClose?.();
    if (verdict === false) return;
    layer?.update(options(false));
  }

  return <dialog
    ref={setDialog}
    class={`modal ${props.variant === 'wide' ? 'modal-wide' : ''} ${props.variant === 'drawer' ? 'modal--drawer modal--drawer-overlay' : ''} max-[720px]:fixed max-[720px]:inset-0 max-[720px]:m-0 max-[720px]:h-dvh max-[720px]:max-h-dvh max-[720px]:w-full max-[720px]:max-w-none max-[720px]:rounded-none max-[720px]:border-0`}
    data-drawer={props.variant === 'drawer' ? true : undefined}
    data-prevent-close={props.preventClose || undefined}
    role={props.role ?? 'dialog'}
    aria-labelledby={props.ariaLabelledBy ?? 'modal-title'}
    onClick={(event) => {
      const target = event.target as HTMLElement;
      if (target === dialog() || target.closest('[data-close-modal]')) requestClose();
    }}
    onCancel={(event) => { event.preventDefault(); requestClose(); }}
  >
    <div class={`modal-card ${props.variant === 'wide' ? 'w-full' : ''} ${props.variant === 'drawer' ? 'drawer-card' : ''} ${props.class ?? ''} max-[720px]:h-full max-[720px]:max-h-none max-[720px]:max-w-none max-[720px]:rounded-none`}>
      <div class={props.variant === 'drawer'
        ? 'modal-heading drawer-header sticky top-0 z-[2] m-0 flex flex-none items-start justify-between gap-4 border-b border-rule bg-surface px-5 py-4'
        : 'modal-heading flex items-start justify-between gap-4 px-5 pt-[18px]'}>
        <div>
          {props.copy.kicker && <span class="text-muted text-[10px] font-semibold tracking-[0.08em] uppercase">{props.copy.kicker}</span>}
          <h2 class="m-0 text-[17px] font-semibold" id={props.ariaLabelledBy ?? 'modal-title'}>{props.copy.title}</h2>
        </div>
        {!props.preventClose && <button class="modal-close" type="button" data-close-modal aria-label={props.copy.closeLabel}>×</button>}
      </div>
      {props.variant === 'drawer' ? <div class="drawer-body">{props.children}</div> : props.children}
    </div>
  </dialog>;
}
