import { fireEvent, render, screen } from './ui-testing-library';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import Toast from '../../src/components/ui/Toast';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

describe('toast', () => {
  afterEach(() => vi.useRealTimers());

  test('uses a fixed top-right surface with error semantics and animation', async () => {
    const source = await readFile('src/components/ui/Toast.tsx', 'utf8');
    expect(source).toContain('fixed right-5 top-5 z-[9999]');
    expect(source).toContain('w-[min(400px,calc(100vw-32px))]');
    expect(source).toContain('border-s-fail');
    expect(source).toContain('shadow-lg');
    expect(source).toContain('aria-live=');
  });

  test('auto-dismisses after seven seconds and pauses while hovered', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(Toast, {
      props: { toast: { tone: 'error', title: 'Failed.', message: 'Details' }, tr, onDismiss },
    });
    const toast = screen.getByRole('alert');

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
    expect(toast.className).toContain('fixed');
    expect(toast.className).toContain('border-s-ok');
    expect(toast.textContent).toContain('Access scope saved.');
    expect(toast.textContent).toContain('Requests now follow the saved providers.');
  });

  test('renders a title-only error toast without a detail line', async () => {
    const { container } = render(Toast, {
      props: { toast: { tone: 'error', title: 'Could not save.' }, tr, onDismiss: () => {} },
    });

    const toast = await screen.findByRole('alert');
    expect(toast.className).toContain('border-s-fail');
    expect(toast.textContent).toContain('Could not save.');
    expect(container.querySelector('small')).toBeNull();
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
    expect(container.querySelector('[role="alert"], [role="status"]')).toBeNull();
  });
});
