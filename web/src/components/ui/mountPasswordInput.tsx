import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import PasswordInputSolid, { type PasswordInputSolidProps } from './PasswordInputSolid';

export function mountPasswordInput(element: HTMLElement, initial: PasswordInputSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <PasswordInputSolid {...props()} />, element);
  return { update: setProps, dispose };
}
