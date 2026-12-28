import type { Component } from 'solid-js';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';

const cleanups: Array<() => void> = [];

export function renderSolid<Props>(component: Component<Props>, props: Props): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const dispose = render(() => createComponent(component, props), container);
  cleanups.push(() => {
    dispose();
    container.remove();
  });
  return container;
}

export function cleanupSolid(): void {
  for (const cleanup of cleanups.splice(0)) cleanup();
}
