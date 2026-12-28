import { fireEvent, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import NotFoundPageSolid from '../../src/components/layout/NotFoundPageSolid';
import type { Translate } from '../../src/lib/format';
import { cleanupSolid, renderSolid } from './solid-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => { cleanupSolid(); window.history.pushState(null, '', '/overview'); });

describe('v2 not-found page', () => {
  test('shows the requested path and navigates from suggestions', async () => {
    window.history.pushState(null, '', '/missing-page');
    const onNavigate = vi.fn();
    const onDocs = vi.fn();
    renderSolid(NotFoundPageSolid, { tr, onNavigate, onDocs });

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.getByText('/missing-page')).toBeTruthy();

    await fireEvent.input(screen.getByPlaceholderText('Search requests'), { target: { value: 'Providers' } });
    await fireEvent.click(screen.getByRole('button', { name: /Providers/ }));
    expect(onNavigate).toHaveBeenCalledWith('providers');

    await fireEvent.click(screen.getByRole('button', { name: 'Back to overview' }));
    expect(onNavigate).toHaveBeenCalledWith('overview');
  });
});
