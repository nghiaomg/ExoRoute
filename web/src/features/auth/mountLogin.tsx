import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import LoginPageSolid, { type LoginPageSolidProps } from './LoginPageSolid';

export function mountLogin(element: HTMLElement, initial: LoginPageSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <LoginPageSolid {...props()} />, element);
  return { update: setProps, dispose };
}
