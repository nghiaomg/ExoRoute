import { createEffect, onCleanup } from 'solid-js';
import { createClassComponent } from 'svelte/legacy';
import type { Component, SvelteComponent } from 'svelte';

export interface LegacySvelteHostProps {
  component: Component<Record<string, unknown>> | null | undefined;
  componentProps: Record<string, unknown>;
  class?: string;
}

export default function LegacySvelteHost(props: LegacySvelteHostProps) {
  let host: HTMLSpanElement | undefined;
  let instance: SvelteComponent<Record<string, unknown>> | undefined;
  let mountedComponent: Component<Record<string, unknown>> | undefined;

  createEffect(() => {
    const component = props.component;
    const nextProps = props.componentProps;
    if (!host || !component) {
      instance?.$destroy();
      instance = undefined;
      mountedComponent = undefined;
      host?.replaceChildren();
      return;
    }
    if (instance && mountedComponent === component) {
      instance.$set(nextProps);
      return;
    }
    instance?.$destroy();
    host.replaceChildren();
    instance = createClassComponent({ component, target: host, props: nextProps });
    mountedComponent = component;
  });

  onCleanup(() => instance?.$destroy());
  return <span ref={(element) => { host = element; }} class={props.class ?? 'contents'} />;
}
