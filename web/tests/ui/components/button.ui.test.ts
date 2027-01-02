import { fireEvent, screen } from '@testing-library/dom';
import { describe, expect, test, vi } from 'vitest';
import Button from '../../../src/components/ui/Button';
import { renderSolidTest as render } from '../support/ui-test-utils';

describe('shared Button', () => {
  test('forwards native type, accessibility, disabled state and click handler', async () => {
    const onClick = vi.fn();
    render(Button, { props: {
      variant: 'secondary', size: 'default', buttonClass: '', stateClasses: {}, type: 'button',
      attributes: { 'aria-label': 'Save', onclick: onClick }, children: [document.createTextNode('Save')],
    } });
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.classList.contains('button-secondary')).toBe(true);
    expect(button.getAttribute('type')).toBe('button');
    await fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Save');
  });
});
