import type { JSX } from 'solid-js';

export type ButtonVariant = 'primary' | 'secondary' | 'action' | 'icon' | 'text' | 'custom';
export type ButtonSize = 'default' | 'compact' | 'small';

export interface ButtonSolidProps {
  variant: ButtonVariant;
  size: ButtonSize;
  buttonClass: string;
  stateClasses: Record<string, boolean | undefined>;
  type: JSX.ButtonHTMLAttributes<HTMLButtonElement>['type'];
  attributes: JSX.ButtonHTMLAttributes<HTMLButtonElement>;
  children: Node[];
}

export default function ButtonSolid(props: ButtonSolidProps) {
  const variantClass = () => props.variant === 'primary'
    ? ' primary-button'
    : props.variant === 'secondary'
      ? ' secondary-button'
      : '';

  return (
    <button
      type={props.type}
      class={`shared-button button-control button-${props.variant} button-size-${props.size}${variantClass()}${props.buttonClass ? ` ${props.buttonClass}` : ''}`}
      classList={{
        active: Boolean(props.stateClasses.active),
        'is-active': Boolean(props.stateClasses['is-active']),
        selected: Boolean(props.stateClasses.selected),
        open: Boolean(props.stateClasses.open),
        paused: Boolean(props.stateClasses.paused),
        'is-off': Boolean(props.stateClasses['is-off']),
        copied: Boolean(props.stateClasses.copied),
        'danger-confirm': Boolean(props.stateClasses['danger-confirm']),
        'system-choice': Boolean(props.stateClasses['system-choice']),
      }}
      {...props.attributes}
    >
      {props.children}
    </button>
  );
}
