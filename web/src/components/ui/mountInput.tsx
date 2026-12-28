import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import InputSolid, { type InputSolidProps } from './InputSolid';

export function mountInput(element: HTMLElement, initial: InputSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <InputSolid {...props()} />, element);
  return { update: setProps, dispose };
}
