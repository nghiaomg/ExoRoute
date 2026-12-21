import { fireEvent, render, screen } from '@testing-library/svelte';
import { readFile } from 'node:fs/promises';
import { tick } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import Toast from '../../src/components/ui/Toast.svelte';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

describe('toast', () => {
  afterEach(() => vi.useRealTimers());

  test('uses a fixed top-right surface with error semantics and animation', async () => {
    const source = await readFile('src/components/ui/Toast.svelte', 'utf8');
    expect(source).toContain('position: fixed');
    expect(source).toContain('top: 20px');
    expect(source).toContain('right: 20px');
    expect(source).toContain('z-index: 9999');
    expect(source).toContain('border-left: 4px solid');
    expect(source).toContain('.app-toast.error { border-left-color: #dc3545; }');
    expect(source).toContain('box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15)');
    expect(source).toContain('aria-live=');
    expect(source).toContain('@keyframes app-toast-in');
  });

  test('auto-dismisses after seven seconds and pauses while hovered', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(Toast, {
      props: { toast: { tone: 'error', title: 'Failed.', message: 'Details' }, tr, onDismiss },
    });
    const toast = await screen.findByRole('alert');
    await tick();

    await fireEvent.mouseEnter(toast);
    vi.advanceTimersByTime(9000);
    expect(onDismiss).not.toHaveBeenCalled();

    await fireEvent.mouseLeave(toast);
    vi.advanceTimersByTime(7000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test('collapses long messages and expands them on request', async () => {
    const message = 'x'.repeat(200);
    render(Toast, {
      props: { toast: { tone: 'error', title: 'Model test failed', message }, tr, onDismiss: () => {} },
    });

    expect(screen.getByText('x'.repeat(160) + '…')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
  });

  test('announces a success toast with its detail line', async () => {
    render(Toast, {
      props: {
        toast: {
          tone: 'success',
          title: 'Access scope saved.',
          message: 'Requests now follow the saved providers.',
        },
        tr,
        onDismiss: () => {},
      },
    });

    const toast = await screen.findByRole('status');
    expect(toast.classList.contains('app-toast')).toBe(true);
    expect(toast.classList.contains('success')).toBe(true);
    expect(toast.textContent).toContain('Access scope saved.');
    expect(toast.textContent).toContain('Requests now follow the saved providers.');
  });

  test('renders a title-only error toast without a detail line', async () => {
    const { container } = render(Toast, {
      props: { toast: { tone: 'error', title: 'Could not save.' }, tr, onDismiss: () => {} },
    });

    const toast = await screen.findByRole('alert');
    expect(toast.classList.contains('error')).toBe(true);
    expect(toast.textContent).toContain('Could not save.');
    expect(container.querySelector('.app-toast-copy small')).toBeNull();
  });

  test('the dismiss button reports the dismissal to the owner', async () => {
    const onDismiss = vi.fn();
    render(Toast, {
      props: { toast: { tone: 'success', title: 'Saved.' }, tr, onDismiss },
    });

    await fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test('renders nothing while no toast is active', () => {
    const { container } = render(Toast, { props: { toast: null, tr, onDismiss: () => {} } });
    expect(container.querySelector('.app-toast')).toBeNull();
  });
});
