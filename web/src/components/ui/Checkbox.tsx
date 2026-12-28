import { createEffect, createUniqueId, Show } from 'solid-js';

export interface CheckboxProps {
  checked: boolean | 'indeterminate';
  disabled: boolean;
  label: string;
  description: string;
  className: string;
  ariaLabel: string;
  onCheckedChange: (checked: boolean | 'indeterminate') => void;
}

export default function CheckboxSolid(props: CheckboxProps) {
  let input!: HTMLInputElement;
  const descriptionId = `checkbox-${createUniqueId()}-desc`;

  createEffect(() => {
    input.checked = props.checked === true;
    input.indeterminate = props.checked === 'indeterminate';
  });

  return (
    <label class={`inline-flex! items-center! gap-2! select-none ${props.disabled ? 'cursor-not-allowed! opacity-55' : 'cursor-pointer!'} ${props.className}`}>
      <input
        ref={input}
        type="checkbox"
        class="h-[17px]! w-[17px]! shrink-0 accent-accent!"
        disabled={props.disabled}
        aria-label={props.ariaLabel || props.label || undefined}
        aria-describedby={props.description ? descriptionId : undefined}
        onChange={(event) => {
          if (!props.disabled) props.onCheckedChange(event.currentTarget.checked);
        }}
      />
      <Show when={props.label || props.description}>
        <span class="grid! gap-[3px]!">
          <Show when={props.label}><span class="text-sm! font-semibold! text-ink!">{props.label}</span></Show>
          <Show when={props.description}><small id={descriptionId} class="text-xs! leading-normal! text-muted!">{props.description}</small></Show>
        </span>
      </Show>
    </label>
  );
}
