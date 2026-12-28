import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import ButtonSolid, { type ButtonSolidProps } from './ButtonSolid';

export function mountButton(element: HTMLElement, initial: ButtonSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <ButtonSolid {...props()} />, element);
  return { update: setProps, dispose };
}
