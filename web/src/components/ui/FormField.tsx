import { createUniqueId, Show } from 'solid-js';

export interface FormFieldInputAttrs {
  type?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  name?: string;
  autocomplete?: string;
  minlength?: number;
  maxlength?: number;
}

export interface FormFieldSolidProps {
  label: string;
  value: string | number;
  input: FormFieldInputAttrs;
  helperText: string;
  errorText: string;
  className: string;
  ariaLabel?: string;
  onValueChange: (value: string) => void;
}

export default function FormFieldSolid(props: FormFieldSolidProps) {
  const uid = createUniqueId();
  const helperId = `field-${uid}-hint`;
  const errorId = `field-${uid}-error`;
  const hasError = () => Boolean(props.errorText);
  const describedBy = () => [props.helperText ? helperId : undefined, props.errorText ? errorId : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <label class={`field block ${props.className}`}>
      <Show when={props.label}>
        <span class="text-xs font-semibold text-ink">{props.label}</span>
        <Show when={props.input.required}><span aria-hidden="true" class="text-[var(--fail)]"> *</span></Show>
      </Show>
      <input
        class="box-border! h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2!"
        value={props.value}
        type={props.input.type ?? 'text'}
        placeholder={props.input.placeholder ?? ''}
        required={props.input.required ?? false}
        disabled={props.input.disabled ?? false}
        name={props.input.name}
        autocomplete={props.input.autocomplete}
        minlength={props.input.minlength}
        maxlength={props.input.maxlength}
        aria-label={props.ariaLabel || props.label || undefined}
        aria-required={props.input.required || undefined}
        aria-invalid={hasError() ? 'true' : undefined}
        aria-describedby={describedBy()}
        onInput={(event) => props.onValueChange(event.currentTarget.value)}
      />
      <Show when={props.helperText}><small id={helperId} class="text-xs leading-normal text-muted">{props.helperText}</small></Show>
      <Show when={props.errorText}><small id={errorId} role="alert" class="text-xs leading-normal text-[var(--fail)]">{props.errorText}</small></Show>
    </label>
  );
}
