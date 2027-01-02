import { fireEvent, screen } from '@testing-library/dom';
import { describe, expect, test, vi } from 'vitest';
import Input from '../../../src/components/ui/Input';
import FormField from '../../../src/components/ui/FormField';
import PasswordInput from '../../../src/components/ui/PasswordInput';
import InputRadioHarness from '../support/InputRadioHarness';
import { renderSolidTest as render } from '../support/ui-test-utils';

function inputProps(type: 'text' | 'number' | 'checkbox' | 'file' | 'radio', props: Record<string, unknown> = {}) {
  return {
    type, value: undefined, checked: false, group: undefined, className: '', bare: false, attributes: {},
    ariaLabel: undefined, onInput: () => {}, onChange: () => {}, onCheckedChange: () => {},
    onGroupChange: () => {}, onElementChange: () => {}, ...props,
  };
}

describe('shared Input', () => {
  test('preserves the standard aria-label attribute', () => {
    render(Input, { props: inputProps('text', { ariaLabel: 'Gateway name', attributes: { required: true } }) });
    expect(screen.getByRole('textbox', { name: 'Gateway name' }).hasAttribute('required')).toBe(true);
  });

  test('binds text and number values using native input semantics', async () => {
    const textChange = vi.fn();
    const numberChange = vi.fn();
    const text = render(Input, { props: inputProps('text', { ariaLabel: 'Name', value: 'initial', onInput: textChange }) });
    const textInput = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    await fireEvent.input(textInput, { target: { value: 'updated' } });
    expect(textInput.value).toBe('updated');
    expect(textChange).toHaveBeenCalledTimes(1);
    text.unmount();

    render(Input, { props: inputProps('number', { ariaLabel: 'Limit', value: 3, onInput: numberChange }) });
    const numberInput = screen.getByRole('spinbutton', { name: 'Limit' }) as HTMLInputElement;
    await fireEvent.input(numberInput, { target: { value: '4' } });
    expect(numberInput.valueAsNumber).toBe(4);
    expect(numberChange).toHaveBeenCalledTimes(1);
  });

  test('updates checked state and forwards native checkbox changes', async () => {
    const onChange = vi.fn();
    const onCheckedChange = vi.fn();
    render(Input, { props: inputProps('checkbox', { ariaLabel: 'Enabled', onChange, onCheckedChange }) });
    const checkbox = screen.getByRole('checkbox', { name: 'Enabled' }) as HTMLInputElement;
    await fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  test('keeps the native file element reference and forwards file changes', async () => {
    const onChange = vi.fn();
    let element: HTMLInputElement | null = null;
    render(Input, { props: inputProps('file', { ariaLabel: 'Upload', onChange, onElementChange: (next: HTMLInputElement | null) => { element = next; } }) });
    const fileInput = screen.getByLabelText('Upload') as HTMLInputElement;
    expect(fileInput.type).toBe('file');
    expect(element).toBe(fileInput);
    await fireEvent.change(fileInput);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('keeps a bound radio group in sync with native selection', async () => {
    render(InputRadioHarness, { props: {} });
    const radio = screen.getByRole('radio', { name: 'Second option' });
    await fireEvent.click(radio);
    expect((radio as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('selected-option').textContent).toBe('second');
  });
});

describe('shared FormField', () => {
  const fieldProps = (props: Record<string, unknown> = {}) => ({
    label: 'Model ID', value: '', input: {}, helperText: '', errorText: '', className: '', onValueChange: () => {}, ...props,
  });

  test('preserves field context, label and input callback', async () => {
    const onValueChange = vi.fn();
    render(FormField, { props: fieldProps({ onValueChange }) });
    const field = screen.getByRole('textbox', { name: 'Model ID' });
    await fireEvent.input(field, { target: { value: 'provider/model' } });
    expect(onValueChange).toHaveBeenCalledWith('provider/model');
  });

  test('marks the field invalid with an announced error and muted helper text', () => {
    render(FormField, { props: fieldProps({ helperText: 'Lowercase only', errorText: 'Required' }) });
    const input = screen.getByRole('textbox', { name: 'Model ID' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Required');
    expect(screen.getByText('Lowercase only')).toBeTruthy();
  });

  test('renders without the invalid flag when no error is set', () => {
    render(FormField, { props: fieldProps({ helperText: 'Lowercase only' }) });
    expect(screen.getByRole('textbox', { name: 'Model ID' }).getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('shared PasswordInput', () => {
  const passwordProps = (props: Record<string, unknown> = {}) => ({
    label: 'Admin password', value: 's3cret', input: {}, visibilityToggleLabel: 'Toggle password visibility',
    className: '', ariaLabel: undefined, errorText: '', helperText: '', onValueChange: () => {}, ...props,
  });

  test('toggles password visibility with a pressed-state control', async () => {
    render(PasswordInput, { props: passwordProps() });
    const input = screen.getByLabelText('Admin password') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Toggle password visibility' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  test('forwards native typing through the value callback', async () => {
    const onValueChange = vi.fn();
    render(PasswordInput, { props: passwordProps({ value: 'initial', input: { required: true, autocomplete: 'current-password' }, onValueChange }) });
    const input = screen.getByLabelText('Admin password') as HTMLInputElement;
    expect(input.required).toBe(true);
    await fireEvent.input(input, { target: { value: 'updated secret' } });
    expect(onValueChange).toHaveBeenCalledWith('updated secret');
    expect(input.value).toBe('updated secret');
  });
});
