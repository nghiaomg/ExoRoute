import { fireEvent, within } from './ui-testing-library';

/** Opens a SelectOptions listbox from its combobox trigger and picks the option with the given name. */
export function chooseOption(combobox: HTMLElement, name: string): void {
  fireEvent.click(combobox);
  const listId = combobox.getAttribute('aria-controls');
  const list = listId ? document.getElementById(listId) : null;
  if (!list) throw new Error(`listbox did not open for ${combobox.getAttribute('aria-label') ?? 'combobox'}`);
  fireEvent.click(within(list).getByRole('option', { name }));
}
