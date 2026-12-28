import type { Component } from 'solid-js';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';

const cleanups: Array<() => void> = [];

export interface SolidRenderResult {
  container: HTMLElement;
  unmount: () => void;
}

export function renderSolidWithProps<Props>(component: Component<Props>, options: { props: Props }): SolidRenderResult {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const dispose = render(() => createComponent(component, options.props), container);
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    dispose();
    container.remove();
    const index = cleanups.indexOf(unmount);
    if (index >= 0) cleanups.splice(index, 1);
  };
  cleanups.push(unmount);
  return { container, unmount };
}

export function renderSolid<Props>(component: Component<Props>, props: Props): HTMLElement {
  const { container } = renderSolidWithProps(component, { props });
  return container;
}

export function cleanupSolid(): void {
  for (const cleanup of cleanups.splice(0)) cleanup();
}
