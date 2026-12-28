import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DocsCodeBlockSolid from '../../src/features/docs/DocsCodeBlockSolid';
import DocsReferencePageSolid from '../../src/features/docs/DocsReferencePageSolid';
import { cleanupSolid, renderSolid } from './solid-test-utils';

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('docs reference UX', () => {
  test('renders numbered sections with shareable anchors', () => {
    renderSolid(DocsReferencePageSolid, { locale: 'en' });
    for (const id of ['endpoints', 'authentication', 'model-resolution', 'runtime-configuration', 'operational-boundaries']) {
      const section = document.querySelector('#' + id);
      expect(section).not.toBeNull();
      expect(section?.querySelector('.docs-section-number')).not.toBeNull();
      expect(section?.querySelector('a.docs-anchor')?.getAttribute('href')).toBe('#' + id);
    }
  });

  test('uses a scrollable table and styled warning alerts', () => {
    renderSolid(DocsReferencePageSolid, { locale: 'en' });
    expect(document.querySelectorAll('.docs-table-wrap .docs-table tbody tr').length).toBe(11);
    const warnings = document.querySelector('.docs-safety-list');
    expect(warnings?.getAttribute('aria-live')).toBe('polite');
    expect(warnings?.querySelectorAll('li .docs-warning-icon').length).toBe(5);
  });

  test('copy button exposes feedback and a contextual accessible name', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderSolid(DocsCodeBlockSolid, {
      sample: { label: 'Required request headers', language: 'http', code: 'Authorization: Bearer key' },
      copyLabel: 'Copy',
      copiedLabel: 'Copied',
      copyFailedLabel: 'Could not copy',
    });

    const button = screen.getByRole('button', { name: 'Copy: Required request headers' });
    await fireEvent.click(button);
    expect(writeText).toHaveBeenCalledWith('Authorization: Bearer key');
    await waitFor(() => {
      expect(button.className).toContain('copied');
      expect(button.textContent).toContain('Copied');
    });
  });

  test('code samples use pre/code and the feature stylesheet styles them', async () => {
    const container = renderSolid(DocsReferencePageSolid, { locale: 'en' });
    expect(container.querySelectorAll('.docs-code-block pre code').length).toBe(2);
    const css = await readFile('src/features/docs/docs-v2.css', 'utf8');
    expect(css).toContain('font: 12.5px/1.6 var(--mono)');
    expect(css).toContain('overflow-x: auto');
    expect(css).toContain('tbody tr:nth-child(even)');
    expect(css).toContain('border-left: 4px solid var(--warn)');
  });
});
