import type { JSX } from 'solid-js';

export type InputVariant = 'native' | 'combobox' | 'password' | 'field';

export interface InputSolidProps {
  type: JSX.InputHTMLAttributes<HTMLInputElement>['type'];
  value: string | number | undefined;
  checked: boolean;
  group: string | number | undefined;
  className: string;
  bare: boolean;
  attributes: JSX.InputHTMLAttributes<HTMLInputElement>;
  ariaLabel?: string;
  onInput: (event: Event) => void;
  onChange: (event: Event) => void;
  onCheckedChange: (checked: boolean) => void;
  onGroupChange: (group: string | number | undefined) => void;
  onElementChange: (element: HTMLInputElement | null) => void;
}

const controlClass = 'box-border! h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2!';

export default function InputSolid(props: InputSolidProps) {
  const choiceInput = () => props.type === 'checkbox' || props.type === 'radio';
  const selected = () => props.type === 'checkbox'
    ? props.checked
    : props.type === 'radio'
      ? props.group !== undefined && props.group === props.value
      : undefined;
  const className = () => props.type === 'checkbox' || props.type === 'radio' || props.type === 'file' || props.type === 'range' || props.type === 'hidden'
    ? props.className
    : `${props.bare ? '' : controlClass} ${props.className}`;
  const value = () => props.type === 'file' ? undefined : props.value ?? undefined;

  return (
    <input
      ref={props.onElementChange}
      type={props.type}
      checked={selected()}
      value={value()}
      class={className()}
      {...props.attributes}
      aria-label={props.ariaLabel ?? props.attributes['aria-label']}
      onInput={props.onInput}
      onChange={(event) => {
        if (props.type === 'checkbox') props.onCheckedChange(event.currentTarget.checked);
        if (props.type === 'radio') props.onGroupChange(props.value);
        props.onChange(event);
      }}
    />
  );
}
