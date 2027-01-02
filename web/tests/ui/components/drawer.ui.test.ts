import { fireEvent, render, screen, waitFor } from '../support/ui-testing-library';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DialogHarness from '../support/DialogHarness';

const copy = { title: 'Drawer title', closeLabel: 'Close dialog' };
const body = document.createElement('p');
body.textContent = 'Drawer content';

function stubDialog(): void {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
}

beforeEach(stubDialog);
afterEach(() => vi.restoreAllMocks());

describe('shared drawer layout', () => {
  test('renders a docked panel, header, body, and locked page scroll', async () => {
    const onClose = vi.fn();
    render(DialogHarness, { props: { variant: 'drawer', copy, onClose, children: body.cloneNode(true) } });
    const dialog = document.querySelector('dialog.modal--drawer') as HTMLDialogElement;
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(true);
    expect(dialog.classList.contains('modal--drawer-overlay')).toBe(true);
    expect(dialog.querySelector('.modal-card.drawer-card')).not.toBeNull();
    expect(dialog.querySelector('.modal-heading.drawer-header')).not.toBeNull();
    expect(dialog.querySelector('.drawer-body')?.textContent).toContain('Drawer content');
    expect(dialog.querySelector('.modal-close')).not.toBeNull();
    expect(document.body.style.overflow).toBe('hidden');

    await fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.body.style.overflow).not.toBe('hidden'));
  });

});
