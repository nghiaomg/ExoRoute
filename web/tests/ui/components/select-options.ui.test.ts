import { fireEvent, render, screen, within } from '../support/ui-testing-library';
import { describe, expect, test, vi } from 'vitest';
import SelectOptions from '../../../src/components/ui/SelectOptions';
import { chooseOption } from '../support/select-helpers';

/**
 * SelectOptions is a custom listbox: a combobox trigger opens a listbox of
 * options, arrow keys move through the enabled options, and choosing one
 * reports the value.
 */
describe('shared SelectOptions', () => {
  test('opens a listbox from the trigger and reports the chosen option', () => {
    const onValueChange = vi.fn();
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: 'a', onValueChange,
      items: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
    } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    expect(combobox.textContent).toBe('Alpha');
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    chooseOption(combobox, 'Beta');
    expect(onValueChange).toHaveBeenCalledWith('b');
    expect(combobox.textContent).toBe('Beta');
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
  });

  test('navigates with arrow keys, skips disabled options and selects with Enter', () => {
    const onValueChange = vi.fn();
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: 'a', onValueChange,
      items: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta', disabled: true }, { value: 'c', label: 'Gamma' }],
    } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'Gamma' }).id);
    fireEvent.keyDown(combobox, { key: 'Enter' });
    expect(onValueChange).toHaveBeenCalledWith('c');
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
  });

  test('closes on Escape and returns focus to the trigger', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: 'a',
      items: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
    } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(combobox, { key: 'Escape' });
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(combobox);
  });

  test('does not add a blank leading option without placeholder or clearable', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: 'a',
      items: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
    } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Alpha', 'Beta']);
  });

  test('renders the placeholder as the leading empty option', () => {
    const onValueChange = vi.fn();
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider', placeholder: 'Pick one' }, onValueChange,
      items: [{ value: 'a', label: 'Alpha' }],
    } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    expect(combobox.textContent).toBe('Pick one');
    chooseOption(combobox, 'Alpha');
    expect(combobox.textContent).toBe('Alpha');
    chooseOption(combobox, 'Pick one');
    expect(onValueChange).toHaveBeenLastCalledWith('');
  });

  test('shows an empty-value item once when the items accessor builds fresh objects', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: '',
      items: () => [{ value: '', label: 'All' }, { value: 'a', label: 'Alpha' }],
    } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['All', 'Alpha']);
  });

  test('does not open when disabled', () => {
    render(SelectOptions, { props: { display: { ariaLabel: 'Provider', disabled: true }, items: [{ value: 'a', label: 'Alpha' }] } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    expect(combobox.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(combobox);
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('clears a selection with a named control', () => {
    const onValueChange = vi.fn();
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider', clearLabel: 'Bỏ chọn', clearable: true }, value: 'a', onValueChange,
      items: [{ value: 'a', label: 'Alpha' }],
    } });
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn' }));
    expect(onValueChange).toHaveBeenCalledWith('');
    expect(screen.queryByRole('button', { name: 'Bỏ chọn' })).toBeNull();
  });

  test('renders no clear control until a value is chosen', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider', clearLabel: 'Bỏ chọn', clearable: true },
      items: [{ value: 'a', label: 'Alpha' }],
    } });
    expect(screen.queryByRole('button', { name: 'Bỏ chọn' })).toBeNull();
  });

  test('disables the clear control when the select is disabled', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider', clearLabel: 'Bỏ chọn', clearable: true, disabled: true }, value: 'a',
      items: [{ value: 'a', label: 'Alpha' }],
    } });
    expect(screen.getByRole('button', { name: 'Bỏ chọn' }).hasAttribute('disabled')).toBe(true);
  });

  test('marks disabled options with aria-disabled and ignores them on click', () => {
    const onValueChange = vi.fn();
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider' }, value: 'a', onValueChange,
      items: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta', disabled: true }],
    } });
    const combobox = screen.getByRole('combobox', { name: 'Provider' });
    fireEvent.click(combobox);
    const disabledOption = screen.getByRole('option', { name: 'Beta' });
    expect(disabledOption.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(disabledOption);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
  });

  test('groups options under the group label', () => {
    render(SelectOptions, { props: {
      display: { ariaLabel: 'Provider', groupLabel: 'Targets' }, items: [{ value: 'a', label: 'Alpha' }],
    } });
    fireEvent.click(screen.getByRole('combobox', { name: 'Provider' }));
    const group = screen.getByRole('group', { name: 'Targets' });
    expect(within(group).getByRole('option', { name: 'Alpha' })).toBeTruthy();
  });
});
