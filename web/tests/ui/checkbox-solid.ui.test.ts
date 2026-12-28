import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, test, vi } from 'vitest';
import Checkbox from '../../src/components/ui/Checkbox.svelte';

describe('shared checkbox', () => {
  test('preserves controlled state, accessibility, and callbacks', async () => {
    const onCheckedChange = vi.fn();
    const view = render(Checkbox, { props: { checked: 'indeterminate', label: 'Select models', description: 'Visible models', onCheckedChange } });
    const input = await screen.findByRole('checkbox', { name: 'Select models' }) as HTMLInputElement;
    expect(input.indeterminate).toBe(true);
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('Visible models');
    await fireEvent.click(input);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    await view.rerender({ checked: true, disabled: true });
    expect(input.checked).toBe(true);
    expect(input.disabled).toBe(true);
    await fireEvent.click(input);
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
  });
});
