import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import FormFieldSolid, { type FormFieldSolidProps } from './FormFieldSolid';

export function mountFormField(element: HTMLElement, initial: FormFieldSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <FormFieldSolid {...props()} />, element);
  return { update: setProps, dispose };
}
