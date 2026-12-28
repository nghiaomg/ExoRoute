import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, test, vi } from 'vitest';
import Input from '../../src/components/ui/Input.svelte';
import FormField from '../../src/components/ui/FormField.svelte';
import PasswordInput from '../../src/components/ui/PasswordInput.svelte';
import PasswordInputHarness from './support/PasswordInputHarness.svelte';
import InputRadioHarness from './support/InputRadioHarness.svelte';
import InputElementHarness from './support/InputElementHarness.svelte';

describe('shared Input', () => {
  test('preserves the standard aria-label attribute', () => {
    render(Input, { props: { 'aria-label': 'Gateway name', required: true } });
    expect(screen.getByRole('textbox', { name: 'Gateway name' }).hasAttribute('required')).toBe(true);
  });
  test('binds text and number values using native input semantics', async () => {
    const textChange = vi.fn();
    const numberChange = vi.fn();
    const text = render(Input, { props: { type: 'text', ariaLabel: 'Name', value: 'initial', oninput: textChange } });
    const textInput = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    await fireEvent.input(textInput, { target: { value: 'updated' } });
    expect(textInput.value).toBe('updated');
    expect(textChange).toHaveBeenCalledTimes(1);
    text.unmount();

    render(Input, { props: { type: 'number', ariaLabel: 'Limit', value: 3, oninput: numberChange } });
    const numberInput = screen.getByRole('spinbutton', { name: 'Limit' }) as HTMLInputElement;
    await fireEvent.input(numberInput, { target: { value: '4' } });
    expect(numberInput.valueAsNumber).toBe(4);
    expect(numberChange).toHaveBeenCalledTimes(1);
  });

  test('updates checked state and forwards native checkbox changes', async () => {
    const onChange = vi.fn();
    render(Input, { props: { type: 'checkbox', ariaLabel: 'Enabled', checked: false, onchange: onChange } });
    const checkbox = screen.getByRole('checkbox', { name: 'Enabled' }) as HTMLInputElement;
    await fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('keeps the native file element reference and forwards file changes', async () => {
    const onChange = vi.fn();
    render(Input, { props: { type: 'file', ariaLabel: 'Upload', onchange: onChange } });
    const fileInput = screen.getByLabelText('Upload') as HTMLInputElement;
    expect(fileInput.type).toBe('file');
    expect(fileInput).toBe(screen.getByLabelText('Upload'));
    await fireEvent.change(fileInput);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('keeps a bound radio group in sync with native selection', async () => {
    render(InputRadioHarness);
    const radio = screen.getByRole('radio', { name: 'Second option' });
    await fireEvent.click(radio);
    expect((radio as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('selected-option').textContent).toBe('second');
  });

  test('returns the native input element through its binding', () => {
    render(InputElementHarness);
    expect(screen.getByTestId('element-type').textContent).toBe('file');
  });
});

describe('shared FormField', () => {
  test('preserves field context, label and input callback', async () => {
    const onValueChange = vi.fn();
    render(FormField, { props: { label: 'Model ID', value: '', onValueChange } });
    const field = screen.getByRole('textbox', { name: 'Model ID' });
    await fireEvent.input(field, { target: { value: 'provider/model' } });
    expect(onValueChange).toHaveBeenCalledWith('provider/model');
  });

  test('marks the field invalid with an announced error and muted helper text', () => {
    render(FormField, { props: { label: 'Model ID', helperText: 'Lowercase only', errorText: 'Required' } });
    const input = screen.getByRole('textbox', { name: 'Model ID' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Required');
    expect(screen.getByText('Lowercase only')).toBeTruthy();
  });

  test('renders without the invalid flag when no error is set', () => {
    render(FormField, { props: { label: 'Model ID', helperText: 'Lowercase only' } });
    expect(screen.getByRole('textbox', { name: 'Model ID' }).getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('shared PasswordInput', () => {
  test('toggles password visibility with a pressed-state control', async () => {
    render(PasswordInput, { props: { label: 'Admin password', value: 's3cret', visibilityToggleLabel: 'Toggle password visibility' } });
    const input = screen.getByLabelText('Admin password') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Toggle password visibility' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  test('syncs native typing through a bound Svelte caller', async () => {
    render(PasswordInputHarness);
    const input = screen.getByLabelText('Admin password') as HTMLInputElement;
    expect(input.required).toBe(true);
    await fireEvent.input(input, { target: { value: 'updated secret' } });
    expect(screen.getByTestId('password-value').textContent).toBe('updated secret');
    expect(input.value).toBe('updated secret');
  });
});
