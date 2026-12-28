import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import CheckboxSolid, { type CheckboxProps } from './CheckboxSolid';

export function mountCheckbox(element: HTMLElement, initial: CheckboxProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <CheckboxSolid {...props()} />, element);
  return { update: setProps, dispose };
}
