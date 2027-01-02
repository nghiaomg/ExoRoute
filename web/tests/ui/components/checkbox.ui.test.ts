import { fireEvent, screen } from '@testing-library/dom';
import { describe, expect, test, vi } from 'vitest';
import Checkbox from '../../../src/components/ui/Checkbox';
import { renderSolidTest as render } from '../support/ui-test-utils';

describe('shared checkbox', () => {
  test('preserves controlled state, accessibility, and callbacks', async () => {
    const onCheckedChange = vi.fn();
    render(Checkbox, { props: { checked: 'indeterminate', disabled: false, label: 'Select models', description: 'Visible models', className: '', ariaLabel: '', onCheckedChange } });
    const input = await screen.findByRole('checkbox', { name: 'Select models' }) as HTMLInputElement;
    expect(input.indeterminate).toBe(true);
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('Visible models');
    await fireEvent.click(input);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    render(Checkbox, { props: { checked: true, disabled: true, label: 'Disabled models', description: '', className: '', ariaLabel: '', onCheckedChange } });
    const disabledInput = screen.getByRole('checkbox', { name: 'Disabled models' }) as HTMLInputElement;
    expect(disabledInput.checked).toBe(true);
    expect(disabledInput.disabled).toBe(true);
    await fireEvent.click(disabledInput);
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
  });
});
