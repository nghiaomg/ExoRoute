import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Dialog from '../../src/components/ui/Dialog.svelte';

const copy = { title: 'Test dialog', closeLabel: 'Close dialog' };
const cancelSnippet = createRawSnippet(() => ({
  render: () => '<button type="button" data-close-modal>Cancel</button>',
}));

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
    render(Dialog, { props: { open: true, copy, actions: { onClose } } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('data-close-modal buttons route through onClose once and allow veto', async () => {
    const onClose = vi.fn(() => true);
    const { unmount } = render(Dialog, { props: { open: true, copy, actions: { onClose }, children: cancelSnippet } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    const veto = vi.fn(() => false);
    render(Dialog, { props: { open: true, copy, actions: { onClose: veto }, children: cancelSnippet } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(veto).toHaveBeenCalledTimes(1);
    expect(document.querySelector('dialog')).toBeTruthy();
  });
});
