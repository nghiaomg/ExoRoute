import { createSignal, createUniqueId, Show } from 'solid-js';
import { Eye, EyeOff } from 'lucide-solid';

export interface PasswordInputAttrs {
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  name?: string;
  autocomplete?: 'current-password' | 'new-password' | 'off' | string;
  minlength?: number;
  maxlength?: number;
}

export interface PasswordInputSolidProps {
  label: string;
  value: string;
  input: PasswordInputAttrs;
  visibilityToggleLabel: string;
  className: string;
  ariaLabel?: string;
  errorText: string;
  helperText: string;
  onValueChange: (value: string) => void;
}

export default function PasswordInputSolid(props: PasswordInputSolidProps) {
  const [visible, setVisible] = createSignal(false);
  const uid = createUniqueId();
  const helperId = `field-${uid}-hint`;
  const errorId = `field-${uid}-error`;
  const hasError = () => Boolean(props.errorText);
  const describedBy = () => [props.helperText ? helperId : undefined, props.errorText ? errorId : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <label class={`block min-w-0 ${props.className}`}>
      <Show when={props.label}>
        <span class="text-xs font-semibold text-ink">{props.label}</span>
        <Show when={props.input.required}><span aria-hidden="true" class="text-[12px] text-fail"> *</span></Show>
      </Show>
      <span class="relative block text-[12px]">
        <input
          type={visible() ? 'text' : 'password'}
          class="box-border h-(--control-height) w-full min-w-0 outline-0 rounded-control border border-rule bg-surface ps-3.5 pe-10 text-sm text-ink transition-[border-color,outline-color] duration-150 placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) focus-visible:outline-offset-2"
          value={props.value}
          placeholder={props.input.placeholder ?? ''}
          name={props.input.name}
          autocomplete={props.input.autocomplete ?? 'current-password'}
          minlength={props.input.minlength}
          maxlength={props.input.maxlength}
          required={props.input.required ?? false}
          disabled={props.input.disabled ?? false}
          aria-label={props.ariaLabel || props.label || undefined}
          aria-required={props.input.required || undefined}
          aria-invalid={hasError() ? 'true' : undefined}
          aria-describedby={describedBy()}
          onInput={(event) => props.onValueChange(event.currentTarget.value)}
        />
        <button
          type="button"
          class={`absolute end-2 top-1/2 -translate-y-1/2 grid place-items-center size-7 rounded-control border-0 bg-transparent p-0 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) focus-visible:outline-offset-2 disabled:opacity-50 ${props.input.disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
          aria-label={props.visibilityToggleLabel}
          aria-pressed={visible()}
          disabled={props.input.disabled ?? false}
          onClick={() => setVisible((current) => !current)}
        >
          <Show when={visible()} fallback={<EyeOff size={15} />}><Eye size={15} /></Show>
        </button>
      </span>
      <Show when={props.helperText}><small id={helperId} class="text-xs leading-normal text-muted">{props.helperText}</small></Show>
      <Show when={props.errorText}><small id={errorId} role="alert" class="text-xs leading-normal text-fail">{props.errorText}</small></Show>
    </label>
  );
}
