import { fireEvent, render, screen, waitFor } from '../support/ui-testing-library';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import DialogHarness from '../support/DialogHarness';

const copy = { title: 'Test dialog', closeLabel: 'Close dialog' };
const cancelButton = () => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.closeModal = '';
  button.textContent = 'Cancel';
  return button;
};

function stubDialogClose(): void {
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

beforeEach(stubDialogClose);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Dialog close contract', () => {
  test('close button calls onClose exactly once', async () => {
    const onClose = vi.fn();
    render(DialogHarness, { props: { copy, onClose } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('data-close-modal buttons route through onClose once and allow veto', async () => {
    const onClose = vi.fn();
    const { unmount } = render(DialogHarness, { props: { copy, onClose, children: cancelButton() } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    const veto = vi.fn(() => false);
    render(DialogHarness, { props: { copy, onClose: veto, children: cancelButton() } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(veto).toHaveBeenCalledTimes(1);
    expect(document.querySelector('dialog')).toBeTruthy();
  });
});
