import { createSignal, Show } from 'solid-js';
import Dialog, { type DialogProps } from '../../../src/components/ui/Dialog';

type DialogHarnessProps = Omit<DialogProps, 'open' | 'actions'> & {
  onClose?: () => void | boolean;
};

export default function DialogHarness(props: DialogHarnessProps) {
  const [open, setOpen] = createSignal(true);
  const requestClose = () => {
    const result = props.onClose?.();
    if (result !== false) setOpen(false);
    return result;
  };
  return <Show when={open()}><Dialog
    open={open()}
    copy={props.copy}
    variant={props.variant}
    preventClose={props.preventClose}
    class={props.class}
    role={props.role}
    ariaLabelledBy={props.ariaLabelledBy}
    actions={{ onClose: requestClose }}
  >{props.children}</Dialog></Show>;
}
