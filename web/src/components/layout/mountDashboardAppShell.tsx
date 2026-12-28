import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import DashboardAppShellSolid, { type DashboardAppShellSolidProps } from './DashboardAppShellSolid';

export function mountDashboardAppShell(element: HTMLElement, initial: DashboardAppShellSolidProps) {
  const [props, setProps] = createSignal(initial);
  const dispose = render(() => <DashboardAppShellSolid {...props()} />, element);
  return { update: setProps, dispose };
}
