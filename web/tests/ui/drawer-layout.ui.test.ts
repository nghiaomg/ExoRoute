import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Dialog from '../../src/components/ui/Dialog.svelte';

const copy = { title: 'Drawer title', closeLabel: 'Close dialog' };
const body = createRawSnippet(() => ({ render: () => '<p>Drawer content</p>' }));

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

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

beforeEach(stubDialog);
afterEach(() => vi.restoreAllMocks());

describe('shared drawer layout', () => {
  test('renders through the portal with a docked panel, header, body, and locked page scroll', async () => {
    const onClose = vi.fn();
    render(Dialog, { props: { open: true, variant: 'drawer', copy, actions: { onClose }, children: body } });
    const dialog = document.querySelector('dialog.modal--drawer') as HTMLDialogElement;
    expect(dialog).not.toBeNull();
    expect(dialog.parentElement).toBe(document.body);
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

  test('keeps the page aligned and moves horizontal scrolling into child containers', () => {
    const layoutCss = source('src/styles/layout.css');
    expect(layoutCss).not.toMatch(/html, body, #app \{[^}]*overflow-x: (hidden|clip)/s);
    expect(layoutCss).not.toMatch(/\.app \{[^}]*overflow-x: (hidden|clip)/s);
    expect(layoutCss).toMatch(/\.main-col \{[^}]*min-width: 0/s);
    expect(layoutCss).toMatch(/\.table-wrap \{[^}]*overflow-x: auto/s);
    const dialogCss = source('src/styles/dialog.css');
    expect(dialogCss).toMatch(/dialog\.modal--drawer\.modal--drawer-overlay(?:\[open\])? \{[^}]*inset: 0/s);
    expect(dialogCss).toMatch(/\.modal-card\.drawer-card \{[^}]*height: 100dvh/s);
    expect(dialogCss).toMatch(/dialog\.modal--drawer::backdrop/s);
  });

  test('requests uses a responsive filter grid without fixed flex widths', () => {
    const page = source('src/features/requests/DashboardRequestsPage.svelte');
    expect(page).toContain('filters req-filters');
    expect(page).not.toMatch(/class="field field--inline" style="flex:/);
    expect(source('src/styles/layout.css')).toMatch(/\.req-filters \{[^}]*display: grid/s);
  });
});
